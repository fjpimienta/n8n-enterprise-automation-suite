import { ChangeDetectionStrategy, Component, ElementRef, HostListener, computed, effect, input, output, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  EXTRA_CHARGE_CONCEPTS, ExtraChargeValue, MAX_REASON_LENGTH, extraChargeWarnings, newBalanceAfter, validateExtraCharge
} from '../../logic/extra-charge';

/**
 * Presentational "Agregar cargo extra" modal. It validates with `validateExtraCharge` and emits `submitted`;
 * the parent writes and drives `submitting`, `errorMessage` and `successMessage`. After success it offers
 * "Cobrar ahora" (opens the payment modal for the new balance) or "Después".
 */
@Component({
  selector: 'app-extra-charge-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './extra-charge-modal.component.html',
  styleUrl: './extra-charge-modal.component.css'
})
export class ExtraChargeModalComponent {
  readonly open = input(false);
  readonly subject = input('');
  readonly total = input(0);
  readonly paid = input(0);
  readonly bookingStatus = input<unknown>('');
  readonly tenantId = input<unknown>(null);
  readonly role = input<unknown>('');
  readonly submitting = input(false);
  readonly errorMessage = input('');
  readonly successMessage = input('');

  readonly submitted = output<ExtraChargeValue>();
  readonly collectNow = output<void>();
  readonly closed = output<void>();

  readonly concepts = EXTRA_CHARGE_CONCEPTS;
  readonly maxReason = MAX_REASON_LENGTH;
  readonly amount = signal('');
  readonly concept = signal<string>('extra_hours');
  readonly reason = signal('');
  readonly localError = signal('');
  readonly shownError = computed(() => this.localError() || this.errorMessage());
  readonly warnings = computed(() => extraChargeWarnings(this.total(), this.amount()));
  readonly newBalance = computed(() => {
    const n = Number(String(this.amount()).replace(/[$,\s]/g, ''));
    return newBalanceAfter(this.total(), this.paid(), Number.isFinite(n) && n > 0 ? n : 0);
  });
  readonly amountInput = viewChild<ElementRef<HTMLInputElement>>('amountInput');
  readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');

  constructor() {
    // Fresh form each time the modal opens.
    effect(() => {
      if (!this.open()) return;
      this.amount.set('');
      this.concept.set('extra_hours');
      this.reason.set('');
      this.localError.set('');
      setTimeout(() => this.amountInput()?.nativeElement.focus());
    });
  }

  submit(): void {
    if (this.submitting() || this.successMessage()) return;
    const r = validateExtraCharge({
      amount: this.amount(), concept: this.concept(), reason: this.reason(), currentTotal: this.total(),
      bookingStatus: this.bookingStatus(), tenantId: this.tenantId(), role: this.role()
    });
    if (!r.ok) { this.localError.set(r.error); return; }
    this.localError.set('');
    this.submitted.emit(r.value);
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
    const root = this.dialog()?.nativeElement;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>('input:not([disabled]), textarea:not([disabled]), button:not([disabled])'));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (e.shiftKey && (active === first || !root.contains(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !root.contains(active))) { e.preventDefault(); first.focus(); }
  }
}
