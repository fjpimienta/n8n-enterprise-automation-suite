/**
 * Pure rules of backdated capture (check-ins, check-outs and collections recorded after the day they happened).
 * No Angular, no HTTP, no `toISOString()`.
 *
 * Policy (owner decision 2026-12-24): only an ADMIN may record an event dated before today (Mexico City). Everyone
 * else keeps recording events of the current day only. This is a UI-side rule: the closed-period rule of the database
 * (H014) still rejects any collection, cash movement or expense dated inside a closed month.
 */
import { ACCOUNTING_START, addDays, bookingDay, plainDay, todayInMexico } from '../../finance/logic/cash-ledger';
import { localToMs, toStoredTimestamp } from './stay-capture';

export const BACKDATE_DENIED_TEXT = 'Solo un administrador puede registrar movimientos con fecha anterior a hoy.';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Valid calendar day `YYYY-MM-DD` (rejects 2026-02-31). */
export function isValidDay(day: unknown): day is string {
  if (typeof day !== 'string' || !DAY_RE.test(day)) return false;
  return addDays(addDays(day, 1), -1) === day;
}

/** Day (`YYYY-MM-DD`) of a `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` value; '' when invalid. */
export function dayOfInput(value: unknown): string {
  const s = String(value ?? '').trim();
  const day = s.slice(0, 10);
  if (!isValidDay(day)) return '';
  if (s.length === 10) return day;
  return LOCAL_RE.test(s) && Number.isFinite(localToMs(s)) ? day : '';
}

export type BackdateResult =
  | { ok: true; day: string; isPast: boolean }
  | { ok: false; error: string };

export interface BackdateInput {
  /** `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` (CDMX wall clock). Empty means "now": always allowed. */
  value: unknown;
  /** Today in Mexico City, injected to keep this pure. */
  today: string;
  /** Whether the role may backdate (`can(role, 'backdateCapture')`). */
  canBackdate: boolean;
  /** Active company; a missing one blocks the action (fail-closed). */
  tenantId?: unknown;
}

/** Validates the date of a backdated event. Future days, invalid days and days before the books started are refused. */
export function checkBackdate(i: BackdateInput): BackdateResult {
  const tenant = Number(i.tenantId);
  if (i.tenantId !== undefined && !(Number.isFinite(tenant) && tenant > 0)) return { ok: false, error: 'No hay una empresa activa. Cierre sesión e ingrese de nuevo.' };
  if (String(i.value ?? '').trim() === '') return { ok: true, day: i.today, isPast: false };
  const day = dayOfInput(i.value);
  if (!day) return { ok: false, error: 'La fecha no es válida.' };
  if (day > i.today) return { ok: false, error: 'La fecha no puede estar en el futuro.' };
  if (day < ACCOUNTING_START) return { ok: false, error: `La fecha no puede ser anterior al inicio de la contabilidad (${ACCOUNTING_START}).` };
  const isPast = day < i.today;
  if (isPast && !i.canBackdate) return { ok: false, error: BACKDATE_DENIED_TEXT };
  return { ok: true, day, isPast };
}

/** Timestamp to store for a backdated local date-time (explicit CDMX offset). Throws on an invalid value. */
export function backdatedTimestamp(local: string): string {
  return toStoredTimestamp(local);
}

/**
 * Day a collection is dated: the chosen day when valid, otherwise today. Callers check the role with `checkBackdate`
 * first; this only guarantees that the ledger never receives a malformed or future date.
 */
export function paymentDay(chosen: unknown, today: string = todayInMexico()): string {
  const day = dayOfInput(chosen);
  return day && day <= today ? day : today;
}

/** Local date-time `YYYY-MM-DDTHH:mm` for `day` and a default hour (`HH:mm`). */
export function atHour(day: string, hour: string): string {
  return isValidDay(day) ? `${day}T${hour}` : '';
}

export interface ActivityRows {
  bookings: readonly { check_in?: unknown; check_out?: unknown; status?: unknown }[];
  payments: readonly { paid_at?: unknown }[] | null;
}

/** Days (`YYYY-MM-DD`) that have at least one check-in, check-out or collection. */
export function activityDays(rows: ActivityRows): Set<string> {
  const days = new Set<string>();
  for (const b of rows.bookings) {
    const status = String(b?.status ?? '').toLowerCase().trim();
    if (status === 'cancelled' || status === 'no_show' || status === 'pending' || status === 'confirmed') continue; // future reservations and no-shows are not capture
    const inDay = bookingDay(b?.check_in);
    if (inDay) days.add(inDay);
    if (status === 'checked_out') {
      const outDay = bookingDay(b?.check_out);
      if (outDay) days.add(outDay);
    }
  }
  for (const p of rows.payments ?? []) {
    const day = plainDay(p?.paid_at);
    if (day) days.add(day);
  }
  return days;
}

/**
 * Days of the last `lookback` days before today with no movement at all. An empty hotel day is legitimate, so this
 * is a prompt to look, not an error: the banner says "sin movimientos", never "faltan".
 */
export function missingCaptureDays(days: ReadonlySet<string>, today: string, lookback = 7): string[] {
  const out: string[] = [];
  for (let n = lookback; n >= 1; n--) {
    const day = addDays(today, -n);
    if (day >= ACCOUNTING_START && !days.has(day)) out.push(day);
  }
  return out;
}

/** Spanish list of days: "20, 21 y 22 de dic". */
export function describeDays(days: readonly string[]): string {
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  if (days.length === 0) return '';
  const label = (d: string) => `${Number(d.slice(8, 10))} de ${months[Number(d.slice(5, 7)) - 1]}`;
  if (days.length === 1) return label(days[0]);
  const head = days.slice(0, -1).map(label).join(', ');
  return `${head} y ${label(days[days.length - 1])}`;
}

/**
 * True when a check-out recorded "now" comes after the booked departure day, which is the usual sign that an
 * administrator forgot to enter the real departure. Leaving on the booked day or earlier is normal. A stay without a
 * valid booked departure falls back to its arrival day. The screen asks for a second confirmation when this is true.
 */
export function departureLooksForgotten(stay: { check_in?: unknown; check_out?: unknown }, today: string): boolean {
  const day = bookingDay(stay.check_out) || bookingDay(stay.check_in);
  return day !== '' && day < today;
}
