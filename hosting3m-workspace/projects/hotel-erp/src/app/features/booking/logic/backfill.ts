/**
 * Pure rules of the "Captura atrasada" screen (ADMIN): stays that already ended, recorded after the fact.
 * No Angular, no HTTP, no `toISOString()`. Dates are CDMX wall-clock strings `YYYY-MM-DDTHH:mm`.
 */
import { isKnownMethod, hasTenant, parseAmount } from './payment-form';
import { formatLocal, localToMs, toStoredTimestamp } from './stay-capture';
import { isDateOnlyCheckIn } from '../../finance/logic/hotel-kpis';
import { CollectionMethod } from '../../finance/services/payment-ledger.service';
import { addDays, bookingDay, collectedBefore } from '../../finance/logic/cash-ledger';
import { atHour } from './backdate';
import { onlyTenant } from './tenant-rows';

export const BACKFILL_DEFAULT_ARRIVAL_HOUR = '15:00';
export const BACKFILL_DEFAULT_DEPARTURE_HOUR = '12:00';

/** What to do with a guest who has not left: this screen only records stays that ended. */
export const STILL_IN_HOUSE_TEXT = 'Si el huésped sigue hospedado, haga el check-in desde la habitación con su fecha real de llegada.';

export interface CompletedStayInput {
  roomId: unknown;
  guestName: unknown;
  /** Registered guest picked for the stay; empty = a new guest is registered. */
  guestId?: unknown;
  /** `YYYY-MM-DDTHH:mm` */
  arrival: unknown;
  /** `YYYY-MM-DDTHH:mm` */
  departure: unknown;
  total: unknown;
  paid: unknown;
  method: unknown;
  /** CDMX now (`nowInMexico()`), injected to keep this pure. */
  now: string;
  tenantId: unknown;
  canBackdate: boolean;
}

export interface CompletedStayValue {
  roomId: number;
  guestName: string;
  /** `null` = register a new guest with `guestName`. */
  guestId: number | null;
  checkIn: string;
  checkOut: string;
  total: number;
  paid: number;
  method: CollectionMethod | null;
  /** Day the collection is dated: the arrival day. */
  paidAt: string;
}

export type CompletedStayResult = { ok: true; value: CompletedStayValue } | { ok: false; error: string };

export function validateCompletedStay(i: CompletedStayInput): CompletedStayResult {
  if (!hasTenant(i.tenantId)) return { ok: false, error: 'No hay una empresa activa. Cierre sesión e ingrese de nuevo.' };
  if (!i.canBackdate) return { ok: false, error: 'Solo un administrador puede registrar estancias pasadas.' };
  const roomId = Number(i.roomId);
  if (!Number.isInteger(roomId) || roomId <= 0) return { ok: false, error: 'Elija la habitación.' };
  const guestName = String(i.guestName ?? '').trim();
  if (!guestName) return { ok: false, error: 'Escriba el nombre del huésped (use «Descanso» para renta por hora).' };
  const linked = i.guestId !== null && i.guestId !== undefined && i.guestId !== '';
  const guestId = linked ? Number(i.guestId) : null;
  if (guestId !== null && !(Number.isInteger(guestId) && guestId > 0)) return { ok: false, error: 'El huésped elegido no es válido. Elíjalo de nuevo.' };
  const arrivalMs = localToMs(i.arrival);
  const departureMs = localToMs(i.departure);
  const nowMs = localToMs(i.now);
  if (Number.isNaN(arrivalMs)) return { ok: false, error: 'La fecha y hora de llegada no son válidas.' };
  if (String(i.departure ?? '').trim() === '') return { ok: false, error: `Indique cuándo salió. ${STILL_IN_HOUSE_TEXT}` };
  if (Number.isNaN(departureMs)) return { ok: false, error: 'La fecha y hora de salida no son válidas.' };
  if (departureMs <= arrivalMs) return { ok: false, error: 'La salida debe ser posterior a la llegada.' };
  if (!Number.isNaN(nowMs) && departureMs > nowMs) return { ok: false, error: `La salida no puede estar en el futuro. ${STILL_IN_HOUSE_TEXT}` };
  const total = parseAmount(i.total);
  if (!Number.isFinite(total) || total < 0) return { ok: false, error: 'Indique el total de la estancia (puede ser 0).' };
  const paid = String(i.paid ?? '').trim() === '' ? 0 : parseAmount(i.paid);
  if (!Number.isFinite(paid) || paid < 0) return { ok: false, error: 'El monto cobrado no es válido.' };
  if (paid > total) return { ok: false, error: 'Lo cobrado no puede ser mayor al total.' };
  if (paid > 0 && !isKnownMethod(i.method)) return { ok: false, error: 'Seleccione el método de pago.' };
  const checkIn = toStoredTimestamp(String(i.arrival));
  return {
    ok: true,
    value: {
      roomId, guestName, guestId, checkIn, checkOut: toStoredTimestamp(String(i.departure)), total, paid,
      method: paid > 0 && isKnownMethod(i.method) ? i.method : null,
      paidAt: bookingDay(checkIn)
    }
  };
}

/**
 * Suggested departure of a stay that arrived at `arrival`: 12:00 of the captured day, or of the day after the arrival when that
 * would be before arriving. '' when that moment has not come yet: the person must say when the guest left, never a guess.
 */
export function defaultDeparture(arrival: string, day: string, now: string): string {
  const noon = atHour(day, BACKFILL_DEFAULT_DEPARTURE_HOUR);
  const suggested = localToMs(noon) > localToMs(arrival) ? noon : atHour(addDays(arrival.slice(0, 10), 1), BACKFILL_DEFAULT_DEPARTURE_HOUR);
  return localToMs(suggested) <= localToMs(now) ? suggested : '';
}

/** Default times of a row for `day`: arrival 15:00 and departure 12:00 the next day (a night), if that already happened. */
export function defaultTimes(day: string, now: string): { arrival: string; departure: string } {
  const arrival = atHour(day, BACKFILL_DEFAULT_ARRIVAL_HOUR);
  return { arrival, departure: defaultDeparture(arrival, day, now) };
}

/** Local arrival of a booking: its real time, or 15:00 of its day when only the date was stored. '' without a valid date. */
export function arrivalOf(checkIn: unknown): string {
  const day = bookingDay(checkIn);
  if (!day) return '';
  return isDateOnlyCheckIn(checkIn) ? atHour(day, BACKFILL_DEFAULT_ARRIVAL_HOUR) : formatLocal(new Date(String(checkIn)));
}

export type PaymentStatus = 'paid' | 'partial' | 'pending';

export function paymentStatusOf(total: number, paid: number): PaymentStatus {
  if (total > 0 && paid >= total) return 'paid';
  return paid > 0 ? 'partial' : 'pending';
}

/**
 * Bookings the screen offers to complete: still in house (`checked_in`) or reserved with an arrival day that already
 * passed (`confirmed` / `pending`). Cancelled and checked-out rows, and rows of another company, are never offered.
 */
export function pendingBookings(rows: readonly any[], today: string, tenantId: unknown): { inHouse: any[]; missedArrivals: any[] } {
  const own = onlyTenant(rows, tenantId).filter(r => Number(r?.id) > 0);
  const status = (r: any) => String(r.status ?? '').toLowerCase().trim();
  return {
    inHouse: own.filter(r => status(r) === 'checked_in'),
    missedArrivals: own.filter(r => ['confirmed', 'pending'].includes(status(r)) && bookingDay(r.check_in) !== '' && bookingDay(r.check_in) < today)
  };
}

/** Status of a reservation whose guest never arrived and whose payment the hotel keeps. Unlike `cancelled`, its payments still count. */
export const NO_SHOW_STATUS = 'no_show';

/** Why a reservation cannot be closed as "No llegó"; '' when it can. */
export function noShowRefusal(booking: any, today: string): string {
  const status = String(booking?.status ?? '').toLowerCase().trim();
  if (!['confirmed', 'pending'].includes(status)) return 'La reserva ya cambió de estado. Actualice la pantalla.';
  const day = bookingDay(booking.check_in);
  if (!day || day >= today) return 'La fecha de llegada de esta reserva todavía no pasa.';
  return '';
}

export type NoShowClose = { ok: true; fields: Record<string, unknown> } | { ok: false; error: string };

/**
 * What to store when the guest never arrived (owner decision, 2026-12-27: the hotel keeps the payment as a penalty).
 *  - Nothing paid: `cancelled`. No cash is involved.
 *  - Paid: `no_show`, because the ledger and the shift cut read the payments of a cancelled booking as returned. The total becomes what
 *    was kept, so no screen asks for the rest; the original total stays in the note.
 * `payments` are the ledger rows of the booking and `shown` the amount the person saw: any difference is refused.
 */
export function noShowClose(booking: any, payments: readonly any[], shown: number, today: string): NoShowClose {
  const error = noShowRefusal(booking, today);
  if (error) return { ok: false, error };
  const cents = (v: unknown): number => Math.round((Number(v) || 0) * 100);
  const kept = cents(collectedBefore(booking));
  if (kept !== cents(shown)) return { ok: false, error: 'El pago de la reserva cambió. Actualice la pantalla y revísela.' };
  if (payments.reduce((sum, p) => sum + cents(p?.amount), 0) !== kept) {
    return { ok: false, error: 'Lo pagado en la reserva no coincide con los cobros de la caja. Corrija el pago en Caja y gastos antes de cerrarla.' };
  }
  const prev = typeof booking.notes === 'string' ? booking.notes.trimEnd() : '';
  const line = kept > 0
    ? `[No llegó: cerrada el ${today}. Total reservado $${(cents(booking.total_amount) / 100).toFixed(2)}; el hotel conserva $${(kept / 100).toFixed(2)} como penalización]`
    : `[No llegó: cerrada el ${today}]`;
  const notes = prev ? `${prev}\n${line}` : line;
  if (kept <= 0) return { ok: true, fields: { status: 'cancelled', notes } };
  return { ok: true, fields: { status: NO_SHOW_STATUS, total_amount: kept / 100, amount_paid: kept / 100, payment_status: 'paid', notes } };
}
