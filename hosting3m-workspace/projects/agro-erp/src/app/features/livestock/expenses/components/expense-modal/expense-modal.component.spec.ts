import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Subject } from 'rxjs';
import { AuthService } from 'core-auth';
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
