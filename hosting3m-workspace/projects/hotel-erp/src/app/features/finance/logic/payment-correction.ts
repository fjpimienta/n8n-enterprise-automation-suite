import { METHOD_LABELS, MAX_REASON, MIN_REASON, PaymentMethod, effectiveMethodMap, isPaymentMethod } from '../../bank-reconciliation/logic/reconciliation';
import { parseAmount } from '../../booking/logic/payment-form';
import { ACCOUNTING_START, isCancelled } from './cash-ledger';

/**
 * Correction of what a booking has paid (H018, ADMIN only). The person states how much was REALLY collected in total; the database
 * computes the row that makes the cash records match and brings the booking in line in the same transaction. These functions repeat
 * the rules of the database, because the gateway answers its refusals with a generic message.
 */
export const CORRECTION_MIN_REASON = MIN_REASON;
export const CORRECTION_MAX_REASON = MAX_REASON;
export const CORRECTION_METHODS: readonly { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: METHOD_LABELS.cash }, { value: 'credit_card', label: METHOD_LABELS.credit_card }, { value: 'transfer', label: METHOD_LABELS.transfer }
];

const cents = (v: unknown): number => Math.round((Number(v) || 0) * 100);
const text = (v: unknown): string => String(v ?? '').trim();

/** What the screen knows about the booking being corrected, in cents. */
export interface CorrectionSource {
  bookingId: number;
  cancelled: boolean;
  total: number;
  /** `amount_paid` and `payment_status` as stored in the booking. */
  paid: number;
  paymentStatus: string;
  /** Sum of the cash records of the booking, and the same by effective method. */
  recorded: number;
  byMethod: Record<PaymentMethod, number>;
}

export function correctionSource(booking: any, payments: readonly any[], methodCorrections: readonly any[] = []): CorrectionSource {
  const methods = effectiveMethodMap([...methodCorrections]);
  const byMethod: Record<PaymentMethod, number> = { cash: 0, transfer: 0, credit_card: 0 };
  let recorded = 0;
  for (const p of payments) {
    if (!(Number(p?.id) > 0) || String(p.booking_id) !== String(booking.id)) continue;
    const amount = cents(p.amount);
    const method = methods.get(String(p.id)) ?? p.method;
    recorded += amount;
    if (isPaymentMethod(method)) byMethod[method] += amount;
  }
  return {
    bookingId: Number(booking.id), cancelled: isCancelled(booking), total: cents(booking.total_amount), paid: cents(booking.amount_paid),
    paymentStatus: text(booking.payment_status).toLowerCase(), recorded, byMethod
  };
}

/** True when nothing moved between two reads of the same booking. */
export function sameSource(a: CorrectionSource, b: CorrectionSource): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export const paymentStatusAfter = (collected: number, total: number): 'paid' | 'partial' | 'pending' =>
  collected <= 0 ? 'pending' : collected >= total ? 'paid' : 'partial';

export interface CorrectionEffect {
  /** Pesos added to (or, negative, taken out of) the cash records. */
  delta: number;
  collected: number;
  balance: number;
  status: 'paid' | 'partial' | 'pending';
  /** False when the booking and its cash records already say this. */
  changes: boolean;
}

/** Effect of stating `collected` pesos; null while the amount is unreadable or outside 0..total. */
export function correctionEffect(source: CorrectionSource, collected: unknown): CorrectionEffect | null {
  const amount = parseAmount(collected);
  if (!Number.isFinite(amount)) return null;
  const c = cents(amount);
  if (c > source.total) return null;
  const status = paymentStatusAfter(c, source.total);
  return {
    delta: (c - source.recorded) / 100, collected: c / 100, balance: (source.total - c) / 100, status,
    changes: c !== source.recorded || c !== source.paid || status !== source.paymentStatus
  };
}

/** The method that must be used to take money out when only one has any; '' when the person has to choose. */
export function suggestedMethod(source: CorrectionSource, delta: number): PaymentMethod | '' {
  if (delta >= 0) return '';
  const withMoney = CORRECTION_METHODS.map(m => m.value).filter(m => source.byMethod[m] > 0);
  return withMoney.length === 1 ? withMoney[0] : '';
}

export interface CorrectionInput { collected: unknown; method: unknown; paidAt: unknown; reason: unknown; today: string; }
export interface CorrectionValue { bookingId: number; correctedTotal: number; method: PaymentMethod; paidAt: string; reason: string; }
export type CorrectionResult = { ok: true; value: CorrectionValue; effect: CorrectionEffect } | { ok: false; error: string };

const refuse = (error: string): CorrectionResult => ({ ok: false, error });
const pesos = (n: number): string => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function validateCorrection(source: CorrectionSource, input: CorrectionInput): CorrectionResult {
  if (source.cancelled) return refuse('La reserva está cancelada: no se corrige su pago.');
  const collected = parseAmount(input.collected);
  if (!Number.isFinite(collected)) return refuse('Escribe cuánto se cobró en total (0 si no se cobró nada).');
  if (cents(collected) > source.total) return refuse(`No puede ser mayor al total de la reserva (${pesos(source.total / 100)}).`);
  const effect = correctionEffect(source, collected)!;
  if (!effect.changes) return refuse('La reserva y sus cobros en caja ya dicen esa cantidad: no hay nada que corregir.');

  let method: PaymentMethod = 'transfer'; // ignored by the database when no money moves
  let paidAt = input.today;
  if (effect.delta !== 0) {
    if (!isPaymentMethod(input.method)) return refuse(effect.delta > 0 ? 'Elige cómo se cobró el dinero.' : 'Elige de qué forma de pago se quita el dinero.');
    method = input.method;
    if (effect.delta < 0 && source.byMethod[method] + cents(effect.delta) < 0) {
      return refuse(`En ${METHOD_LABELS[method].toLowerCase()} solo hay ${pesos(source.byMethod[method] / 100)} registrados. Corrige primero una forma de pago y después la otra.`);
    }
    paidAt = text(input.paidAt);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) return refuse('Elige la fecha del cobro.');
    if (paidAt > input.today) return refuse('La fecha no puede ser futura.');
    if (paidAt < ACCOUNTING_START) return refuse('La fecha es anterior al inicio de la caja.');
  }
  const reason = text(input.reason);
  if (reason.length < CORRECTION_MIN_REASON) return refuse(`Escribe el motivo (mínimo ${CORRECTION_MIN_REASON} caracteres).`);
  if (reason.length > CORRECTION_MAX_REASON) return refuse(`El motivo no puede pasar de ${CORRECTION_MAX_REASON} caracteres.`);
  return { ok: true, value: { bookingId: source.bookingId, correctedTotal: effect.collected, method, paidAt, reason }, effect };
}

/** The payments come with the `corrected_total` column only when the database has H018. No payments at all: not known, so not offered. */
export function correctionsServed(payments: readonly any[] | null | undefined): boolean {
  return (payments ?? []).some(p => p && Object.prototype.hasOwnProperty.call(p, 'corrected_total'));
}

const plain = (v: unknown): string => text(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Bookings that match a folio, a guest name or a room number, newest first. Cancelled ones are left out. */
export function searchBookings(bookings: readonly any[], query: string, roomNumber: (roomId: unknown) => string, limit = 8): any[] {
  const q = plain(query).replace(/^#/, '');
  if (!q) return [];
  const isNumber = /^\d+$/.test(q);
  const rank = (b: any): number => {
    if (isNumber) return String(b.id) === q ? 0 : plain(roomNumber(b.room_id)) === q ? 1 : -1;
    return plain(b.hotel_guests_data?.full_name).includes(q) ? 0 : -1;
  };
  return bookings.filter(b => Number(b?.id) > 0 && !isCancelled(b)).map(b => ({ b, r: rank(b) })).filter(x => x.r >= 0)
    .sort((x, y) => x.r - y.r || Number(y.b.id) - Number(x.b.id)).slice(0, limit).map(x => x.b);
}
