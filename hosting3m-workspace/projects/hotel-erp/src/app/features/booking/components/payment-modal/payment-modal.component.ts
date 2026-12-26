import { ChangeDetectionStrategy, Component, ElementRef, HostListener, computed, effect, input, output, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CollectionMethod } from '../../../finance/services/payment-ledger.service';
import { DEFAULT_PAYMENT_METHOD, PAYMENT_METHOD_OPTIONS, validatePayment } from '../../logic/payment-form';
import { checkBackdate } from '../../logic/backdate';
import { todayInMexico } from '../../../finance/logic/cash-ledger';

export interface PaymentSubmit { amount: number; method: CollectionMethod; /** `YYYY-MM-DD`; set only when an ADMIN backdates the collection. */ paidAt?: string; }

/**
 * Presentational "Registrar abono" modal. It validates with `validatePayment` and emits `submitted`;
 * the parent performs the write and drives `submitting`, `errorMessage` and `successMessage`
 * (so a failed write keeps the modal open with the typed values).
 */
@Component({
  selector: 'app-payment-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './payment-modal.component.html',
  styleUrl: './payment-modal.component.css'
})
export class PaymentModalComponent {
  readonly open = input(false);
  readonly title = input('Registrar abono');
  /** Who/what is being paid, e.g. the guest name or "3 habitaciones". */
  readonly subject = input('');
  readonly total = input(0);
  readonly paid = input(0);
  /** Pending balance in pesos; the amount is prefilled with it and capped by it. */
  readonly balance = input(0);
  /** Prefilled amount when it is not the whole balance (what is left of a payment that stopped half way). */
  readonly suggested = input<number | null>(null);
  /** Active company; the modal refuses to submit without it. */
  readonly tenantId = input<unknown>(null);
  /** ADMIN only: shows the "Fecha del cobro" field so a past collection keeps its real day. */
  readonly canBackdate = input(false);
  readonly paidOn = signal('');
  readonly today = todayInMexico();
  readonly submitting = input(false);
  readonly errorMessage = input('');
  readonly successMessage = input('');

  readonly submitted = output<PaymentSubmit>();
  readonly closed = output<void>();

  readonly methods = PAYMENT_METHOD_OPTIONS;
  readonly amount = signal<string>('');
  readonly method = signal<string>(DEFAULT_PAYMENT_METHOD);
  readonly localError = signal('');
  readonly shownError = computed(() => this.localError() || this.errorMessage());
  readonly amountInput = viewChild<ElementRef<HTMLInputElement>>('amountInput');
  readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');

  constructor() {
    // Prefill the amount when the modal opens and whenever the balance is read again; the chosen method stays.
    effect(() => {
      if (!this.open()) return;
      const amount = this.suggested() ?? this.balance();
      this.amount.set(String(amount > 0 ? amount : ''));
    });
    // Reset the rest of the form only when the modal opens (method = cash).
    effect(() => {
      if (!this.open()) return;
      this.method.set(DEFAULT_PAYMENT_METHOD);
      this.paidOn.set('');
      this.localError.set('');
      setTimeout(() => { const el = this.amountInput()?.nativeElement; el?.focus(); el?.select(); });
    });
  }

  submit(): void {
    if (this.submitting() || this.successMessage()) return;
    const result = validatePayment({ amount: this.amount(), balance: this.balance(), method: this.method(), tenantId: this.tenantId() });
    if (!result.ok) { this.localError.set(result.error); return; }
    const chosen = this.canBackdate() ? this.paidOn().trim() : '';
    if (chosen) {
      const when = checkBackdate({ value: chosen, today: todayInMexico(), canBackdate: this.canBackdate(), tenantId: this.tenantId() });
      if (!when.ok) { this.localError.set(when.error); return; }
    }
    this.localError.set('');
    this.submitted.emit(chosen ? { ...result.value, paidAt: chosen } : result.value);
  }

  close(): void {
    if (this.submitting()) return;
    this.closed.emit();
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (!this.open()) return;
    if (e.key === 'Escape') { e.preventDefault(); this.close(); return; }
    if (e.key !== 'Tab') return;
    // Keep Tab inside the dialog.
    const root = this.dialog()?.nativeElement;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !root.contains(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !root.contains(active))) { e.preventDefault(); first.focus(); }
  }
}
