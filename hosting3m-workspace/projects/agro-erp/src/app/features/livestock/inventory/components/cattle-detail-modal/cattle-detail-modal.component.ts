import { Component, inject, Input, Output, EventEmitter, signal, computed, OnInit, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ValidatorFn, Validators, ReactiveFormsModule } from '@angular/forms';
import { CattleApiService } from '@core/services/cattle-api.service';
import { ExpenseModalComponent } from '../../../expenses/components/expense-modal/expense-modal.component';
import { KpiCardComponent } from '@shared/expenses-ui/kpi-card.component';
import { formatMoney } from '@shared/expenses-ui/expenses-ui.util';
import { REFERENCE_PRICE_PER_KG, categoryLabel } from '../../../expenses/livestock-expense.util';
import { TenantService } from 'core-auth';
import { RfidInputDirective, isValidIso15, rfidIso15Validator } from 'ui-rfid-scanner';
import { ProductionUnitLotService } from '@features/admin/services/production-unit-lot.service';
import { isFlowOnlyStatus } from '@shared/utils/herd-status.util';
import { ToastService } from '@shared/services/toast.service';
import { LivestockCaptureInput, LivestockCaptureKind } from '@features/offline-capture/models/capture.model';
import { OfflineCaptureService } from '@features/offline-capture/services/offline-capture.service';
import { animalTitle, livestockDraft, livestockInput, validateLivestockCapture } from '@features/offline-capture/utils/livestock-capture.util';
import { isPanelAltaEnabledForTenant } from '../../../panel-livestock.switch';
import { canUsePanelAlta, daysSinceInMexicoCity, orderPanelEntries, todayInMexicoCity, validatePanelWeight } from '../../../panel-livestock.util';
import {
  PanelLivestockInput,
  PanelLivestockIssue,
  PanelLivestockOptions,
  PanelLivestockResponse,
  PanelLivestockStatus,
  PanelLivestockWarning
} from '../../../models/panel-livestock.model';

/** Steps of the panel ALTA flow. `blocked` = hard/soft duplicate or forbidden; `error` = nothing was confirmed. */
export type PanelPhase = 'editing' | 'checking' | 'previewing' | 'saving' | 'saved' | 'blocked' | 'error';
export type PanelBlockKind = 'duplicate' | 'duplicate_other_company' | 'exists_without_upp' | 'duplicate_recent' | 'forbidden';

export const PANEL_FORBIDDEN_MESSAGE = 'Tu rol no permite dar de alta animales.';
export const PANEL_NO_TENANT_MESSAGE = 'No hay un rancho activo claro. Selecciona la empresa en la que vas a registrar el animal.';
export const PANEL_UNCERTAIN_SAVE_MESSAGE =
  'No pudimos confirmar si el animal se guardó. Revisa la lista de ganado antes de volver a intentarlo.';
/** Shown for any unique violation of the create/edit save; never carries gateway text or a constraint name. */
export const DUPLICATE_IDENTIFIER_MESSAGE =
  'Ese identificador ya está registrado. Revisa el número o consulta a un administrador.';
export const PANEL_SAVED_MESSAGE = 'Animal registrado.';
/** Direct sale by a role other than ADMIN of the active company. */
export const DIRECT_SALE_FORBIDDEN_MESSAGE =
  'Solo un administrador puede vender directo desde el censo. Pide la venta con el asistente para que la autoricen.';
export const REQUIRED_FIELDS_MESSAGE = 'Completa los campos obligatorios.';

export const CALF_SEX_REQUIRED_MESSAGE = 'Elige el sexo de la cría.';
export const BIRTH_SAVED_MESSAGE = 'Parto registrado. La cría ya está en el censo, ligada a su madre.';
export const BIRTH_NOT_SAVED_MESSAGE = 'No se registró el parto.';
export const BIRTH_DUPLICATE_MESSAGE = 'La madre ya tiene un parto cercano a esa fecha. No se registró nada.';

function assertNever(value: never): never {
  throw new Error(`Estado no manejado del alta de ganado: ${String(value)}`);
}

/** True for any Postgres unique violation reported by the gateway, whatever the constraint or language. */
function isUniqueViolationError(error: unknown): boolean {
  const message = typeof (error as { message?: unknown })?.message === 'string' ? (error as { message: string }).message : '';
  return /duplicate key|unique constraint/i.test(message);
}

@Component({
  selector: 'app-cattle-detail-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, ExpenseModalComponent, KpiCardComponent, RfidInputDirective],
  templateUrl: './cattle-detail-modal.component.html',
  styleUrls: ['./cattle-detail-modal.component.scss']
})
export class CattleDetailModalComponent implements OnInit {
  private fb = inject(FormBuilder);
  private cattleApi = inject(CattleApiService);
  private tenantService = inject(TenantService);
  private unitService = inject(ProductionUnitLotService);
  private toast = inject(ToastService);
  private captures = inject(OfflineCaptureService);
  private destroyRef = inject(DestroyRef);

  @Input() actionType: 'ALTA' | 'SALUD' | 'PESO' | 'EDITAR' | 'COSTOS' | 'SALIDA' = 'ALTA';
  @Input() selectedRfid: string = '';
  @Input() livestockId: string = '';
  @Input() selectedAnimal: any = null;
  @Output() close = new EventEmitter<boolean>();

  public isSaving = signal<boolean>(false);

  /** Decided once, when the modal opens, from the ACTIVE tenant's allow-list. Not listed / no tenant = legacy flow. */
  public panelFlow: boolean = isPanelAltaEnabledForTenant(this.tenantService.activeTenantId());
  private readonly today = todayInMexicoCity();

  // Estado del sub-módulo COSTOS
  public animalExpenses = signal<any[]>([]);
  public loadingCosts = signal(false);
  public showSubExpenseModal = signal(false);

  public totalCost = computed(() =>
    this.animalExpenses().reduce((sum, e) => sum + Number(e.amount || 0), 0)
  );

  // COSTOS tab presentation (same data as before; the price is the dashboard's reference price).
  public readonly money = formatMoney;
  public readonly refPrice = REFERENCE_PRICE_PER_KG;
  public readonly categoryLabel = categoryLabel;
  public weightKg = computed(() => {
    const w = Number(this.selectedAnimal?.current_weight_kg || 0);
    return Number.isFinite(w) && w > 0 ? w : 0;
  });
  public estimatedValue = computed(() => this.weightKg() * REFERENCE_PRICE_PER_KG);
  public costBalance = computed(() => this.estimatedValue() - this.totalCost());

  public costPerKg = computed(() => {
    const weight = Number(this.selectedAnimal?.current_weight_kg || 0);
    return weight > 0 ? this.totalCost() / weight : 0;
  });

  // Referencia visual (no autoritativa) de vigencia normativa TB/BR. La validación real la hace el SP.
  public diasDesde(fecha?: string): number | null {
    return daysSinceInMexicoCity(fecha);
  }

  // Postgres rechaza '' en columnas date ("invalid input syntax for type date").
  // Los selects/inputs opcionales del form mandan '' cuando quedan vacíos; se normalizan a null.
  private sanitizeDates(payload: any): any {
    return {
      ...payload,
      tb_test_date: payload.tb_test_date || null,
      br_test_date: payload.br_test_date || null
    };
  }

  public altaForm: FormGroup = this.fb.group({
    rfid_siniiga: ['S/N', [Validators.required]], // Por defecto S/N
    numero_fuego: [''], // 🐂 NUEVO: Número interno o de fierro
    electronic_rfid: ['', [rfidIso15Validator]],
    business_model: ['CRIA', Validators.required],
    category: ['VACA', Validators.required],
    current_status: ['ACTIVO', Validators.required],
    current_weight_kg: ['', [Validators.required, Validators.min(1)]],
    birth_date: [this.today, Validators.required],
    upp_origen: [''],
    tb_test_date: [''],
    br_test_date: ['']
  });

  public saludForm: FormGroup = this.fb.group({
    livestock_id: [''],
    rfid_siniiga: [{ value: '', disabled: true }, Validators.required],
    event_type: ['VACUNACION', Validators.required],
    event_date: [this.today, Validators.required],
    description: [''],
    // 🩺 NUEVOS CAMPOS CLÍNICOS PARA REPRODUCCIÓN (Mapeados del Excel)
    dx_resultado: ['VACIA'], // 'VACIA' o 'PREÑADA'
    dx_dias_gestacion: [0], // Ej. 120 (Si está preñada)
    dx_condicion: ['UNE'], // UNE, UT, etc.
    dx_ovario: ['N/A'], // OI, OD, N/A
    // PARTO only: the calf to create.
    calf_sex: [''],
    birth_weight_kg: ['']
  });
  /** Set when the dam already has a close birth: a notice shown until the user confirms or edits. */
  public birthDuplicateNotice = signal<string | null>(null);

  public pesoForm: FormGroup = this.fb.group({
    livestock_id: [''],
    rfid_siniiga: [{ value: '', disabled: true }, Validators.required],
    weight_kg: ['', [Validators.required, Validators.min(1)]],
    log_date: [this.today, Validators.required]
  });

  /** Chip stored for the animal being edited; a legacy value is only validated once the user changes it. */
  private storedElectronicRfid = '';

  /** Status of the animal when the dialog opened. */
  private storedStatus = '';
  /** Sold, dead or removed: the status is shown but cannot be edited. */
  public statusLocked = false;
  /** Living animal: keep its status or set it to ACTIVO. Sales and deaths have their own flow. */
  public statusOptions: string[] = ['ACTIVO'];

  /** 'PREÑADA' -> 'Preñada', 'BAJA_MORTANDAD' -> 'Baja mortandad'. */
  public statusLabel(status: string): string {
    const text = status.replace(/_/g, ' ').toLowerCase();
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  private readonly editRfidValidator: ValidatorFn = (control) =>
    control.dirty && control.value !== this.storedElectronicRfid ? rfidIso15Validator(control) : null;

  public editForm: FormGroup = this.fb.group({
    rfid_siniiga: ['', Validators.required],
    numero_fuego: [''],
    electronic_rfid: ['', [this.editRfidValidator]],
    business_model: ['CRIA', Validators.required],
    category: ['VACA', Validators.required],
    current_status: ['ACTIVO', Validators.required],
    current_weight_kg: ['', [Validators.required, Validators.min(1)]],
    birth_date: ['', Validators.required],
    upp_origen: [''],
    tb_test_date: [''],
    br_test_date: ['']
  });

  // ───────────────────────── Panel ALTA flow (enabled per tenant, see panel-livestock.switch.ts) ─────────────────────────
  // editing → checking → previewing → saving → saved, plus blocked / error. `isSubmitting` is checked at the
  // START of every action (a disabled button is not enough against a fast double click or Enter). No retries.
  public readonly panelCategories = ['VACA', 'TORO', 'NOVILLO', 'BECERRA'];
  public readonly panelSpecies = ['BOVINO', 'EQUINO', 'OVINO', 'CAPRINO', 'PORCINO'];

  public phase = signal<PanelPhase>('editing');
  public isSubmitting = signal<boolean>(false);
  public success = signal<string | null>(null);
  public error = signal<string | null>(null);
  /** Message of palm / invalid answers: the user stays in step 1. */
  public formMessage = signal<string | null>(null);
  public issues = signal<PanelLivestockIssue[]>([]);
  public fieldErrors = signal<Record<string, string>>({});
  public warnings = signal<PanelLivestockWarning[]>([]);
  public preview = signal<Record<string, unknown> | null>(null);
  public previewNotice = signal<string | null>(null);
  public blockKind = signal<PanelBlockKind | null>(null);
  public blockMessage = signal<string | null>(null);
  public existingAnimal = signal<Record<string, unknown> | null>(null);
  public uppOptions = signal<{ value: string; label: string }[]>([]);
  public uppOptionsLoaded = signal<boolean>(false);
  private previewHash = '';

  /** Label stored in the animal being edited; it stays selectable even if the company was renamed. */
  private readonly storedOriginUpp = signal<string>('');
  /** `upp_origen` holds the name of the company that owns the animal (migration 023): offer only the active one. */
  public readonly originUppOptions = computed(() => {
    const names = [this.tenantService.activeTenant()?.company_name, this.storedOriginUpp()];
    return [...new Set(names.filter((name): name is string => !!name?.trim()))];
  });

  public panelForm: FormGroup = this.fb.group({
    upp: [''],
    lot: [''],
    species: ['BOVINO'],
    category: ['VACA'],
    business_model: ['CRIA'],
    ear_tag: [''], // empty = no tag (the old 'S/N' literal is not sent)
    fire_number: [''],
    electronic_rfid: ['', [rfidIso15Validator]],
    weight_kg: [''],
    birth_date: [this.today],
    origin_upp: [''],
    tb_test_date: [''],
    br_test_date: [''],
    notes: ['']
  });

  /** UPP options offered by the SP's `need_info` for the `upp` field. */
  public uppIssueOptions = computed(() => {
    const issue = this.issues().find(i => i.field === 'upp' && Array.isArray(i.options) && i.options.length > 0);
    return (issue?.options ?? []).map(o => {
      const opt = (o ?? {}) as Record<string, unknown>;
      const code = String(opt['upp_code'] ?? '');
      const name = String(opt['upp'] ?? code);
      return { value: code || name, label: code && name !== code ? `${name} (${code})` : name };
    });
  });

  /** Issues whose field has no control in the form: shown in a general list. */
  public generalIssues = computed(() =>
    this.issues().filter(i => !(i.field in this.panelForm.controls))
  );

  public previewRows = computed(() =>
    orderPanelEntries(this.preview()).map(([key, value]) => ({ key, label: this.previewLabel(key), value: this.previewValue(value) }))
  );

  /** duplicate_recent shows the values just entered, not an existing animal. */
  public existingTitle = computed(() => (this.blockKind() === 'duplicate_recent' ? 'Datos del registro' : 'Animal existente'));

  public existingRows = computed(() =>
    orderPanelEntries(this.existingAnimal()).map(([key, value]) => ({ key, label: this.previewLabel(key), value: this.previewValue(value) }))
  );

  private static readonly PREVIEW_LABELS: Record<string, string> = {
    empresa: 'Empresa', upp: 'UPP', upp_code: 'Clave UPP', lote: 'Lote', especie: 'Especie', categoria: 'Categoría',
    modelo_negocio: 'Modelo de negocio', arete: 'Arete', sin_arete_oficial: 'Sin arete oficial', numero_fuego: 'Nº a fuego',
    rfid_electronico: 'Chip RFID', peso_kg: 'Peso (kg)', fecha_nacimiento: 'Fecha de nacimiento', upp_origen: 'UPP de origen',
    prueba_tb: 'Prueba TB', prueba_br: 'Prueba brucelosis', notas: 'Notas', category: 'Categoría', current_status: 'Estado',
    campo: 'Campo', identificador: 'Identificador'
  };

  /** Human label for a field name (form control or SP key). */
  public fieldLabel(field: string): string {
    return CattleDetailModalComponent.FIELD_LABELS[field] ?? CattleDetailModalComponent.PREVIEW_LABELS[field] ?? field;
  }

  private static readonly FIELD_LABELS: Record<string, string> = {
    upp: 'UPP', lot: 'Lote', species: 'Especie', category: 'Categoría', business_model: 'Modelo de negocio',
    ear_tag: 'Arete', fire_number: 'Nº a fuego', electronic_rfid: 'Chip RFID', weight_kg: 'Peso',
    birth_date: 'Fecha de nacimiento', origin_upp: 'UPP de origen', tb_test_date: 'Fecha prueba TB',
    br_test_date: 'Fecha brucelosis', notes: 'Notas', tenant_id: 'Empresa', actor_email: 'Usuario'
  };

  private previewLabel(key: string): string {
    return CattleDetailModalComponent.PREVIEW_LABELS[key] ?? key;
  }

  private previewValue(value: unknown): string {
    if (value === true) return 'Sí';
    if (value === false) return 'No';
    return value === null || value === undefined ? '' : String(value);
  }

  /** Role of the ACTIVE tenant (same source as cattle-list); the gateway re-checks it. */
  public canUsePanel = computed(() => canUsePanelAlta(this.tenantService.activeTenant()?.role));

  public issueFor(field: string): PanelLivestockIssue | undefined {
    return this.issues().find(i => i.field === field);
  }

  public fieldError(field: string): string | null {
    return this.fieldErrors()[field] ?? this.issueFor(field)?.message ?? null;
  }

  public pickUpp(value: string): void {
    this.panelForm.patchValue({ upp: value });
    this.issues.set(this.issues().filter(i => i.field !== 'upp'));
  }

  private get hasActiveTenant(): boolean {
    const id = this.tenantService.activeTenantId();
    return id !== null && id !== undefined && String(id).trim() !== '';
  }

  private async loadPanelUpps(): Promise<void> {
    try {
      const units = await this.unitService.getProductionUnits();
      this.uppOptions.set(
        units.filter(u => u.isActive).map(u => ({ value: u.uppCode, label: `${u.ranchName} (${u.uppCode})` }))
      );
    } catch {
      // Not fatal: with several UPPs the SP answers need_info with the options.
      this.uppOptions.set([]);
    } finally {
      this.uppOptionsLoaded.set(true);
    }
  }

  private resetOutcome(): void {
    this.error.set(null);
    this.formMessage.set(null);
    this.issues.set([]);
    this.fieldErrors.set({});
    this.blockKind.set(null);
    this.blockMessage.set(null);
    this.existingAnimal.set(null);
  }

  private panelInput(): PanelLivestockInput {
    return this.panelForm.getRawValue() as PanelLivestockInput;
  }

  /** Step 1 → SP with confirmed=false. */
  public async review(): Promise<void> {
    if (this.isSubmitting()) return;
    if (this.phase() !== 'editing') return;
    this.resetOutcome();
    if (!this.canUsePanel()) return this.blockForbidden();
    if (!this.hasActiveTenant) return this.fail(PANEL_NO_TENANT_MESSAGE);
    const weightError = validatePanelWeight(this.panelForm.getRawValue().weight_kg);
    if (weightError) {
      this.fieldErrors.set({ weight_kg: weightError });
      return;
    }
    if (this.panelForm.get('electronic_rfid')?.invalid) {
      this.fieldErrors.set({ electronic_rfid: 'El chip electrónico debe tener exactamente 15 dígitos.' });
      return;
    }

    this.isSubmitting.set(true);
    this.phase.set('checking');
    try {
      const res = await this.cattleApi.registerLivestockPanel(this.panelInput());
      this.handleResponse(res);
    } catch (e: any) {
      this.handleFailure(e, 'review');
    } finally {
      this.isSubmitting.set(false);
    }
  }

  /** Step 2 → SP with confirmed=true and the hash of the preview the user is looking at. */
  public async confirm(): Promise<void> {
    if (this.isSubmitting()) return;
    if (this.phase() !== 'previewing' || !this.previewHash) return;
    await this.send({ confirm: true, previewHash: this.previewHash });
  }

  /** duplicate_recent only: the user says it is another animal. Reuses the current preview hash. */
  public async registerAnyway(): Promise<void> {
    if (this.isSubmitting()) return;
    if (this.phase() !== 'blocked' || this.blockKind() !== 'duplicate_recent' || !this.previewHash) return;
    await this.send({ confirm: true, previewHash: this.previewHash, forceDuplicate: true });
  }

  private async send(opts: PanelLivestockOptions): Promise<void> {
    this.resetOutcome();
    if (!this.canUsePanel()) return this.blockForbidden();
    if (!this.hasActiveTenant) return this.fail(PANEL_NO_TENANT_MESSAGE);

    this.isSubmitting.set(true);
    this.phase.set('saving');
    try {
      const res = await this.cattleApi.registerLivestockPanel(this.panelInput(), opts);
      this.handleResponse(res);
    } catch (e: any) {
      this.handleFailure(e, 'confirm');
    } finally {
      this.isSubmitting.set(false);
    }
  }

  public backToEditing(): void {
    if (this.isSubmitting()) return;
    this.previewHash = '';
    this.preview.set(null);
    this.warnings.set([]);
    this.previewNotice.set(null);
    this.resetOutcome();
    this.phase.set('editing');
  }

  private handleFailure(e: any, step: 'review' | 'confirm'): void {
    // A confirm that threw may or may not have reached the database: never say it failed cleanly.
    if (step === 'confirm') return this.fail(PANEL_UNCERTAIN_SAVE_MESSAGE);
    this.fail(e?.message || 'Error de conexión');
  }

  private fail(message: string): void {
    // Whatever happened, nothing is confirmed: never success. The hash is dropped so a retry needs a new preview.
    this.previewHash = '';
    this.error.set(message);
    this.phase.set('error');
  }

  private blockForbidden(): void {
    this.blockKind.set('forbidden');
    this.blockMessage.set(PANEL_FORBIDDEN_MESSAGE);
    this.phase.set('blocked');
  }

  private handleResponse(res: PanelLivestockResponse): void {
    const status: PanelLivestockStatus = res?.status;
    switch (status) {
      case 'preview':
      case 'preview_required': {
        if (!res.preview_hash || !res.preview) return this.fail('El servidor no devolvió la vista previa del alta.');
        this.previewHash = res.preview_hash;
        this.preview.set(res.preview);
        this.warnings.set(res.warnings ?? []);
        this.previewNotice.set(status === 'preview_required' ? (res.message ?? 'Los datos cambiaron: revisa la nueva vista previa.') : null);
        this.phase.set('previewing');
        return;
      }
      case 'recorded': {
        if (!res.livestock_id) return this.fail(this.phase() === 'saving' ? PANEL_UNCERTAIN_SAVE_MESSAGE : 'El servidor no confirmó el alta del animal.');
        this.previewHash = '';
        this.success.set(res.message || PANEL_SAVED_MESSAGE);
        this.phase.set('saved');
        this.closeModal(true);
        return;
      }
      case 'need_info': {
        const issues = res.issues ?? [];
        this.previewHash = '';
        this.issues.set(issues);
        this.formMessage.set(issues.length ? null : (res.message ?? 'Faltan datos para registrar el animal.'));
        this.phase.set('editing');
        return;
      }
      case 'duplicate':
      case 'duplicate_other_company':
      case 'exists_without_upp':
        this.block(status, res);
        return;
      case 'duplicate_recent':
        // Keep the hash of the preview already shown: this answer does not carry a new one.
        this.block(status, res);
        return;
      case 'forbidden':
        this.blockKind.set('forbidden');
        this.blockMessage.set(PANEL_FORBIDDEN_MESSAGE);
        this.phase.set('blocked');
        return;
      case 'palm':
      case 'invalid':
        this.previewHash = '';
        this.formMessage.set(res.message || 'No se pudo registrar el animal con estos datos.');
        this.phase.set('editing');
        return;
      default:
        return assertNever(status);
    }
  }

  private block(kind: Exclude<PanelBlockKind, 'forbidden'>, res: PanelLivestockResponse): void {
    if (kind !== 'duplicate_recent') this.previewHash = '';
    this.blockKind.set(kind);
    this.blockMessage.set(res.message || 'Este animal ya está registrado.');
    // Existing animal data the procedure returned (never anything about another company).
    const known = ['category', 'current_status', 'upp', 'arete', 'campo', 'identificador'];
    const existing: Record<string, unknown> = {};
    // duplicate_recent returns the values of the animal already saved as `preview`.
    if (kind === 'duplicate_recent' && res.preview) Object.assign(existing, res.preview);
    for (const k of known) if (res[k] !== undefined && res[k] !== null && res[k] !== '') existing[k] = res[k];
    this.existingAnimal.set(Object.keys(existing).length ? existing : null);
    this.phase.set('blocked');
  }

  ngOnInit() {
    if (this.panelFlow && this.actionType === 'ALTA') {
      if (!this.canUsePanel()) this.blockForbidden();
      else if (!this.hasActiveTenant) this.fail(PANEL_NO_TENANT_MESSAGE);
      else void this.loadPanelUpps();
    }
    if (this.selectedRfid) {
      this.saludForm.patchValue({ rfid_siniiga: this.selectedRfid, livestock_id: this.livestockId });
      this.pesoForm.patchValue({ rfid_siniiga: this.selectedRfid, livestock_id: this.livestockId });
    }
    // Any edit invalidates the pending confirmation: it was given for the previous data.
    this.saludForm.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.birthDuplicateNotice.set(null));
    if (this.actionType === 'COSTOS' && this.livestockId) {
      this.loadAnimalCosts();
    }
    if (this.selectedAnimal && this.actionType === 'EDITAR') {
      this.storedElectronicRfid = this.selectedAnimal.electronic_rfid ?? '';
      this.storedStatus = this.selectedAnimal.current_status ?? '';
      this.statusLocked = isFlowOnlyStatus(this.storedStatus);
      this.statusOptions = [...new Set([this.storedStatus, 'ACTIVO'])].filter(Boolean);
      this.storedOriginUpp.set(this.selectedAnimal.upp_origen ?? '');
      this.editForm.patchValue({
        rfid_siniiga: this.selectedAnimal.rfid_siniiga,
        numero_fuego: this.selectedAnimal.numero_fuego ?? '',
        electronic_rfid: this.selectedAnimal.electronic_rfid ?? '',
        business_model: this.selectedAnimal.business_model,
        category: this.selectedAnimal.category,
        current_status: this.selectedAnimal.current_status,
        current_weight_kg: this.selectedAnimal.current_weight_kg,
        birth_date: this.selectedAnimal.birth_date?.split('T')[0] ?? '',
        upp_origen: this.selectedAnimal.upp_origen ?? '',
        tb_test_date: this.selectedAnimal.tb_test_date?.split('T')[0] ?? '',
        br_test_date: this.selectedAnimal.br_test_date?.split('T')[0] ?? ''
      });
    }
  }

  /** True when the stored chip is not a 15-digit number and the user has not changed it: warn, never block. */
  public get legacyRfidWarning(): boolean {
    const chip = this.editForm.get('electronic_rfid');
    return !!chip && chip.value === this.storedElectronicRfid && !!this.storedElectronicRfid
      && !isValidIso15(this.storedElectronicRfid);
  }

  public async submitForm(confirmedBirth = false) {
    // The new ALTA flow has its own actions (review / confirm); never fall into the legacy createLivestock.
    if (this.panelFlow && this.actionType === 'ALTA') return;
    const activeForm = ({ ALTA: this.altaForm, SALUD: this.saludForm, PESO: this.pesoForm, EDITAR: this.editForm } as Record<string, FormGroup | undefined>)[this.actionType];
    if (activeForm?.invalid) {
      activeForm.markAllAsTouched();
      this.toast.error(REQUIRED_FIELDS_MESSAGE);
      return;
    }

    if (this.isSaving()) return;
    this.isSaving.set(true);

    try {
      if ((this.actionType === 'SALUD' || this.actionType === 'PESO') && this.captures.livestockEnabled()) {
        await this.saveCapture();
        return;
      }
      // 2. Enviar a PostgreSQL vía Meta-CRUD
      if (this.actionType === 'ALTA') {
        const payload = this.sanitizeDates(this.altaForm.value);
        await this.cattleApi.createLivestock(payload);
      }
      else if (this.actionType === 'SALUD') {
        const payload = this.saludForm.getRawValue();
        if (payload.event_type === 'PARTO') {
          await this.saveBirth(payload, confirmedBirth);
          return;
        }

        // Empaquetamos la metadata clínica basándonos en el Excel
        const clinicalMetadata = payload.event_type === 'PALPACION' ? {
          resultado: payload.dx_resultado,
          dias_gestacion: payload.dx_resultado === 'PREÑADA' ? payload.dx_dias_gestacion : 0,
          condicion_utero: payload.dx_condicion,
          ovario_afectado: payload.dx_ovario
        } : {};

        await this.cattleApi.createHealthLog({
          livestock_id: payload.livestock_id,
          event_type: payload.event_type,
          event_date: payload.event_date,
          description: payload.description,
          medicines_json: clinicalMetadata // Magia pura: El JSON se guarda en PostgreSQL
        });
      }
      else if (this.actionType === 'PESO') {
        const payload = this.pesoForm.getRawValue();
        await this.cattleApi.createWeightLog({
          livestock_id: payload.livestock_id,
          weight_kg: payload.weight_kg,
          log_date: payload.log_date,
          source_device: 'CAPTURA_MANUAL'
        });
      }
      else if (this.actionType === 'EDITAR') {
        const { current_status, ...fields } = this.editForm.value;
        // Send the status only when the user changed it: the list may be old, and re-sending the status it had would
        // undo a sale or a death approved in the meantime.
        const statusChanged = !this.statusLocked && current_status !== this.storedStatus;
        await this.cattleApi.updateLivestock(
          this.livestockId,
          this.sanitizeDates(statusChanged ? { ...fields, current_status } : fields)
        );
      }
      else if (this.actionType === 'SALIDA') {
        // Re-checked on submit: the role of the active company can change while the modal is open.
        if ((this.tenantService.activeTenant()?.role || '').toUpperCase() !== 'ADMIN') {
          this.toast.error(DIRECT_SALE_FORBIDDEN_MESSAGE);
          return;
        }
        const electronicRfid = this.selectedAnimal?.electronic_rfid;
        if (!electronicRfid) throw new Error('Este animal no tiene RFID electrónico (bolo ruminal) registrado.');

        const resultado = await this.cattleApi.procesarSalidaGanado(electronicRfid);
        if (!resultado.success) {
          this.toast.error(`Salida rechazada por normativa: ${resultado.motivo}`);
          this.closeModal(false); // No hubo cambios en BD, no hace falta recargar
          return;
        }
      }

      this.toast.success('Registro guardado correctamente.');
      this.closeModal(true); // Emitimos true para que la tabla se recargue

    } catch (error: any) {
      if (isUniqueViolationError(error)) {
        // Do not log or show the gateway text: it can name a constraint (and so hint at other tenants).
        console.error('Error al guardar: identificador duplicado.');
        this.toast.error(DUPLICATE_IDENTIFIER_MESSAGE);
        return;
      }
      console.error('Error al guardar en PostgreSQL:', error);
      this.toast.error(`Ocurrió un error al guardar: ${error.message || 'Error de conexión'}`);
    } finally {
      this.isSaving.set(false);
    }
  }

  /** Weigh-in, health event or birth: recorded now, or kept in «Pendientes» without a connection or when the server asks something. */
  private async saveCapture(): Promise<void> {
    const text = (value: unknown) => String(value ?? '');
    let kind: LivestockCaptureKind = 'LIVESTOCK_WEIGHT';
    let values: Partial<LivestockCaptureInput>;
    if (this.actionType === 'PESO') {
      const form = this.pesoForm.getRawValue();
      values = { eventDate: text(form.log_date), weightKg: text(form.weight_kg) };
    } else {
      const form = this.saludForm.getRawValue();
      kind = form.event_type === 'PARTO' ? 'LIVESTOCK_BIRTH' : 'LIVESTOCK_HEALTH';
      values = {
        eventDate: text(form.event_date), eventType: text(form.event_type), description: text(form.description), result: text(form.dx_resultado),
        gestationDays: text(form.dx_dias_gestacion), uterus: text(form.dx_condicion), ovary: text(form.dx_ovario), calfSex: text(form.calf_sex),
        weightKg: text(form.birth_weight_kg),
      };
    }
    const input = livestockInput({ ...values, livestockId: this.livestockId });
    const invalid = validateLivestockCapture(kind, input, todayInMexicoCity());
    if (invalid) {
      this.toast.error(invalid);
      return;
    }
    const outcome = await this.captures.submit(livestockDraft(kind, input, animalTitle(this.selectedRfid, this.selectedAnimal?.numero_fuego)));
    if (outcome.kind === 'refused') {
      this.toast.error(outcome.message);
      return;
    }
    if (outcome.kind === 'recorded') this.toast.success(kind === 'LIVESTOCK_BIRTH' ? BIRTH_SAVED_MESSAGE : 'Registro guardado correctamente.');
    else this.toast.info(outcome.reason === 'question' ? `${outcome.message} Quedó en «Pendientes».` : outcome.message);
    this.closeModal(outcome.kind === 'recorded');
  }

  /** A birth creates the calf through its procedure; it is never saved as a plain health event. */
  private async saveBirth(payload: Record<string, string>, confirmed: boolean): Promise<void> {
    this.birthDuplicateNotice.set(null);
    if (!payload['calf_sex']) {
      this.toast.error(CALF_SEX_REQUIRED_MESSAGE);
      return;
    }
    const res = await this.cattleApi.registerBirthPanel({
      damId: this.livestockId,
      calfSex: payload['calf_sex'],
      birthDate: payload['event_date'],
      birthWeightKg: payload['birth_weight_kg'],
      notes: payload['description'],
      force: confirmed
    });
    switch (res.status) {
      case 'recorded':
        this.toast.success(BIRTH_SAVED_MESSAGE);
        this.closeModal(true);
        return;
      case 'duplicate_skipped':
        this.toast.info(res.message || 'Este parto ya estaba registrado.');
        this.closeModal(true);
        return;
      case 'possible_duplicate':
        this.birthDuplicateNotice.set(BIRTH_DUPLICATE_MESSAGE);
        return;
      default:
        this.toast.error(res.message || BIRTH_NOT_SAVED_MESSAGE);
    }
  }

  public async loadAnimalCosts() {
    this.loadingCosts.set(true);
    try {
      const expenses = await this.cattleApi.getExpensesByAnimal(this.livestockId);
      this.animalExpenses.set(expenses);
    } finally {
      this.loadingCosts.set(false);
    }
  }

  public closeModal(saved: boolean = false) {
    this.close.emit(saved);
  }
}