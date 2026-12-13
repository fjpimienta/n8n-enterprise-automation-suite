import { CommonModule } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { friendlyError, formatDay } from '@features/finance/logic/gateway-error';
import { todayInMexico } from '@features/finance/logic/cash-ledger';
import { ExpenseService } from '@features/finance/services/expense.service';
import { TenantService } from 'core-auth';
import {
  accountLabel, buildReconciliation, MAX_REASON, METHOD_LABELS, methodLabel, MIN_REASON
} from '../../logic/reconciliation';
import type { EffectivePayment, PaymentMethod, Tracked, TransferKind } from '../../logic/reconciliation';
import type { ReconciliationLoad } from '../../services/reconciliation.service';
import { ReconciliationService } from '../../services/reconciliation.service';

type View = 'loading' | 'ok' | 'no_tenant' | 'unavailable' | 'forbidden' | 'not_configured' | 'mixed_companies' | 'error';
type Form = 'opening' | 'transfer' | 'correction' | 'expense_correction';
const PAYMENT_ROWS = 50;

interface ExpenseRow { id: number | string; description: string; dateText: string; amountText: string; method: string | null; methodText: string; corrected: boolean; originalText: string }

/**
 * Bank and cash reconciliation ("Conciliación banco y efectivo"). ADMIN only (route guard + gateway role + database rule).
 * Balances are DERIVED from what the system captured; there is no link to the real bank. The company, actor and role come from
 * the verified token, never from these forms. Every write has isSubmitting / success / error states, and a refusal
 * (including PERIOD_CLOSED) is shown as an error, never as a success.
 */
@Component({
  selector: 'app-bank-reconciliation',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<div class="container-fluid p-3 p-md-4">
  <div class="mb-4">
    <h2 class="page-title mb-0">Conciliación banco y efectivo</h2>
    <div class="text-muted small mt-1">Saldos calculados con lo que el sistema captura (no hay conexión con el banco). El efectivo es la caja chica.</div>
  </div>

  @if (view() === 'loading') { <div class="text-muted" data-test="loading">Cargando…</div> }
  @if (view() === 'no_tenant') { <div class="alert alert-danger" data-test="no-tenant">No hay una empresa activa verificada. Vuelve a iniciar sesión.</div> }
  @if (view() === 'unavailable') { <div class="alert alert-warning" data-test="unavailable">La conciliación aún no está habilitada en el servidor.</div> }
  @if (view() === 'forbidden') { <div class="alert alert-danger" data-test="forbidden">Solo el administrador puede ver la conciliación.</div> }
  @if (view() === 'not_configured') { <div class="alert alert-warning" data-test="not-configured">Esta empresa no tiene fecha de inicio de seguimiento.</div> }
  @if (view() === 'mixed_companies') { <div class="alert alert-danger" data-test="mixed">La respuesta no corresponde a la empresa activa; no se muestra por seguridad.</div> }
  @if (view() === 'error') { <div class="alert alert-danger" data-test="error">No se pudo cargar la conciliación. {{ loadError() }}</div> }

  @if (view() === 'ok') {
    <div class="card mb-3"><div class="card-body">
      <div class="text-muted small">Empresa activa</div>
      <div class="fw-bold" data-test="company">{{ companyName() }} <span class="text-muted small">(id {{ companyId() }})</span></div>
      <div class="text-muted small mt-2">Seguimiento desde <strong data-test="start">{{ day(start()) }}</strong>. Lo anterior no se considera.</div>
    </div></div>

    @if (rec().phase === 'not_started') {
      <div class="alert alert-info" data-test="not-started">El seguimiento empieza el {{ day(start()) }}. Aún no hay saldos que mostrar.</div>
    } @else {
      @if (!rec().ready) {
        <div class="alert alert-warning" data-test="needs-opening">Falta registrar los saldos iniciales al {{ day(start()) }}. Mientras tanto los saldos no son confiables.</div>
      }
      @if (rec().summary; as s) {
        <div class="row g-3 mb-3">
          @for (a of accounts; track a) {
            <div class="col-12 col-md-4">
              <div class="card h-100"><div class="card-body">
                <div class="text-muted small">{{ label(a) }}</div>
                <div class="h2 mb-1" [attr.data-test]="'balance-' + a">{{ money(s.balances[a].closing) }}</div>
                <div class="small text-muted">Inicial {{ money(s.balances[a].opening + s.balances[a].adjustments) }} · Entradas {{ money(s.flows[a].inflow) }} · Salidas {{ money(s.flows[a].outflow) }} · Traspasos {{ money(s.balances[a].transfers) }}</div>
              </div></div>
            </div>
          }
          <div class="col-12 col-md-4">
            <div class="card h-100"><div class="card-body">
              <div class="text-muted small">Total</div>
              <div class="h2 mb-1" data-test="balance-TOTAL">{{ money(s.closing) }}</div>
              @if (s.unmappedCount > 0) { <div class="small text-danger" data-test="unmapped">{{ s.unmappedCount }} movimiento(s) con método de pago desconocido.</div> }
            </div></div>
          </div>
        </div>
      }

      <div class="mb-3 d-flex gap-2 flex-wrap">
        @if (missing().length > 0) { <button class="btn btn-primary" (click)="open('opening')" data-test="open-opening">Registrar saldos iniciales</button> }
        <button class="btn btn-outline-primary" (click)="open('transfer')" data-test="open-transfer">Registrar depósito / retiro</button>
      </div>

      @if (form() === 'opening') {
        <div class="card mb-3" data-test="opening-form"><div class="card-body">
          <div class="fw-bold mb-2">Saldos iniciales al {{ day(start()) }}</div>
          <div class="text-muted small mb-2">Una sola vez por cuenta. Si te equivocas, se corrige con un ajuste visible.</div>
          <div class="row g-2">
            @if (missing().includes('BANK')) { <div class="col-12 col-md-4"><label class="form-label">Banco</label><input class="form-control" inputmode="decimal" [ngModel]="openBank()" (ngModelChange)="openBank.set($event)" data-test="open-bank"></div> }
            @if (missing().includes('CASH')) { <div class="col-12 col-md-4"><label class="form-label">Efectivo (caja chica)</label><input class="form-control" inputmode="decimal" [ngModel]="openCash()" (ngModelChange)="openCash.set($event)" data-test="open-cash"></div> }
          </div>
          <div class="mt-3"><button class="btn btn-primary me-2" [disabled]="isSubmitting()" (click)="submitOpening()" data-test="save-opening">{{ isSubmitting() ? 'Guardando…' : 'Guardar saldos' }}</button>
            <button class="btn btn-outline-secondary" [disabled]="isSubmitting()" (click)="close()">Cancelar</button></div>
        </div></div>
      }

      @if (form() === 'transfer') {
        <div class="card mb-3" data-test="transfer-form"><div class="card-body">
          <div class="fw-bold mb-2">Depósito o retiro</div>
          <div class="row g-2">
            <div class="col-12 col-md-4"><label class="form-label">Tipo</label>
              <select class="form-select" [ngModel]="trType()" (ngModelChange)="trType.set($event)" data-test="tr-type">
                <option value="TRANSFER_CASH_TO_BANK">Depósito (efectivo a banco)</option>
                <option value="TRANSFER_BANK_TO_CASH">Retiro (banco a efectivo)</option>
              </select></div>
            <div class="col-6 col-md-3"><label class="form-label">Fecha</label><input type="date" class="form-control" [min]="start()" [max]="today" [ngModel]="trDate()" (ngModelChange)="trDate.set($event)" data-test="tr-date"></div>
            <div class="col-6 col-md-3"><label class="form-label">Monto</label><input class="form-control" inputmode="decimal" [ngModel]="trAmount()" (ngModelChange)="trAmount.set($event)" data-test="tr-amount"></div>
            <div class="col-12"><label class="form-label">Nota (opcional)</label><input class="form-control" maxlength="300" [ngModel]="trNote()" (ngModelChange)="trNote.set($event)" data-test="tr-note"></div>
          </div>
          <div class="mt-3"><button class="btn btn-primary me-2" [disabled]="isSubmitting()" (click)="submitTransfer()" data-test="save-transfer">{{ isSubmitting() ? 'Guardando…' : 'Guardar movimiento' }}</button>
            <button class="btn btn-outline-secondary" [disabled]="isSubmitting()" (click)="close()">Cancelar</button></div>
        </div></div>
      }

      @if (form() === 'correction' && target(); as t) {
        <div class="card mb-3" data-test="correction-form"><div class="card-body">
          <div class="fw-bold mb-2">Corregir método de pago del cobro #{{ t.id }}</div>
          <div class="text-muted small mb-2">{{ day(t.paid_at) }} · {{ money(+t.amount) }} · hoy figura como {{ methodName(t.method) }}. El cobro no se modifica: queda una corrección auditada con tu usuario.</div>
          <div class="row g-2">
            <div class="col-12 col-md-4"><label class="form-label">Método correcto</label>
              <select class="form-select" [ngModel]="newMethod()" (ngModelChange)="newMethod.set($event)" data-test="new-method">
                <option value="">Elige…</option>
                @for (m of methods; track m) { <option [value]="m">{{ methodName(m) }}</option> }
              </select></div>
            <div class="col-12 col-md-8"><label class="form-label">Motivo (obligatorio, mínimo {{ minReason }} caracteres)</label>
              <input class="form-control" [maxlength]="maxReason" [ngModel]="reason()" (ngModelChange)="reason.set($event)" data-test="reason"></div>
          </div>
          <div class="mt-3"><button class="btn btn-danger me-2" [disabled]="isSubmitting()" (click)="submitCorrection()" data-test="save-correction">{{ isSubmitting() ? 'Guardando…' : 'Corregir método' }}</button>
            <button class="btn btn-outline-secondary" [disabled]="isSubmitting()" (click)="close()">Cancelar</button></div>
        </div></div>
      }

      @if (form() === 'expense_correction' && expenseTarget(); as x) {
        <div class="card mb-3" data-test="expense-correction-form"><div class="card-body">
          <div class="fw-bold mb-2">Corregir método de pago del gasto #{{ x.id }}</div>
          <div class="text-muted small mb-2">{{ x.dateText }} · {{ x.amountText }} · {{ x.description || 'Sin concepto' }} · hoy figura como {{ x.methodText }}. El gasto no se modifica: queda una corrección auditada con tu usuario.</div>
          <div class="row g-2">
            <div class="col-12 col-md-4"><label class="form-label">Método correcto</label>
              <select class="form-select" [ngModel]="expNewMethod()" (ngModelChange)="expNewMethod.set($event)" data-test="exp-new-method">
                <option value="">Elige…</option>
                @for (m of expenseMethods; track m) { <option [value]="m">{{ m }}</option> }
              </select></div>
            <div class="col-12 col-md-8"><label class="form-label">Motivo (obligatorio, mínimo {{ minReason }} caracteres)</label>
              <input class="form-control" [maxlength]="maxReason" [ngModel]="expReason()" (ngModelChange)="expReason.set($event)" data-test="exp-reason"></div>
          </div>
          <div class="mt-3"><button class="btn btn-danger me-2" [disabled]="isSubmitting()" (click)="submitExpenseCorrection()" data-test="save-expense-correction">{{ isSubmitting() ? 'Guardando…' : 'Corregir método' }}</button>
            <button class="btn btn-outline-secondary" [disabled]="isSubmitting()" (click)="close()">Cancelar</button></div>
        </div></div>
      }

      @if (errorMessage()) { <div class="alert alert-danger" data-test="form-error">{{ errorMessage() }}</div> }
      @if (success()) { <div class="alert alert-success" data-test="success">{{ success() }}</div> }

      <div class="card mb-3"><div class="card-header"><h3 class="card-title">Movimientos de banco y efectivo</h3></div>
        <div class="table-responsive"><table class="table table-vcenter card-table" data-test="ledger">
          <thead><tr><th>Fecha</th><th>Tipo</th><th>Cuenta</th><th class="text-end">Monto</th><th>Nota</th></tr></thead>
          <tbody>
            @for (e of entries(); track $index) {
              <tr><td>{{ e.dateText }}</td><td>{{ e.kindText }}</td><td>{{ e.accountText }}</td><td class="text-end">{{ e.amountText }}</td><td>{{ e.note || '—' }}</td></tr>
            } @empty { <tr><td colspan="5" class="text-center text-muted py-3">Sin movimientos registrados desde el inicio.</td></tr> }
          </tbody></table></div></div>

      <div class="card mb-3"><div class="card-header"><h3 class="card-title">Cobros recientes (últimos {{ paymentRows }})</h3></div>
        <div class="table-responsive"><table class="table table-vcenter card-table" data-test="payments">
          <thead><tr><th>Fecha</th><th>Cobro</th><th>Reserva</th><th class="text-end">Monto</th><th>Método</th><th></th></tr></thead>
          <tbody>
            @for (p of payments(); track p.id) {
              <tr><td>{{ p.dateText }}</td><td>#{{ p.id }}</td><td>#{{ p.booking_id }}</td><td class="text-end">{{ p.amountText }}</td>
                <td>{{ p.methodText }} @if (p.corrected) { <span class="badge bg-yellow-lt" data-test="corrected">corregido (era {{ p.originalText }})</span> }</td>
                <td><button class="btn btn-sm btn-outline-secondary" (click)="startCorrection(p)" [attr.data-test]="'correct-' + p.id">Corregir método</button></td></tr>
            } @empty { <tr><td colspan="6" class="text-center text-muted py-3">Sin cobros desde el inicio del seguimiento.</td></tr> }
          </tbody></table></div></div>

      <div class="card"><div class="card-header"><h3 class="card-title">Gastos recientes (últimos {{ paymentRows }})</h3></div>
        <div class="table-responsive"><table class="table table-vcenter card-table" data-test="expenses">
          <thead><tr><th>Fecha</th><th>Gasto</th><th>Concepto</th><th class="text-end">Monto</th><th>Método</th><th></th></tr></thead>
          <tbody>
            @for (x of expenseRows(); track x.id) {
              <tr><td>{{ x.dateText }}</td><td>#{{ x.id }}</td><td>{{ x.description || '—' }}</td><td class="text-end">{{ x.amountText }}</td>
                <td>{{ x.methodText }} @if (x.corrected) { <span class="badge bg-yellow-lt" data-test="expense-corrected">corregido (era {{ x.originalText }})</span> }</td>
                <td><button class="btn btn-sm btn-outline-secondary" (click)="startExpenseCorrection(x)" [attr.data-test]="'correct-expense-' + x.id">Corregir método</button></td></tr>
            } @empty { <tr><td colspan="6" class="text-center text-muted py-3">Sin gastos desde el inicio del seguimiento.</td></tr> }
          </tbody></table></div></div>
    }
  }
</div>`,
})
export class BankReconciliationComponent implements OnInit {
  private svc = inject(ReconciliationService);
  private expenseService = inject(ExpenseService);
  private tenant = inject(TenantService);

  // WORKAROUND (observed 2026-12-12, Angular 21 unit-test builder + Vitest): with `readonly accounts = TRACKED_ACCOUNTS;` and
  // `label = accountLabel;` (values imported from ../../logic/reconciliation) the instance properties were `undefined` while the module
  // really exports both (checked with `import * as R`), and other imports of the same module (MIN_REASON, methodLabel, buildReconciliation)
  // worked. Effect: the @for over `accounts` rendered no cards and `label(a)` threw "ctx.label is not a function". A literal and an arrow
  // function fix it. Root cause not found. If this reappears, suspect how the builder compiles field initializers that read imports.
  readonly accounts: readonly Tracked[] = ['BANK', 'CASH'];
  readonly methods: PaymentMethod[] = ['cash', 'transfer', 'credit_card'];
  // Literal on purpose (see the WORKAROUND note above): the three labels of hotel_expenses.payment_method.
  readonly expenseMethods: string[] = ['Efectivo', 'Transferencia', 'Tarjeta Corp'];
  readonly minReason = MIN_REASON;
  readonly maxReason = MAX_REASON;
  readonly paymentRows = PAYMENT_ROWS;
  readonly today = todayInMexico();

  readonly view = signal<View>('loading');
  readonly loadError = signal('');
  private readonly loaded = signal<Extract<ReconciliationLoad, { status: 'ok' }> | null>(null);

  readonly form = signal<Form | null>(null);
  readonly isSubmitting = signal(false);
  readonly success = signal('');
  readonly errorMessage = signal('');

  readonly openBank = signal('');
  readonly openCash = signal('');
  readonly trType = signal<TransferKind>('TRANSFER_CASH_TO_BANK');
  readonly trDate = signal(this.today);
  readonly trAmount = signal('');
  readonly trNote = signal('');
  readonly target = signal<EffectivePayment | null>(null);
  readonly newMethod = signal('');
  readonly reason = signal('');
  readonly expenseTarget = signal<ExpenseRow | null>(null);
  readonly expNewMethod = signal('');
  readonly expReason = signal('');

  readonly companyId = computed(() => this.tenant.activeTenantId());
  readonly companyName = computed(() => this.tenant.activeTenant()?.company_name || 'Empresa');
  readonly start = computed(() => this.loaded()?.start ?? '');
  readonly rec = computed(() => {
    const l = this.loaded();
    return buildReconciliation(l?.source ?? { bookings: [], expenses: [], capital: [], payments: [], cashMovements: [] }, l?.corrections ?? [], l?.start ?? '9999-12-31', this.today);
  });
  readonly missing = computed<Tracked[]>(() => [...this.accounts].filter(a => !this.rec().openings[a].captured));
  /** Display-ready rows (computed once per change, so the template only prints text). */
  readonly entries = computed(() => (this.rec().summary?.ledgerEntries ?? []).map(e => ({
    ...e, dateText: formatDay(e.date), kindText: this.entryKind(e.kind), accountText: e.account ? accountLabel(e.account) : 'Efectivo ↔ Banco', amountText: this.money(e.amount),
  })));
  readonly payments = computed(() => this.rec().payments.slice(0, PAYMENT_ROWS).map(p => ({
    ...p, dateText: formatDay(String(p.paid_at).slice(0, 10)), amountText: this.money(Number(p.amount)), methodText: methodLabel(p.method), originalText: methodLabel(p.originalMethod),
  })));

  /** Display-ready expense rows; `payment_method` is already the effective method (ReportService applies the corrections). */
  readonly expenseRows = computed<ExpenseRow[]>(() => this.rec().expenses.slice(0, PAYMENT_ROWS).map(e => ({
    id: e.id, description: e.description ? String(e.description) : '', dateText: formatDay(String(e.expense_date).slice(0, 10)), amountText: this.money(Number(e.amount)),
    method: e.payment_method ?? null, methodText: e.payment_method || 'Sin método', corrected: !!e.method_corrected, originalText: e.original_payment_method || 'Sin método',
  })));

  ngOnInit(): void { void this.reload(); }

  async reload(): Promise<void> {
    if (!this.loaded()) this.view.set('loading'); // after a write the data is refreshed in place, so messages and forms do not flicker
    try {
      const res = await this.svc.load();
      if (res.status === 'ok') { this.loaded.set(res); this.view.set('ok'); } else { this.loaded.set(null); this.view.set(res.status); }
    } catch (e) {
      this.loadError.set(friendlyError(e, ''));
      this.view.set('error');
    }
  }

  open(f: Form): void { this.resetMessages(); this.form.set(f); }
  close(): void { this.form.set(null); this.target.set(null); this.expenseTarget.set(null); this.resetMessages(); }
  startCorrection(p: EffectivePayment): void { this.resetMessages(); this.target.set(p); this.newMethod.set(''); this.reason.set(''); this.form.set('correction'); }

  startExpenseCorrection(x: ExpenseRow): void { this.resetMessages(); this.expenseTarget.set(x); this.expNewMethod.set(''); this.expReason.set(''); this.form.set('expense_correction'); }

  submitOpening(): Promise<void> {
    return this.run(async () => { await this.svc.saveOpening({ bank: this.openBank(), cash: this.openCash() }, this.missing(), this.start()); }, 'Saldos iniciales guardados.', () => { this.openBank.set(''); this.openCash.set(''); });
  }
  submitTransfer(): Promise<void> {
    return this.run(async () => { await this.svc.registerTransfer({ type: this.trType(), date: this.trDate(), amount: this.trAmount(), note: this.trNote() }, this.start()); }, 'Movimiento registrado.', () => { this.trAmount.set(''); this.trNote.set(''); });
  }
  submitCorrection(): Promise<void> {
    const t = this.target();
    if (!t) return Promise.resolve();
    return this.run(async () => { await this.svc.correctPaymentMethod({ paymentId: t.id, newMethod: this.newMethod(), reason: this.reason() }, t.method); }, 'Método de pago corregido. Queda en la bitácora.', () => { this.target.set(null); });
  }

  submitExpenseCorrection(): Promise<void> {
    const x = this.expenseTarget();
    if (!x) return Promise.resolve();
    return this.run(async () => { await this.expenseService.correctPaymentMethod({ expenseId: x.id, newMethod: this.expNewMethod(), reason: this.expReason() }, x.method); }, 'Método de pago del gasto corregido. Queda en la bitácora.', () => { this.expenseTarget.set(null); });
  }

  /** One write at a time. A refusal is an error message, never a success; the data is reloaded after a success or a partial failure. */
  private async run(action: () => Promise<void>, ok: string, after: () => void): Promise<void> {
    if (this.isSubmitting()) return;
    this.resetMessages();
    this.isSubmitting.set(true);
    try {
      await action();
      this.success.set(ok);
      this.form.set(null);
      after();
    } catch (e) {
      this.errorMessage.set(friendlyError(e, 'No se pudo completar la operación. Intenta de nuevo.'));
    } finally {
      this.isSubmitting.set(false);
    }
    await this.reload();
  }

  private resetMessages(): void { this.success.set(''); this.errorMessage.set(''); }

  day = formatDay;
  label = (a: Tracked | 'UNMAPPED'): string => accountLabel(a);
  methodName = (m: string): string => methodLabel(m);
  entryKind = (k: string): string => ({ TRANSFER_CASH_TO_BANK: 'Depósito', TRANSFER_BANK_TO_CASH: 'Retiro', ADJUSTMENT: 'Ajuste', OPENING: 'Saldo inicial' } as Record<string, string>)[k] ?? k;
  money = (n: number): string => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);
  protected readonly METHOD_LABELS = METHOD_LABELS;
}
