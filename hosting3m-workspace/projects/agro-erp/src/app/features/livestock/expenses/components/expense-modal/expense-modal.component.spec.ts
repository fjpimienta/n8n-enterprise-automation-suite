import { ComponentFixture, TestBed } from '@angular/core/testing';

import { HttpErrorResponse } from '@angular/common/http';
import { Subject } from 'rxjs';
import { CattleApiService, UNCONFIRMED_EXPENSE_MESSAGE } from '@core/services/cattle-api.service';
import { AuthService } from 'core-auth';
import { OfflineCaptureService } from '@features/offline-capture/services/offline-capture.service';
import { ExpenseModalComponent } from './expense-modal.component';

describe('ExpenseModalComponent', () => {
  let component: ExpenseModalComponent;
  let fixture: ComponentFixture<ExpenseModalComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ExpenseModalComponent],
      // sessionEvents$ is subscribed by CattleDataService (#1111); the herd is not read by these tests.
      providers: [{ provide: AuthService, useValue: { getSessionScope: () => null, getSessionState: () => 'expired', sessionEvents$: new Subject() } }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ExpenseModalComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('proposes the Mexico City day after 18:00, when the UTC date is already the next one', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T02:30:00Z') });
    try {
      const evening = TestBed.createComponent(ExpenseModalComponent).componentInstance;
      expect(evening.expenseForm.value.expense_date).toBe('2026-12-24');
      evening.expenseForm.controls.expense_date.setValue('2026-12-01');
      evening['resetForm']();
      expect(evening.expenseForm.value.expense_date).toBe('2026-12-24');
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists the health events with their Mexico City day', () => {
    component.selectedAnimal.set({ id: 'a1' });
    component.healthLogs.set([
      { id: 'h1', event_type: 'VACUNA', event_date: '2026-11-13T07:30:00.000Z' }, // stored by the agent at 19:30 of the 12th
      { id: 'h2', event_type: 'PALPACION', event_date: '2026-11-13T06:00:00.000Z' }, // captured with a date
      { id: 'h3', event_type: 'OTRO', event_date: null }
    ]);
    fixture.detectChanges();
    const options = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('option')).map(o => o.textContent?.trim());
    expect(options).toEqual(expect.arrayContaining(['VACUNA — 12/11/2026', 'PALPACION — 13/11/2026', 'OTRO — sin fecha']));
  });

  describe('company with offline capture', () => {
    const fill = () => {
      component.selectedAnimal.set({ id: 'a1', rfid_siniiga: '123' });
      component.pickCategory('MEDICINA');
      component.expenseForm.controls.amount.setValue(10);
    };
    afterEach(() => vi.restoreAllMocks());

    it('hands the expense over once and closes when it is recorded or kept on the device', async () => {
      const captures = TestBed.inject(OfflineCaptureService);
      const create = vi.spyOn(TestBed.inject(CattleApiService), 'createExpense');
      const submit = vi.spyOn(captures, 'submit').mockResolvedValue({ kind: 'saved', reason: 'offline', message: 'Sin conexión' });
      vi.spyOn(captures, 'livestockEnabled').mockReturnValue(true);
      const saved = vi.fn();
      component.onSaveSuccess.subscribe(saved);
      fill();
      await component.submit();
      expect(submit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'LIVESTOCK_EXPENSE', title: 'Arete 123', payload: expect.objectContaining({ livestock_id: 'a1', amount: 10 }) }));
      expect(create).not.toHaveBeenCalled();
      expect(saved).toHaveBeenCalledTimes(1);
    });

    it('keeps the form open with the reason when it was refused', async () => {
      const captures = TestBed.inject(OfflineCaptureService);
      vi.spyOn(captures, 'submit').mockResolvedValue({ kind: 'refused', message: 'Sin permiso' });
      vi.spyOn(captures, 'livestockEnabled').mockReturnValue(true);
      fill();
      await component.submit();
      expect(component.saveError()).toBe('Sin permiso');
      expect(component.expenseForm.value.amount).toBe(10);
    });
  });

  describe('failed save', () => {
    const alertText = () => (fixture.nativeElement as HTMLElement).querySelector('[data-testid="expense-error"]')?.textContent?.trim();
    const http = (status: number, error: unknown) => new HttpErrorResponse({ status, error, url: 'https://example.invalid/crud' });

    async function submitWith(result: () => Promise<void>) {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(TestBed.inject(CattleApiService), 'createExpense').mockImplementation(result);
      component.pickCategory('MEDICINA');
      component.expenseForm.controls.amount.setValue(10);
      await component.submit();
      fixture.detectChanges();
    }
    afterEach(() => vi.restoreAllMocks());

    it.each([
      ['a gateway error', new Error('Monto inválido'), 'El gasto no se guardó: Monto inválido'],
      ['a rejected request', http(403, { message: 'Sin permiso' }), 'El gasto no se guardó: Sin permiso'],
      ['an unauthorized request', http(401, { mensaje: 'Acceso denegado' }), 'El gasto no se guardó: Acceso denegado'],
      ['a rejection without a reason', http(400, null), 'El gasto no se guardó. Intenta de nuevo.'],
      ['a dropped connection', http(0, null), UNCONFIRMED_EXPENSE_MESSAGE],
      ['a server failure', http(500, { message: 'internal' }), UNCONFIRMED_EXPENSE_MESSAGE],
      ['an unconfirmed answer', new Error(UNCONFIRMED_EXPENSE_MESSAGE), UNCONFIRMED_EXPENSE_MESSAGE]
    ])('shows %s, keeps the data and does not report success', async (_name, error, text) => {
      const saved = vi.fn();
      component.onSaveSuccess.subscribe(saved);
      await submitWith(() => Promise.reject(error));
      expect(alertText()).toBe(text);
      expect(saved).not.toHaveBeenCalled();
      expect(component.expenseForm.value.amount).toBe(10);
      expect(component.isSubmitting()).toBe(false);
    });

    it('clears the error when the next attempt succeeds', async () => {
      const saved = vi.fn();
      component.onSaveSuccess.subscribe(saved);
      await submitWith(() => Promise.reject(new Error('x')));
      await submitWith(() => Promise.resolve());
      expect(alertText()).toBeUndefined();
      expect(saved).toHaveBeenCalledTimes(1);
    });
  });

  describe('layout', () => {
    const render = () => {
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };
    const save = (el: HTMLElement) => el.querySelector('button[type=submit]') as HTMLButtonElement;

    it('disables the primary button until the form is valid and shows the amount in its label', () => {
      const el = render();
      expect(save(el).disabled).toBe(true);
      component.pickCategory('MEDICINA');
      component.expenseForm.controls.amount.setValue(1250.5);
      fixture.detectChanges();
      expect(save(el).disabled).toBe(false);
      expect(save(el).textContent).toContain('Guardar gasto · $1,250.50');
    });

    it('offers the four categories as chips and selects one into the form', () => {
      const el = render();
      const chips = Array.from(el.querySelectorAll('exp-category-chips button')) as HTMLButtonElement[];
      expect(chips.map(c => c.textContent?.trim())).toEqual(['Alimentación', 'Medicina y sanidad', 'Suplementos', 'Manejo y fletes']);
      chips[2].click();
      fixture.detectChanges();
      expect(component.expenseForm.value.category).toBe('SUPLEMENTOS');
      expect(chips[2].getAttribute('aria-pressed')).toBe('true');
    });

    it('keeps the optional fields under a collapsed "Más detalles" section and the form defaults', () => {
      const el = render();
      const details = el.querySelector('details') as HTMLDetailsElement;
      expect(details.open).toBe(false);
      expect(details.textContent).toContain('Más detalles (opcional)');
      expect(details.querySelector('#ls-exp-desc')).not.toBeNull();
      expect(details.querySelector('#ls-exp-qty')).not.toBeNull();
      expect(component.expenseForm.value.unit_measure).toBe('KG');
      expect(component.expenseForm.controls.amount.hasError('min')).toBe(false);
      component.expenseForm.controls.amount.setValue(0);
      expect(component.expenseForm.controls.amount.hasError('min')).toBe(true);
    });
  });
});
