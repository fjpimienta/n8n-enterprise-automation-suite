/**
 * Pure rules of creating, editing, moving and extending a reservation. No Angular, no HTTP.
 * Night reservations keep storing a plain date; "12:00" is only the check-out convention (validation and display).
 */
import { can } from '../../../next/logic/permissions';
import { bookingDay, todayInMexico } from '../../finance/logic/cash-ledger';
import { instant, isDateOnlyCheckIn } from '../../finance/logic/hotel-kpis';
import { CHECK_OUT_HOUR } from './overlap';

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const CHECKOUT_AFTER_CHECKIN_TEXT = 'La salida debe ser posterior a la entrada.';
export const INVALID_DATES_TEXT = 'Indique fechas de entrada y salida válidas.';
export const PAST_EDIT_DENIED_TEXT = 'Solo un administrador puede modificar una reserva cuya salida ya pasó.';
export const EDIT_DENIED_TEXT = 'Tu rol no puede modificar reservas.';

/** The day after `day` (`YYYY-MM-DD`), calendar arithmetic only; '' when `day` is not a date. */
export function nextDayOf(day: string): string {
  const m = DAY_RE.exec(day);
  if (!m) return '';
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1)).toISOString().slice(0, 10);
}

/** The day before `day` (`YYYY-MM-DD`), calendar arithmetic only; '' when `day` is not a date. */
export function previousDayOf(day: string): string {
  const m = DAY_RE.exec(day);
  if (!m) return '';
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - 1)).toISOString().slice(0, 10);
}

/** Default check-out for a night reservation: the next day (shown and validated as 12:00). */
export function defaultCheckOutDay(checkInDay: string): string {
  return nextDayOf(checkInDay);
}

/** "Salida a las 12:00" hint text. */
export const CHECKOUT_HINT = `Salida a las ${CHECK_OUT_HOUR}`;

export type DatesResult = { ok: true; checkInDay: string; checkOutDay: string } | { ok: false; error: string };

/**
 * Check-out must be after check-in. Two plain dates (or a date and a time) compare by calendar day; two real
 * timestamps (an hourly stay) compare as instants, so a same-day stay with a later hour is valid.
 */
export function validateReservationDates(checkIn: unknown, checkOut: unknown): DatesResult {
  const inDay = bookingDay(checkIn);
  const outDay = bookingDay(checkOut);
  if (!inDay || !outDay) return { ok: false, error: INVALID_DATES_TEXT };
  const bothReal = !isDateOnlyCheckIn(checkIn) && !/^\d{4}-\d{2}-\d{2}$/.test(String(checkOut ?? '').trim());
  if (bothReal) {
    const a = instant(checkIn), b = instant(checkOut);
    if (Number.isNaN(a) || Number.isNaN(b)) return { ok: false, error: INVALID_DATES_TEXT };
    if (!(b > a)) return { ok: false, error: CHECKOUT_AFTER_CHECKIN_TEXT };
  } else if (!(outDay > inDay)) {
    return { ok: false, error: CHECKOUT_AFTER_CHECKIN_TEXT };
  }
  return { ok: true, checkInDay: inDay, checkOutDay: outDay };
}

export type ModifyDecision = { ok: true } | { ok: false; error: string };

/**
 * May this role edit, move or extend a reservation? ADMIN and EDITOR may; only ADMIN may touch one whose check-out is
 * before today (Mexico City). Unknown roles are denied. UI-level gate, like the other `can()` rules.
 * The new check-out is checked too, so nobody can move a reservation into the past.
 */
export function canModifyReservation(role: unknown, checkOut: unknown, today: string = todayInMexico(), newCheckOut?: unknown): ModifyDecision {
  if (!can(role, 'editReservation')) return { ok: false, error: EDIT_DENIED_TEXT };
  if (can(role, 'editPastReservation')) return { ok: true };
  const days = [bookingDay(checkOut)];
  if (newCheckOut !== undefined) days.push(bookingDay(newCheckOut));
  // An unreadable date cannot be shown to be in the future: fail closed.
  if (days.some(d => !d || d < today)) return { ok: false, error: PAST_EDIT_DENIED_TEXT };
  return { ok: true };
}
