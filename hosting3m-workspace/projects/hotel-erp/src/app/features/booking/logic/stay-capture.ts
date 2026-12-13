/**
 * Pure rules of the check-in capture: hourly rentals ("Por hora" / "Descanso") and late captures.
 * No Angular, no HTTP, no `toISOString()`.
 *
 * Dates are handled as CDMX wall-clock strings `YYYY-MM-DDTHH:mm` (the value of an
 * `<input type="datetime-local">`). Mexico City has had no DST since 2022-10-30, so the offset is a constant;
 * when a value is stored it is sent as `YYYY-MM-DDTHH:mm:00-06:00`, an unambiguous instant for a timestamptz.
 *
 * Nothing here marks a booking as hourly in the database: hourly stays are still classified by price
 * (`isHourlyRental`: 0 < total < 400, owner decision) and carry a same-day check-out and the guest "Descanso".
 */
import { HOURLY_PRICE_THRESHOLD, isHourlyRental } from '../../finance/logic/hotel-kpis';
import { hasTenant } from './payment-form';

export type StayMode = 'night' | 'hourly';

export const CDMX_OFFSET = '-06:00';
export const HOURLY_PRESETS: readonly number[] = [1, 2, 3];
export const DEFAULT_HOURLY_HOURS = 2;
export const MAX_HOURLY_HOURS = 12;
/** Suggested (editable) price of an hourly rental: middle of the $200-$300 range the owner reported. Not a pricing rule. */
export const HOURLY_SUGGESTED_PRICE = 250;
export const HOURLY_GUEST_NAME = 'Descanso';
/** Night stays are checked against the usual check-out time of the hotel (12:00). Only used for validation. */
export const NIGHT_CHECKOUT_HOUR = '12:00';
export const MIN_STAY_MINUTES = 5;
/** An arrival this far behind "now" is flagged as a late capture. */
export const LATE_CAPTURE_MINUTES = 30;

const MINUTE = 60_000;
const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DDTHH:mm` in Mexico City for an instant. */
export function formatLocal(instant: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(instant).map(x => [x.type, x.value]));
  return `${p['year']}-${p['month']}-${p['day']}T${p['hour']}:${p['minute']}`;
}

export function nowInMexico(now: Date = new Date()): string {
  return formatLocal(now);
}

/** Valid calendar check (rejects 2026-02-31 and 25:00). */
function validLocal(local: unknown): local is string {
  const m = typeof local === 'string' ? LOCAL_RE.exec(local) : null;
  if (!m) return false;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Epoch ms of a CDMX wall-clock string; NaN when it is not a valid `YYYY-MM-DDTHH:mm`. */
export function localToMs(local: unknown): number {
  return validLocal(local) ? Date.parse(`${local}:00${CDMX_OFFSET}`) : NaN;
}

/** Value to store for a timestamp column (explicit CDMX offset). Throws on an invalid value: never store a guess. */
export function toStoredTimestamp(local: string): string {
  if (!validLocal(local)) throw new Error(`Invalid local date-time: ${local}`);
  return `${local}:00${CDMX_OFFSET}`;
}

export function addHoursLocal(local: string, hours: number): string {
  const ms = localToMs(local);
  return Number.isNaN(ms) ? '' : formatLocal(new Date(ms + hours * 60 * MINUTE));
}

/** Date part (`YYYY-MM-DD`) of a local date-time, or '' when invalid. */
export function dayOf(local: string): string {
  return validLocal(local) ? local.slice(0, 10) : '';
}

/** Day after `day` (`YYYY-MM-DD`), calendar arithmetic with no time zone involved. */
export function nextDay(day: string): string {
  const m = DATE_RE.exec(day);
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  return d.toISOString().slice(0, 10); // UTC calendar arithmetic only; no instant is involved
}

/**
 * Default check-out of a capture.
 *  - night: the day after the arrival day (date only, as the form always did);
 *  - hourly: arrival + hours, same day unless it crosses midnight (23:30 + 2 h = 01:30 next day).
 */
export function defaultCheckOut(mode: StayMode, arrival: string, hours: number = DEFAULT_HOURLY_HOURS): string {
  return mode === 'hourly' ? addHoursLocal(arrival, normalizeHours(hours)) : nextDay(dayOf(arrival));
}

export function normalizeHours(hours: unknown): number {
  const n = Math.trunc(Number(hours));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_HOURLY_HOURS) : DEFAULT_HOURLY_HOURS;
}

/** The name "Descanso" only fills an empty name; a typed name is never replaced. */
export function defaultGuestName(mode: StayMode, current: unknown): string {
  const name = String(current ?? '').trim();
  return mode === 'hourly' && !name ? HOURLY_GUEST_NAME : String(current ?? '');
}

/** Instant a night check-out date stands for in the validation (12:00 CDMX of that day). */
export function nightCheckOutMs(day: string): number {
  return DATE_RE.test(day) ? localToMs(`${day}T${NIGHT_CHECKOUT_HOUR}`) : NaN;
}

export type IssueCode =
  | 'no_tenant' | 'bad_arrival' | 'future_arrival' | 'bad_hours' | 'bad_checkout' | 'checkout_not_after_arrival'
  | 'night_too_short' | 'cheap_night' | 'expensive_hourly' | 'late_capture' | 'checkout_already_passed';

export interface StayIssue { code: IssueCode; message: string; }

export interface StayInput {
  mode: StayMode;
  /** Real arrival, `YYYY-MM-DDTHH:mm` (CDMX). */
  arrival: string;
  /** night: `YYYY-MM-DD`; hourly: `YYYY-MM-DDTHH:mm`. */
  checkOut: string;
  hours: number;
  total: unknown;
  /** Current time in CDMX (`nowInMexico()`), injected to keep this pure. */
  now: string;
  /** False when the check-out belongs to an existing reservation (it is not written by the check-in): rules only warn. */
  checkOutEditable: boolean;
  tenantId: unknown;
}

export interface StayReport { errors: StayIssue[]; warnings: StayIssue[]; canSubmit: boolean; }

export function validateStay(i: StayInput): StayReport {
  const errors: StayIssue[] = [];
  const warnings: StayIssue[] = [];
  const err = (code: IssueCode, message: string) => errors.push({ code, message });
  const warn = (code: IssueCode, message: string) => warnings.push({ code, message });

  if (!hasTenant(i.tenantId)) err('no_tenant', 'No hay una empresa activa. Cierre sesión e ingrese de nuevo.');

  const arrivalMs = localToMs(i.arrival);
  const nowMs = localToMs(i.now);
  if (Number.isNaN(arrivalMs)) err('bad_arrival', 'Indique la fecha y hora real de llegada.');
  else if (!Number.isNaN(nowMs) && arrivalMs > nowMs) err('future_arrival', 'La llegada no puede estar en el futuro.');
  else if (!Number.isNaN(nowMs) && nowMs - arrivalMs >= LATE_CAPTURE_MINUTES * MINUTE) {
    warn('late_capture', 'Captura tardía: la llegada registrada es anterior a este momento. Confirme que sea la hora real, no la de captura.');
  }

  if (i.mode === 'hourly') {
    const h = Number(i.hours);
    if (!Number.isInteger(h) || h < 1 || h > MAX_HOURLY_HOURS) err('bad_hours', `Las horas deben estar entre 1 y ${MAX_HOURLY_HOURS}.`);
  }

  const checkOutMs = i.mode === 'hourly' ? localToMs(i.checkOut) : nightCheckOutMs(i.checkOut);
  const outIssue = i.checkOutEditable ? err : warn;
  if (Number.isNaN(checkOutMs)) {
    err('bad_checkout', 'Indique la fecha de salida.');
  } else if (!Number.isNaN(arrivalMs)) {
    const minutes = (checkOutMs - arrivalMs) / MINUTE;
    if (minutes <= 0) {
      outIssue('checkout_not_after_arrival', 'La salida debe ser posterior a la llegada.');
    } else if (i.mode === 'night' && minutes < MIN_STAY_MINUTES) {
      warn('night_too_short', `La salida queda a menos de ${MIN_STAY_MINUTES} minutos de la llegada. ¿Es una renta por hora?`);
    }
    if (checkOutMs <= nowMs && minutes > 0) {
      warn('checkout_already_passed', 'La salida ya pasó: la habitación quedará ocupada hasta que se haga el check-out.');
    }
  }

  const total = Number(i.total);
  if (i.mode === 'night' && isHourlyRental(total)) {
    warn('cheap_night', `El total es menor a $${HOURLY_PRICE_THRESHOLD} y se contará como renta por hora en los reportes, pero no eligió "Por hora".`);
  }
  if (i.mode === 'hourly' && Number.isFinite(total) && total >= HOURLY_PRICE_THRESHOLD) {
    warn('expensive_hourly', `Con un total de $${HOURLY_PRICE_THRESHOLD} o más, los reportes lo contarán como noche, no como renta por hora.`);
  }

  return { errors, warnings, canSubmit: errors.length === 0 };
}

/** The two values the booking write needs. Throws on invalid input (callers validate first). */
export function stayTimestamps(mode: StayMode, arrival: string, checkOut: string): { check_in: string; check_out: string } {
  return {
    check_in: toStoredTimestamp(arrival),
    // Night stays keep the date-only check-out the app always sent; hourly stays send a real same-day timestamp.
    check_out: mode === 'hourly' ? toStoredTimestamp(checkOut) : checkOut
  };
}
