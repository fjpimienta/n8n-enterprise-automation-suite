import { CommonModule } from '@angular/common';
import { Component, EventEmitter, computed, inject, input, Output, signal } from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { Room } from '@core/models/hotel.types';
import { BookingService, CheckoutResult } from '@features/booking/services/booking.service';
import { TenantService } from 'core-auth';
import { PAYMENT_METHOD_OPTIONS, DEFAULT_PAYMENT_METHOD } from '../../logic/payment-form';
import { CheckoutMode, decideCheckout, stayAccount } from '../../logic/stay-account';
import { CollectionMethod } from '@features/finance/services/payment-ledger.service';
import { formatMoney } from '../../../../next/logic/balance-due';
import { checkBackdate, departureLooksForgotten } from '../../logic/backdate';
import { nowInMexico } from '../../logic/stay-capture';
import { todayInMexico } from '../../../finance/logic/cash-ledger';

/**
 * One-step check-out: final account (total, paid, balance), item return checklist and, when money is owed, the
 * decision to collect it now or (ADMIN only) leave with the debt. Writes go through `BookingService.processCheckout`,
 * which re-reads the booking and is safe to retry.
 */
@Component({
  selector: 'app-checkout-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule],
  templateUrl: './checkout-form.component.html',
  styleUrl: './checkout-form.component.css',
})
export class CheckoutFormComponent {
  private bookingService = inject(BookingService);
  private tenantService = inject(TenantService);

  room = input.required<Room | null>();
  reservation = input.required<any>();
  /** ADMIN only (see `can(role, 'leaveWithDebt')`). */
  canLeaveWithDebt = input(false);
  /** ADMIN only (see `can(role, 'backdateCapture')`): lets the departure be recorded with a past date and time. */
  canBackdate = input(false);
  /** Real departure typed by an ADMIN (`YYYY-MM-DDTHH:mm`); empty means "now". */
  readonly departureAt = signal('');
  /** "now" (default) or "past": the explicit choice avoids a half-filled date-time input silently meaning "now". */
  readonly departureMode = signal<'now' | 'past'>('now');
  /** Set after the admin saw the "this will be dated now" warning and pressed the button again. */
  private nowAcknowledged = false;
  readonly nowLocal = nowInMexico();
  /** Departure that was written (past dates only), shown on the success screen so the admin can confirm it. */
  readonly savedDeparture = signal('');

  @Output() saved = new EventEmitter<void>();
  @Output() canceled = new EventEmitter<void>();

  readonly methods = PAYMENT_METHOD_OPTIONS;
  readonly account = computed(() => stayAccount(this.reservation()));
  readonly money = formatMoney;

  readonly mode = signal<CheckoutMode | null>(null);
  readonly method = signal<CollectionMethod>(DEFAULT_PAYMENT_METHOD);
  readonly submitting = signal(false);
  readonly error = signal('');
  /** Set once the check-out is written: the form then shows the result instead of the checklist. */
  readonly result = signal<CheckoutResult | null>(null);

  checkoutForm = new FormGroup({
    tvRemote: new FormControl(false, Validators.requiredTrue),
    acRemote: new FormControl(false, Validators.requiredTrue),
    keys: new FormControl(false, Validators.requiredTrue),
    notes: new FormControl('')
  });

  /** Without a balance nothing has to be decided; with one, a mode must be chosen. */
  readonly decision = computed(() => decideCheckout({
    balance: this.account().balance, mode: this.mode(), method: this.method(),
    canLeaveWithDebt: this.canLeaveWithDebt(), tenantId: this.tenantService.activeTenantId()
  }));

  setDepartureMode(mode: 'now' | 'past') {
    if (this.submitting()) return;
    this.departureMode.set(mode);
    // A full value from the start: a date-time input that is only partly typed would read as empty.
    this.departureAt.set(mode === 'past' ? this.nowLocal : '');
    this.nowAcknowledged = false;
    this.error.set('');
  }

  setMode(mode: CheckoutMode) { if (!this.submitting()) { this.mode.set(mode); this.error.set(''); } }
  setMethod(value: string) { this.method.set(value as CollectionMethod); }

  onCancel() {
    if (this.submitting()) return;
    this.canceled.emit();
  }

  /** "Cerrar" on the success screen. */
  onDone() { this.saved.emit(); }

  async confirmFullCheckout() {
    if (this.submitting() || this.result()) return; // double click / retry while writing
    if (this.checkoutForm.invalid) {
      this.checkoutForm.markAllAsTouched();
      this.error.set('Debe validar la entrega de TV, Aire Acondicionado y Llaves.');
      return;
    }
    const decision = this.decision();
    if (!decision.ok) { this.error.set(decision.error); return; }

    const room = this.room();
    const booking = this.reservation();
    if (!room || !booking) return;

    const departure = this.canBackdate() && this.departureMode() === 'past' ? this.departureAt().trim() : '';
    if (this.canBackdate() && this.departureMode() === 'past' && !departure) {
      this.error.set('Escriba la fecha y hora completas de la salida (día, mes, año, hora y minutos), o elija «Salida ahora».');
      return;
    }
    if (this.canBackdate() && !departure && !this.nowAcknowledged && departureLooksForgotten(booking.check_in, todayInMexico())) {
      this.nowAcknowledged = true;
      this.error.set('Esta estancia empezó antes de hoy y la salida se guardará con la fecha y hora de AHORA. Si salió otro día, elija «Salida en otra fecha». Si es correcto, pulse de nuevo «Finalizar Salida».');
      return;
    }
    if (departure) {
      const when = checkBackdate({ value: departure, today: todayInMexico(), canBackdate: this.canBackdate(), tenantId: this.tenantService.activeTenantId() });
      if (!when.ok) { this.error.set(when.error); return; }
      if (departure > this.nowLocal) { this.error.set('La salida no puede estar en el futuro.'); return; }
    }

    const values = this.checkoutForm.value;
    const report = `TV: ${values.tvRemote ? '✅' : '❌'}, AC: ${values.acRemote ? '✅' : '❌'}. Obs: ${values.notes}`;
    const checks = { tvRemote: values.tvRemote, acRemote: values.acRemote, keys: values.keys, notes: values.notes };

    this.submitting.set(true);
    this.error.set('');
    try {
      const out = await this.bookingService.processCheckout(room, booking.id, report, checks, {
        collect: decision.collect ? { method: decision.collect.method } : undefined,
        leaveWithDebt: decision.debt > 0,
        allowDebt: this.canLeaveWithDebt(),
        checkOutAt: departure || undefined
      });
      this.savedDeparture.set(departure);
      this.result.set(out);
    } catch (error) {
      console.error(error);
      this.error.set((error instanceof Error && error.message ? error.message : 'Fallo al procesar el Check-out.') + ' Puede reintentar: no se repite lo que ya se guardó.');
    } finally {
      this.submitting.set(false);
    }
  }
}
