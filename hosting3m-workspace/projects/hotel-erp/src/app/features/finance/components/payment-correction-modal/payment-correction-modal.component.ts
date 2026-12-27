import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, HostListener, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PaymentCorrectionService } from '../../services/payment-correction.service';
import { ACCOUNTING_START, bookingDay, collectedBefore, plainDay, todayInMexico } from '../../logic/cash-ledger';
import { formatDay, friendlyError } from '../../logic/gateway-error';
import {
  CORRECTION_MAX_REASON, CORRECTION_METHODS, CorrectionSource, correctionEffect, sameSource, searchBookings, suggestedMethod, validateCorrection
} from '../../logic/payment-correction';

/**
 * "Corregir pago" (ADMIN only, H018). The person picks a booking and states how much was really collected; the modal shows what will
 * change before saving. It re-reads the booking and its cash records right before writing, and asks to review when something moved.
 */
@Component({
  selector: 'app-payment-correction-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './payment-correction-modal.component.html',
  styleUrl: './payment-correction-modal.component.css'
})
export class PaymentCorrectionModalComponent {
  private corrections = inject(PaymentCorrectionService);

  readonly open = input(false);
  /** Booking to correct; null opens the search. */
  readonly bookingId = input<number | null>(null);
  readonly bookings = input<any[]>([]);
  readonly roomNumber = input<(roomId: unknown) => string>(() => 'N/A');

  readonly saved = output<void>();
  readonly closed = output<void>();

  readonly methods = CORRECTION_METHODS;
  readonly maxReason = CORRECTION_MAX_REASON;
  readonly minDate = ACCOUNTING_START;
  today = todayInMexico();

  readonly query = signal('');
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly done = signal('');
  readonly booking = signal<any>(null);
  readonly payments = signal<any[]>([]);
  readonly source = signal<CorrectionSource | null>(null);
  readonly collected = signal('');
  readonly method = signal('');
  readonly paidAt = signal('');
  readonly reason = signal('');

  readonly results = computed(() => searchBookings(this.bookings(), this.query(), this.roomNumber()));
  /** The loaded list brings the guest even when the fresh row does not. */
  readonly known = computed(() => this.bookings().find(b => Number(b.id) === Number(this.booking()?.id)));
  readonly shownPaid = computed(() => collectedBefore(this.booking()));
  readonly effect = computed(() => {
    const s = this.source();
    return s ? correctionEffect(s, this.collected()) : null;
  });

  readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  readonly totalInput = viewChild<ElementRef<HTMLInputElement>>('totalInput');
  /** A late answer of a booking that is no longer the chosen one is ignored. */
  private request = 0;

  constructor() {
    effect(() => {
      const isOpen = this.open(), id = this.bookingId();
      untracked(() => {
        this.reset();
        if (!isOpen) return;
        if (id) void this.pick(id);
        else setTimeout(() => this.dialog()?.nativeElement.querySelector<HTMLElement>('input')?.focus());
      });
    });
  }

  private reset(): void {
    this.request++;
    this.today = todayInMexico();
    for (const s of [this.query, this.error, this.done, this.collected, this.method, this.reason]) s.set('');
    this.paidAt.set(this.today);
    this.booking.set(null);
    this.payments.set([]);
    this.source.set(null);
    this.loading.set(false);
    this.saving.set(false);
  }

  async pick(id: unknown): Promise<void> {
    const request = ++this.request;
    this.error.set('');
    this.loading.set(true);
    try {
      const fresh = await this.corrections.loadCorrectionSource(Number(id));
      if (request !== this.request) return;
      this.show(fresh);
      setTimeout(() => this.totalInput()?.nativeElement.focus());
    } catch (e) {
      if (request === this.request) this.error.set(friendlyError(e, 'No se pudo leer la reserva. Intenta de nuevo.'));
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  private show(fresh: { booking: any; payments: any[]; source: CorrectionSource }): void {
    this.booking.set(fresh.booking);
    this.payments.set(fresh.payments);
    this.source.set(fresh.source);
  }

  setCollected(value: string): void {
    this.collected.set(value);
    this.error.set('');
    const e = this.effect(), s = this.source();
    if (e && s && !this.method()) this.method.set(suggestedMethod(s, e.delta));
  }

  async submit(): Promise<void> {
    const shown = this.source();
    if (!shown || this.saving() || this.done()) return;
    const check = validateCorrection(shown, { collected: this.collected(), method: this.method(), paidAt: this.paidAt(), reason: this.reason(), today: todayInMexico() });
    if (!check.ok) { this.error.set(check.error); return; }
    this.error.set('');
    this.saving.set(true);
    const request = ++this.request;
    try {
      const fresh = await this.corrections.loadCorrectionSource(shown.bookingId);
      if (!sameSource(shown, fresh.source)) {
        this.show(fresh);
        this.error.set('Hubo un cambio en esta reserva mientras capturabas. Revisa las cantidades y guarda de nuevo.');
        return;
      }
      await this.corrections.correctPayment(check.value);
      this.done.set(`Corrección guardada en la reserva #${shown.bookingId}. Quedó en la Bitácora con tu usuario y el motivo.`);
      this.saved.emit();
    } catch (e) {
      if (request === this.request) this.error.set(friendlyError(e, 'No se pudo guardar la corrección. Actualiza la pantalla y revisa la reserva antes de intentar de nuevo.'));
    } finally {
      this.saving.set(false);
    }
  }

  day(value: unknown): string {
    const d = plainDay(value);
    return d ? formatDay(d) : '';
  }

  stay(b: any): string {
    const days = [bookingDay(b?.check_in), bookingDay(b?.check_out)].filter(Boolean).map(formatDay);
    return days.join(' al ');
  }

  methodName(method: unknown): string {
    return CORRECTION_METHODS.find(m => m.value === method)?.label ?? 'Otro';
  }

  close(): void {
    if (this.saving()) return;
    this.closed.emit();
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (!this.open()) return;
    if (e.key === 'Escape') { e.preventDefault(); this.close(); return; }
    if (e.key !== 'Tab') return;
    const root = this.dialog()?.nativeElement;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])'));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (e.shiftKey && (active === first || !root.contains(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !root.contains(active))) { e.preventDefault(); first.focus(); }
  }
}
