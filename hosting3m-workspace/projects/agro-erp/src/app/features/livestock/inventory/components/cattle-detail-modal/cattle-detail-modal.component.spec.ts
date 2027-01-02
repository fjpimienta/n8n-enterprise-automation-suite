import { TestBed, ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantService } from 'core-auth';
import { CattleApiService } from '@core/services/cattle-api.service';
import { ProductionUnitLotService } from '@features/admin/services/production-unit-lot.service';
import { ToastService } from '@shared/services/toast.service';
import { OfflineCaptureService } from '@features/offline-capture/services/offline-capture.service';
import { PanelLivestockResponse } from '../../../models/panel-livestock.model';
import { todayInMexicoCity } from '../../../panel-livestock.util';
import {
  DIRECT_SALE_FORBIDDEN_MESSAGE,
  CattleDetailModalComponent,
  DUPLICATE_IDENTIFIER_MESSAGE,
  PANEL_FORBIDDEN_MESSAGE,
  PANEL_NO_TENANT_MESSAGE,
  PANEL_UNCERTAIN_SAVE_MESSAGE,
  REQUIRED_FIELDS_MESSAGE
} from './cattle-detail-modal.component';
import { BIRTH_SAVED_MESSAGE, CALF_SEX_REQUIRED_MESSAGE } from './cattle-detail-modal.component';

const PREVIEW: PanelLivestockResponse = {
  status: 'preview',
  preview: { empresa: 'Rancho Demo', upp: 'Norte', arete: '9821100005', categoria: 'VACA' },
  preview_hash: 'hash-1',
  warnings: [{ type: 'no_official_tag', message: 'El animal no tiene arete oficial.' }]
};
const RECORDED: PanelLivestockResponse = { status: 'recorded', livestock_id: 'abc-123', message: 'Animal registrado.' };

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => (resolve = r));
  return { promise, resolve };
}

describe('CattleDetailModalComponent — ALTA', () => {
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };
  let api: { registerLivestockPanel: ReturnType<typeof vi.fn>; createLivestock: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<CattleDetailModalComponent>;
  let component: CattleDetailModalComponent;
  let role: string | undefined;
  let tenantId: string | null;
  let units: any[];
  const captures = { livestockEnabled: vi.fn(), submit: vi.fn() };

  function create() {
    fixture = TestBed.createComponent(CattleDetailModalComponent);
    component = fixture.componentInstance;
    component.actionType = 'ALTA';
    fixture.detectChanges();
    return component;
  }
  const el = () => fixture.nativeElement as HTMLElement;
  const tid = (id: string) => el().querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  beforeEach(() => {
    role = 'EDITOR';
    tenantId = '3';
    captures.livestockEnabled.mockReset().mockReturnValue(false);
    captures.submit.mockReset();
    units = [{ isActive: true, uppCode: '99-821-0000-001', ranchName: 'Norte' }, { isActive: false, uppCode: '99-821-0000-009', ranchName: 'Vieja' }];
    api = { registerLivestockPanel: vi.fn(), createLivestock: vi.fn().mockResolvedValue({}) };
    TestBed.configureTestingModule({
      providers: [
        { provide: CattleApiService, useValue: api },
        { provide: OfflineCaptureService, useValue: captures },
        { provide: TenantService, useValue: { activeTenant: () => ({ role }), activeTenantId: () => tenantId } },
        { provide: ProductionUnitLotService, useValue: { getProductionUnits: () => Promise.resolve(units) } }
      ]
    });
    toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    TestBed.overrideProvider(ToastService, { useValue: toast });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('tenant not allow-listed', () => {
    it('keeps the legacy form and createLivestock', async () => {
      tenantId = '5';
      create();
      expect(tid('panel-alta')).toBeNull();
      expect(el().querySelector('input[formcontrolname="rfid_siniiga"]')).not.toBeNull();
      component.altaForm.patchValue({ current_weight_kg: 400 });
      await component.submitForm();
      expect(api.createLivestock).toHaveBeenCalledTimes(1);
      expect(api.registerLivestockPanel).not.toHaveBeenCalled();
    });

    it('tenant 5 (not allow-listed) gets the legacy form and the legacy submit path', async () => {
      tenantId = '5';
      create();
      expect(component.panelFlow).toBe(false);
      expect(tid('panel-alta')).toBeNull();
      component.altaForm.patchValue({ current_weight_kg: 400 });
      await component.submitForm();
      expect(api.createLivestock).toHaveBeenCalledTimes(1);
      expect(api.registerLivestockPanel).not.toHaveBeenCalled();
    });

    it('no active tenant never gets the new flow', () => {
      tenantId = null;
      create();
      expect(component.panelFlow).toBe(false);
      expect(component.phase()).toBe('editing');
      expect(tid('panel-alta')).toBeNull();
    });
  });

  describe('default dates', () => {
    const defaults = (now: string) => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
      create();
      return [
        component.altaForm.value.birth_date,
        component.saludForm.value.event_date,
        component.pesoForm.value.log_date,
        component.panelForm.value.birth_date
      ];
    };

    it('proposes the Mexico City day after 18:00, when the UTC date is already the next one', () => {
      expect(defaults('2026-12-25T00:00:00Z')).toEqual(Array(4).fill('2026-12-24')); // 18:00 of the 24th
    });

    it('moves to the next day at midnight in Mexico City', () => {
      expect(defaults('2026-12-25T06:00:00Z')).toEqual(Array(4).fill('2026-12-25'));
    });
  });

  describe('tenant 3 — step 1', () => {
    it('starts empty-tag, with today in CDMX, and loads only active UPPs', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-11T02:30:00Z')); // evening of the 10th in CDMX
      create();
      await fixture.whenStable();
      expect(component.panelForm.value.ear_tag).toBe('');
      expect(component.panelForm.value.birth_date).toBe('2026-11-10');
      expect(component.panelForm.value.birth_date).toBe(todayInMexicoCity());
      expect(component.uppOptions()).toEqual([{ value: '99-821-0000-001', label: 'Norte (99-821-0000-001)' }]);
      expect(tid('panel-alta')).not.toBeNull();
    });

    it('blocks the flow when the active tenant disappears after opening', async () => {
      create();
      expect(component.panelFlow).toBe(true);
      tenantId = null;
      await component.review();
      expect(component.phase()).toBe('error');
      expect(component.error()).toBe(PANEL_NO_TENANT_MESSAGE);
      expect(api.registerLivestockPanel).not.toHaveBeenCalled();
    });

    it('does not pass id_company from the form', async () => {
      create();
      api.registerLivestockPanel.mockResolvedValue(PREVIEW);
      await component.review();
      const input = api.registerLivestockPanel.mock.calls[0][0];
      expect(Object.keys(input)).not.toContain('id_company');
      expect(Object.keys(input)).not.toContain('tenant_id');
    });

    it('a role outside ADMIN/EDITOR gets the forbidden message and no call', async () => {
      role = 'OWNER';
      create();
      expect(component.phase()).toBe('blocked');
      expect(component.blockMessage()).toBe(PANEL_FORBIDDEN_MESSAGE);
      await component.review();
      expect(api.registerLivestockPanel).not.toHaveBeenCalled();
    });

    it('shows a weight validation error inline and stays in step 1', async () => {
      create();
      component.panelForm.patchValue({ weight_kg: 'abc' });
      await component.review();
      expect(api.registerLivestockPanel).not.toHaveBeenCalled();
      expect(component.phase()).toBe('editing');
      fixture.detectChanges();
      expect(tid('panel-weight-error')?.textContent).toContain('El peso debe ser un número');
      expect(toast.error).not.toHaveBeenCalled();
    });

    it.each(['90025500414190', '9002550041419031', '90025500414190x'])(
      'refuses a chip that is not exactly 15 digits (%s) without calling the SP',
      async (chip) => {
        create();
        component.panelForm.patchValue({ electronic_rfid: chip });
        await component.review();
        expect(api.registerLivestockPanel).not.toHaveBeenCalled();
        expect(component.phase()).toBe('editing');
        expect(component.fieldError('electronic_rfid')).toContain('15 dígitos');
      },
    );

    it('accepts an empty chip and a 15-digit chip', async () => {
      create();
      api.registerLivestockPanel.mockResolvedValue(PREVIEW);
      await component.review();
      expect(api.registerLivestockPanel).toHaveBeenCalledTimes(1);
      expect(component.panelForm.get('electronic_rfid')?.valid).toBe(true);
      component.panelForm.patchValue({ electronic_rfid: '900255004141903' });
      expect(component.panelForm.get('electronic_rfid')?.valid).toBe(true);
    });

    it('validates the chip of the legacy create and edit forms as exactly 15 digits', () => {
      create();
      for (const form of [component.altaForm, component.editForm]) {
        const chip = form.get('electronic_rfid')!;
        chip.markAsDirty();
        chip.setValue('9002550041419031');
        expect(chip.errors).toEqual({ rfidIso15: true });
        chip.setValue('900255004141903');
        expect(chip.errors).toBeNull();
        chip.setValue('');
        expect(chip.errors).toBeNull();
      }
    });
  });

  describe('legacy form validation', () => {
    it('shows the required-fields toast and marks the form touched instead of saving', async () => {
      tenantId = '5';
      create();
      component.altaForm.get('rfid_siniiga')?.setValue('');
      component.altaForm.setErrors({ forced: true });
      await component.submitForm();
      expect(api.createLivestock).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith(REQUIRED_FIELDS_MESSAGE);
      expect(component.altaForm.touched).toBe(true);
    });
  });

  describe('business model selector', () => {
    it('offers REPRODUCCION in the legacy create and the edit forms', () => {
      tenantId = '5';
      create();
      const legacy = Array.from(el().querySelectorAll('select[formcontrolname="business_model"] option')).map(o => o.getAttribute('value'));
      expect(legacy).toEqual(['CRIA', 'ENGORDA', 'REPRODUCCION']);

      fixture = TestBed.createComponent(CattleDetailModalComponent);
      component = fixture.componentInstance;
      component.actionType = 'EDITAR';
      component.livestockId = '55';
      component.selectedAnimal = {
        rfid_siniiga: '99-0000001', electronic_rfid: null, business_model: 'REPRODUCCION', category: 'TORO',
        current_status: 'ACTIVO', current_weight_kg: 600, birth_date: '2020-01-01',
      };
      fixture.detectChanges();
      const select = el().querySelector('select[formcontrolname="business_model"]') as HTMLSelectElement;
      expect(Array.from(select.options).map(o => o.value)).toContain('REPRODUCCION');
      expect(component.editForm.value.business_model).toBe('REPRODUCCION');
      expect(select.value).toBe('REPRODUCCION');
    });
  });

  describe('UPP origin options', () => {
    const optionsOf = () => Array.from((el().querySelector('select[formcontrolname="upp_origen"]') as HTMLSelectElement).options).map(o => o.value);

    function edit(uppOrigen: string | null) {
      TestBed.overrideProvider(TenantService, {
        useValue: { activeTenant: () => ({ role, company_name: 'Rancho Demo' }), activeTenantId: () => tenantId }
      });
      fixture = TestBed.createComponent(CattleDetailModalComponent);
      component = fixture.componentInstance;
      component.actionType = 'EDITAR';
      component.livestockId = '55';
      component.selectedAnimal = {
        rfid_siniiga: '99-0000001', electronic_rfid: null, business_model: 'CRIA', category: 'VACA',
        current_status: 'ACTIVO', current_weight_kg: 350, birth_date: '2022-01-01', upp_origen: uppOrigen,
      };
      fixture.detectChanges();
    }

    it('offers only the active company', () => {
      edit(null);
      expect(optionsOf()).toEqual(['', 'Rancho Demo']);
      expect(component.editForm.value.upp_origen).toBe('');
    });

    it('does not repeat the company when the animal already has it', () => {
      edit('Rancho Demo');
      expect(optionsOf()).toEqual(['', 'Rancho Demo']);
      expect(component.editForm.value.upp_origen).toBe('Rancho Demo');
    });

    it('keeps a stored label that is not the current company name', () => {
      edit('Nombre anterior');
      expect(optionsOf()).toEqual(['', 'Rancho Demo', 'Nombre anterior']);
      const select = el().querySelector('select[formcontrolname="upp_origen"]') as HTMLSelectElement;
      expect(select.value).toBe('Nombre anterior');
      expect(component.editForm.value.upp_origen).toBe('Nombre anterior');
    });
  });

  describe('duplicate identifier on the legacy create and edit saves', () => {
    const FIXED = DUPLICATE_IDENTIFIER_MESSAGE;
    const CASES = [
      'duplicate key value violates unique constraint "cattle_livestock_electronic_rfid_key"',
      'duplicate key value violates unique constraint "cattle_livestock_rfid_siniiga_key"',
      'ERROR: UNIQUE CONSTRAINT "cattle_livestock_numero_fuego_key" violated',
      'llave duplicada viola restricción de unicidad; duplicate key',
    ];

    function alerted(): string {
      return String(toast.error.mock.calls.at(-1)?.[0]);
    }

    it.each(CASES)('create shows only the fixed message for: %s', async gatewayMessage => {
      tenantId = '5';
      create();
      component.altaForm.patchValue({ current_weight_kg: 400 });
      api.createLivestock.mockRejectedValueOnce(new Error(gatewayMessage));
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      await component.submitForm();
      expect(alerted()).toBe(FIXED);
      expect(alerted()).not.toMatch(/cattle_livestock|_key|constraint/i);
      expect(JSON.stringify(logged.mock.calls)).not.toMatch(/cattle_livestock|_key/i);
    });

    it.each(CASES)('edit shows only the fixed message for: %s', async gatewayMessage => {
      fixture = TestBed.createComponent(CattleDetailModalComponent);
      component = fixture.componentInstance;
      component.actionType = 'EDITAR';
      component.livestockId = '55';
      component.selectedAnimal = {
        rfid_siniiga: '99-0000001', electronic_rfid: null, business_model: 'CRIA', category: 'VACA',
        current_status: 'ACTIVO', current_weight_kg: 350, birth_date: '2022-01-01',
      };
      (api as any).updateLivestock = vi.fn().mockRejectedValue(new Error(gatewayMessage));
      fixture.detectChanges();
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await component.submitForm();
      expect(alerted()).toBe(FIXED);
      expect(alerted()).not.toMatch(/cattle_livestock|_key|constraint/i);
    });

    it('a non-duplicate error keeps its usual message', async () => {
      tenantId = '5';
      create();
      component.altaForm.patchValue({ current_weight_kg: 400 });
      api.createLivestock.mockRejectedValueOnce(new Error('Error de red'));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await component.submitForm();
      expect(alerted()).toBe('Ocurrió un error al guardar: Error de red');
    });
  });

  describe('company with offline capture', () => {
    const closed = vi.fn();
    function open(action: 'PESO' | 'SALUD', values: Record<string, unknown>) {
      captures.livestockEnabled.mockReturnValue(true);
      closed.mockReset();
      fixture = TestBed.createComponent(CattleDetailModalComponent);
      component = fixture.componentInstance;
      Object.assign(component, { actionType: action, livestockId: 'a1', selectedRfid: '123' });
      component.close.subscribe(closed);
      fixture.detectChanges();
      (action === 'PESO' ? component.pesoForm : component.saludForm).patchValue(values);
    }

    it('hands over a weigh-in and says it stayed on the device', async () => {
      captures.submit.mockResolvedValue({ kind: 'saved', reason: 'offline', message: 'Sin conexión: quedó en «Pendientes».' });
      open('PESO', { weight_kg: 410, log_date: '2026-12-01' });
      await component.submitForm();
      expect(captures.submit).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'LIVESTOCK_WEIGHT', title: 'Arete 123', payload: { livestock_id: 'a1', event_date: '2026-12-01', weight_kg: 410 } }));
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.info).toHaveBeenCalledWith('Sin conexión: quedó en «Pendientes».');
      expect(closed).toHaveBeenCalledWith(false);
    });

    it('a birth goes as a birth, needs the sex of the calf, and a refused one keeps the form open', async () => {
      open('SALUD', { event_type: 'PARTO' });
      await component.submitForm();
      expect(toast.error).toHaveBeenCalledWith(CALF_SEX_REQUIRED_MESSAGE);
      expect(captures.submit).not.toHaveBeenCalled();
      captures.submit.mockResolvedValue({ kind: 'refused', message: 'no' });
      component.saludForm.patchValue({ calf_sex: 'MACHO' });
      await component.submitForm();
      expect(captures.submit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'LIVESTOCK_BIRTH' }));
      expect(toast.error).toHaveBeenLastCalledWith('no');
      expect(closed).not.toHaveBeenCalled();
      expect(component.isSaving()).toBe(false);
    });
  });

  describe('SALIDA — direct sale is ADMIN-only', () => {
    const sale = vi.fn();
    async function submitSale(r: string | undefined) {
      role = r;
      sale.mockReset().mockResolvedValue({ success: true });
      Object.assign(api, { procesarSalidaGanado: sale });
      fixture = TestBed.createComponent(CattleDetailModalComponent);
      component = fixture.componentInstance;
      component.actionType = 'SALIDA';
      component.selectedAnimal = { id: 'a1', electronic_rfid: '482000000000001', current_status: 'ACTIVO' };
      fixture.detectChanges();
      await component.submitForm();
    }

    it.each(['EDITOR', 'OWNER', 'CUSTOMER', undefined])('%s gets the message and no request is made', async r => {
      await submitSale(r);
      expect(sale).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith(DIRECT_SALE_FORBIDDEN_MESSAGE);
      expect(component.isSaving()).toBe(false);
    });

    it('ADMIN sells through the procedure', async () => {
      await submitSale('ADMIN');
      expect(sale).toHaveBeenCalledWith('482000000000001');
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('warns that price and guide are not stored', async () => {
      await submitSale('ADMIN');
      expect(el().textContent).toContain('No guarda precio ni guía');
    });
  });

  describe('EDITAR — a sale or a death is never an edit', () => {
    const update = vi.fn();
    function edit(status: string | null, r = 'EDITOR') {
      role = r;
      update.mockReset().mockResolvedValue(undefined);
      Object.assign(api, { updateLivestock: update });
      fixture = TestBed.createComponent(CattleDetailModalComponent);
      component = fixture.componentInstance;
      component.actionType = 'EDITAR';
      component.livestockId = '55';
      component.selectedAnimal = {
        rfid_siniiga: '99-0000001', electronic_rfid: null, business_model: 'CRIA', category: 'VACA',
        current_status: status, current_weight_kg: 350, birth_date: '2022-01-01',
      };
      fixture.detectChanges();
    }
    const select = () => el().querySelector('select[formcontrolname="current_status"]') as HTMLSelectElement | null;
    const options = () => Array.from(select()?.options ?? []).map(o => o.value);

    it.each(['ADMIN', 'EDITOR', 'OWNER'])('%s is offered only the living status and ACTIVO', r => {
      edit('PREÑADA', r);
      expect(options()).toEqual(['PREÑADA', 'ACTIVO']);
      expect(select()?.value).toBe('PREÑADA');
      edit('ACTIVO', r);
      expect(options()).toEqual(['ACTIVO']);
    });

    it('does not send the status when it was not changed', async () => {
      edit('PREÑADA');
      component.editForm.patchValue({ current_weight_kg: 400 });
      await component.submitForm();
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0][1]).not.toHaveProperty('current_status');
      expect(update.mock.calls[0][1].current_weight_kg).toBe(400);
    });

    it('sends ACTIVO when the user picks it', async () => {
      edit('RIESGO');
      select()!.value = 'ACTIVO';
      select()!.dispatchEvent(new Event('change'));
      await component.submitForm();
      expect(update.mock.calls[0][1].current_status).toBe('ACTIVO');
    });

    it.each(['VENDIDO', 'BAJA_MORTANDAD', 'FINALIZADO', 'BAJA_DEPURACION_DATOS', 'MUERTO', 'BAJA'])(
      '%s is read-only and is never sent, not even as ACTIVO', async status => {
        edit(status);
        expect(select()).toBeNull();
        expect(tid('status-locked')).not.toBeNull();
        component.editForm.patchValue({ current_status: 'ACTIVO' });
        await component.submitForm();
        expect(update).toHaveBeenCalledTimes(1);
        expect(update.mock.calls[0][1]).not.toHaveProperty('current_status');
      });
  });

  describe('EDITAR — electronic_rfid is validated only when modified', () => {
    function edit(storedChip: string | null) {
      fixture = TestBed.createComponent(CattleDetailModalComponent);
      component = fixture.componentInstance;
      component.actionType = 'EDITAR';
      component.livestockId = '55';
      component.selectedAnimal = {
        rfid_siniiga: '99-0000001', electronic_rfid: storedChip, business_model: 'CRIA', category: 'VACA',
        current_status: 'ACTIVO', current_weight_kg: 350, birth_date: '2022-01-01',
      };
      (api as any).updateLivestock = vi.fn().mockResolvedValue({});
      fixture.detectChanges();
      return component;
    }
    const type = (value: string) => {
      const input = el().querySelector('input[formControlName="electronic_rfid"]') as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    it('unchanged invalid legacy chip: save is allowed and a non-blocking warning is shown', async () => {
      edit('47525280797');
      fixture.detectChanges();
      expect(component.editForm.valid).toBe(true);
      expect(tid('legacy-rfid-warning')?.textContent).toContain('no tiene 15 dígitos');
      await component.submitForm();
      expect((api as any).updateLivestock).toHaveBeenCalledTimes(1);
      expect((api as any).updateLivestock.mock.calls[0][1].electronic_rfid).toBe('47525280797');
    });

    it('changed invalid chip: save is blocked', async () => {
      edit('47525280797');
      type('90025500414190');
      expect(component.editForm.get('electronic_rfid')?.errors).toEqual({ rfidIso15: true });
      expect(tid('legacy-rfid-warning')).toBeNull();
      await component.submitForm();
      expect((api as any).updateLivestock).not.toHaveBeenCalled();
    });

    it('changed valid chip: save is allowed', async () => {
      edit('47525280797');
      type('900255004141903');
      expect(component.editForm.valid).toBe(true);
      expect(tid('legacy-rfid-warning')).toBeNull();
      await component.submitForm();
      expect((api as any).updateLivestock.mock.calls[0][1].electronic_rfid).toBe('900255004141903');
    });

    it('reverting to the stored legacy value is treated as unchanged', () => {
      edit('47525280797');
      type('9002550');
      expect(component.editForm.valid).toBe(false);
      type('47525280797');
      expect(component.editForm.valid).toBe(true);
    });

    it('a valid or empty stored chip shows no warning', () => {
      edit('900255004141903');
      expect(tid('legacy-rfid-warning')).toBeNull();
      edit(null);
      expect(tid('legacy-rfid-warning')).toBeNull();
    });
  });

  describe('SALUD — PARTO creates the calf', () => {
    const birth = vi.fn();
    const health = vi.fn();
    function open() {
      Object.assign(api, { registerBirthPanel: birth.mockReset(), createHealthLog: health.mockReset().mockResolvedValue(undefined) });
      fixture = TestBed.createComponent(CattleDetailModalComponent);
      component = fixture.componentInstance;
      component.actionType = 'SALUD';
      component.selectedRfid = '9999999999';
      component.livestockId = 'dam-1';
      fixture.detectChanges();
      component.saludForm.patchValue({ event_type: 'PARTO', event_date: '2026-12-25' });
      fixture.detectChanges();
      return vi.spyOn(component.close, 'emit');
    }

    it('asks for the sex of the calf and sends nothing without it', async () => {
      open();
      expect(tid('birth-hint')).not.toBeNull();
      await component.submitForm();
      expect(birth).not.toHaveBeenCalled();
      expect(health).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith(CALF_SEX_REQUIRED_MESSAGE);
      expect(component.isSaving()).toBe(false);
    });

    it('registers the birth, never a plain health event, and reloads the herd', async () => {
      const closed = open();
      birth.mockResolvedValue({ status: 'recorded', calf_id: 'c1' });
      component.saludForm.patchValue({ calf_sex: 'HEMBRA', birth_weight_kg: '32,5', description: 'n' });
      await component.submitForm();
      expect(birth).toHaveBeenCalledWith({ damId: 'dam-1', calfSex: 'HEMBRA', birthDate: '2026-12-25', birthWeightKg: '32,5', notes: 'n', force: false });
      expect(health).not.toHaveBeenCalled();
      expect(toast.success).toHaveBeenCalledWith(BIRTH_SAVED_MESSAGE);
      expect(closed).toHaveBeenCalledWith(true);
    });

    it('a possible duplicate needs an explicit confirmation, and editing withdraws it', async () => {
      const closed = open();
      birth.mockResolvedValueOnce({ status: 'possible_duplicate' }).mockResolvedValueOnce({ status: 'recorded' });
      component.saludForm.patchValue({ calf_sex: 'MACHO' });
      await component.submitForm();
      fixture.detectChanges();
      expect(closed).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
      expect(tid('birth-duplicate')).not.toBeNull();
      component.saludForm.patchValue({ calf_sex: 'HEMBRA' });
      fixture.detectChanges();
      expect(tid('birth-duplicate')).toBeNull();
      component.birthDuplicateNotice.set('x');
      fixture.detectChanges();
      tid('birth-confirm')!.click();
      await fixture.whenStable();
      expect(birth.mock.calls[1][0].force).toBe(true);
    });

    it.each(['invalid', 'not_found', 'forbidden', 'disabled'])('%s shows the message and keeps the form open', async status => {
      const closed = open();
      birth.mockResolvedValue({ status, message: 'motivo' });
      component.saludForm.patchValue({ calf_sex: 'MACHO' });
      await component.submitForm();
      expect(toast.error).toHaveBeenCalledWith('motivo');
      expect(closed).not.toHaveBeenCalled();
    });

    it('any other event is still a health event', async () => {
      open();
      component.saludForm.patchValue({ event_type: 'MONTA' });
      await component.submitForm();
      expect(health).toHaveBeenCalledTimes(1);
      expect(birth).not.toHaveBeenCalled();
    });
  });

  describe('status handling', () => {
    beforeEach(() => create());

    it('preview → step 2 with summary and warning messages, confirm sends the hash', async () => {
      api.registerLivestockPanel.mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce(RECORDED);
      await component.review();
      expect(api.registerLivestockPanel.mock.calls[0][1]).toBeUndefined();
      expect(component.phase()).toBe('previewing');
      fixture.detectChanges();
      expect(tid('panel-preview')?.textContent).toContain('Rancho Demo');
      expect(tid('panel-warnings')?.textContent).toContain('El animal no tiene arete oficial.');
      await component.confirm();
      expect(api.registerLivestockPanel.mock.calls[1][1]).toEqual({ confirm: true, previewHash: 'hash-1' });
    });

    it('renders preview rows in the fixed order, unknown keys last', async () => {
      api.registerLivestockPanel.mockResolvedValue({
        ...PREVIEW, preview: { notas: 'n', extra: 'x', arete: '9821100005', empresa: 'Rancho Demo', peso_kg: '400' }
      });
      await component.review();
      expect(component.previewRows().map(r => r.key)).toEqual(['empresa', 'arete', 'peso_kg', 'notas', 'extra']);
    });

    it('rejects a zero weight locally with the inline message', async () => {
      component.panelForm.patchValue({ weight_kg: '0,0' });
      await component.review();
      expect(api.registerLivestockPanel).not.toHaveBeenCalled();
      expect(component.fieldErrors()['weight_kg']).toBe('El peso debe ser un número de kilos mayor que 0 (o déjalo vacío).');
    });

    it('preview_required shows the new preview and asks to confirm again', async () => {
      api.registerLivestockPanel.mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce({
        ...PREVIEW, status: 'preview_required', preview_hash: 'hash-2', message: 'Los datos cambiaron.'
      });
      await component.review();
      await component.confirm();
      expect(component.phase()).toBe('previewing');
      expect(component.previewNotice()).toBe('Los datos cambiaron.');
      api.registerLivestockPanel.mockResolvedValueOnce(RECORDED);
      await component.confirm();
      expect(api.registerLivestockPanel.mock.calls[2][1]).toEqual({ confirm: true, previewHash: 'hash-2' });
    });

    it('recorded → success and close(true)', async () => {
      const closed: boolean[] = [];
      component.close.subscribe(v => closed.push(v));
      api.registerLivestockPanel.mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce(RECORDED);
      await component.review();
      await component.confirm();
      expect(component.phase()).toBe('saved');
      expect(component.success()).toBe('Animal registrado.');
      expect(closed).toEqual([true]);
    });

    it('recorded without livestock_id is an error, never success', async () => {
      const closed: boolean[] = [];
      component.close.subscribe(v => closed.push(v));
      api.registerLivestockPanel.mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce({ status: 'recorded' });
      await component.review();
      await component.confirm();
      expect(component.phase()).toBe('error');
      expect(component.success()).toBeNull();
      expect(closed).toEqual([]);
    });

    it('need_info stays in step 1, shows issues next to the field and the UPP options', async () => {
      api.registerLivestockPanel.mockResolvedValue({
        status: 'need_info',
        issues: [
          { type: 'ambiguous', field: 'upp', message: 'Indica la UPP.', options: [{ upp: 'Norte', upp_code: '99-821-0000-001' }, { upp: 'Sur', upp_code: '99-821-0000-002' }] },
          { type: 'invalid', field: 'birth_date', message: 'La fecha no puede ser futura.' }
        ]
      });
      await component.review();
      fixture.detectChanges();
      expect(component.phase()).toBe('editing');
      expect(el().textContent).toContain('La fecha no puede ser futura.');
      expect(el().textContent).toContain('Indica la UPP.');
      expect(tid('panel-upp-options')?.textContent).toContain('Sur (99-821-0000-002)');
      component.pickUpp('99-821-0000-002');
      expect(component.panelForm.value.upp).toBe('99-821-0000-002');
      expect(component.issueFor('upp')).toBeUndefined();
    });

    it.each(['duplicate', 'duplicate_other_company', 'exists_without_upp'] as const)(
      '%s blocks with the existing animal and NO force button',
      async status => {
        api.registerLivestockPanel.mockResolvedValue({
          status, message: 'Ese arete ya existe.', category: 'VACA', current_status: 'ACTIVO', upp: 'Norte'
        });
        await component.review();
        fixture.detectChanges();
        expect(component.phase()).toBe('blocked');
        expect(tid('panel-blocked')?.textContent).toContain('Ese arete ya existe.');
        expect(tid('panel-existing-title')?.textContent).toContain('Animal existente');
        expect(tid('panel-existing')?.textContent).toContain('VACA');
        expect(tid('panel-force')).toBeNull();
        await component.registerAnyway();
        expect(api.registerLivestockPanel).toHaveBeenCalledTimes(1);
      }
    );

    it('duplicate_recent offers "Registrar de todos modos", re-sent with force and the current hash', async () => {
      api.registerLivestockPanel
        .mockResolvedValueOnce(PREVIEW)
        .mockResolvedValueOnce({ status: 'duplicate_recent', message: 'Se registró hace menos de 2 minutos.', livestock_id: 'x', preview: PREVIEW.preview })
        .mockResolvedValueOnce(RECORDED);
      await component.review();
      await component.confirm();
      fixture.detectChanges();
      expect(component.phase()).toBe('blocked');
      expect(tid('panel-force')?.textContent).toContain('Registrar de todos modos');
      expect(tid('panel-existing-title')?.textContent).toContain('Datos del registro');
      expect(tid('panel-existing')?.textContent).toContain('Rancho Demo');
      expect(tid('panel-existing')?.textContent).toContain('9821100005');
      await component.registerAnyway();
      expect(api.registerLivestockPanel.mock.calls[2][1]).toEqual({ confirm: true, previewHash: 'hash-1', forceDuplicate: true });
      expect(component.phase()).toBe('saved');
    });

    it('forbidden shows the clear role message', async () => {
      api.registerLivestockPanel.mockResolvedValue({ status: 'forbidden', message: 'x' });
      await component.review();
      fixture.detectChanges();
      expect(tid('panel-blocked')?.textContent).toContain('Tu rol no permite dar de alta animales.');
    });

    it.each(['palm', 'invalid'] as const)('%s shows the message and stays in step 1', async status => {
      api.registerLivestockPanel.mockResolvedValue({ status, message: 'Mensaje del servidor.' });
      await component.review();
      fixture.detectChanges();
      expect(component.phase()).toBe('editing');
      expect(tid('panel-form-message')?.textContent).toContain('Mensaje del servidor.');
    });

    it.each([
      ['empty response', () => Promise.reject(new Error('El servidor no confirmó el alta del animal.'))],
      ['data:null / error=true / unknown status (service throws)', () => Promise.reject(new Error('Respuesta inesperada del servidor al registrar el animal.'))],
      ['unknown status slipping through', () => Promise.resolve({ status: 'weird' } as any)],
      ['null response', () => Promise.resolve(null as any)]
    ])('%s → error state, never success', async (_name, impl) => {
      const closed: boolean[] = [];
      component.close.subscribe(v => closed.push(v));
      api.registerLivestockPanel.mockImplementation(impl);
      await component.review();
      expect(component.phase()).toBe('error');
      expect(component.error()).toBeTruthy();
      expect(component.success()).toBeNull();
      expect(closed).toEqual([]);
    });

    it('a weight with a decimal comma passes the local validation', async () => {
      api.registerLivestockPanel.mockResolvedValue(PREVIEW);
      component.panelForm.patchValue({ weight_kg: '412,5' });
      await component.review();
      expect(component.phase()).toBe('previewing');
    });

    it('a service error mentioning "peso" is not treated as a field error', async () => {
      api.registerLivestockPanel.mockRejectedValue(new Error('Error del peso en el servidor'));
      await component.review();
      expect(component.phase()).toBe('error');
      expect(component.fieldErrors()).toEqual({});
    });

    it.each([
      ['throws', () => Promise.reject(new Error('timeout'))],
      ['empty response', () => Promise.resolve(null as any)],
      ['recorded without id', () => Promise.resolve({ status: 'recorded' } as any)]
    ])('confirm that %s shows the uncertain-save message and keeps the form', async (_n, impl) => {
      api.registerLivestockPanel.mockResolvedValueOnce(PREVIEW).mockImplementationOnce(impl);
      component.panelForm.patchValue({ lot: 'L-7', notes: 'hola' });
      await component.review();
      await component.confirm();
      expect(component.phase()).toBe('error');
      expect(component.error()).toBe(PANEL_UNCERTAIN_SAVE_MESSAGE);
      expect(component.success()).toBeNull();
      component.backToEditing();
      expect(component.panelForm.value.lot).toBe('L-7');
      expect(component.panelForm.value.notes).toBe('hola');
    });

    it('general issues use a human field label', async () => {
      api.registerLivestockPanel.mockResolvedValue({
        status: 'need_info', issues: [{ type: 'invalid', field: 'tenant_id', message: 'Falta.' }]
      });
      await component.review();
      fixture.detectChanges();
      expect(tid('panel-general-issues')?.textContent).toContain('Empresa: Falta.');
      expect(tid('panel-general-issues')?.textContent).not.toContain('tenant_id');
    });

    it('an error while confirming drops the preview hash (no confirm without a new preview)', async () => {
      api.registerLivestockPanel.mockResolvedValueOnce(PREVIEW).mockRejectedValueOnce(new Error('boom'));
      await component.review();
      await component.confirm();
      expect(component.phase()).toBe('error');
      component.backToEditing();
      await component.confirm();
      expect(api.registerLivestockPanel).toHaveBeenCalledTimes(2);
    });
  });

  describe('double-click guard', () => {
    beforeEach(() => create());

    it('review() ignores a second call while the first is in flight', async () => {
      const d = deferred<PanelLivestockResponse>();
      api.registerLivestockPanel.mockReturnValue(d.promise);
      const first = component.review();
      const second = component.review();
      expect(component.isSubmitting()).toBe(true);
      expect(component.phase()).toBe('checking');
      d.resolve(PREVIEW);
      await Promise.all([first, second]);
      expect(api.registerLivestockPanel).toHaveBeenCalledTimes(1);
      expect(component.isSubmitting()).toBe(false);
    });

    it('confirm() ignores a second call while saving', async () => {
      api.registerLivestockPanel.mockResolvedValueOnce(PREVIEW);
      await component.review();
      const d = deferred<PanelLivestockResponse>();
      api.registerLivestockPanel.mockReturnValue(d.promise);
      const first = component.confirm();
      const second = component.confirm();
      expect(component.phase()).toBe('saving');
      d.resolve(RECORDED);
      await Promise.all([first, second]);
      expect(api.registerLivestockPanel).toHaveBeenCalledTimes(2);
    });

    it('registerAnyway() ignores a second call while saving', async () => {
      api.registerLivestockPanel
        .mockResolvedValueOnce(PREVIEW)
        .mockResolvedValueOnce({ status: 'duplicate_recent', message: 'm' });
      await component.review();
      await component.confirm();
      const d = deferred<PanelLivestockResponse>();
      api.registerLivestockPanel.mockReturnValue(d.promise);
      const first = component.registerAnyway();
      const second = component.registerAnyway();
      d.resolve(RECORDED);
      await Promise.all([first, second]);
      expect(api.registerLivestockPanel).toHaveBeenCalledTimes(3);
    });

    it('does not fall into the legacy createLivestock', async () => {
      await component.submitForm();
      expect(api.createLivestock).not.toHaveBeenCalled();
    });
  });
});
