/**
 * The ONE room-overlap rule of the app (reservation form, extend/move, walk-in, availability search, calendar).
 * Pure: no Angular, no HTTP. It wraps `isDoubleBooking` (the criterion of the hotel KPIs) without changing it:
 *
 *  1. Only stays of the same room that share at least one night can clash (nights = `[inDay, outDay)`, same-day = 1 night).
 *  2. Both with real times: they clash when they overlap as instants. A check-out stored as a plain date means 11:00.
 *  3. Any one stored as a date only (no time of day): sharing a night is a clash (`'date-only'`).
 *  4. Hourly stays (0 < total < 400): compared only by real instants; against a date-only stay the conventional window
 *     15:00 (check-in) to 11:00 (check-out), Mexico City, is used. Same heuristic the KPIs use to classify them.
 *
 * `cancelled` and `checked_out` stays never block (a closed stay keeps the real check-out time, but its check-in may be a date).
 */
import { NightStay, instant, isDateOnlyCheckIn, isDoubleBooking, isHourlyRental, DuplicateReason } from '../../finance/logic/hotel-kpis';
import { bookingDay } from '../../finance/logic/cash-ledger';

export const CHECK_IN_HOUR = '15:00';
/** Check-out time of the hotel (owner, 2026-12-30). Single source: every screen and rule reads it from here. */
export const CHECK_OUT_HOUR = '11:00';
const CDMX = '-06:00'; // no DST since 2022-10-30

/** The stay-like shape this module reads (gateway rows and form values both fit). */
export interface StayRow {
  id?: unknown; room_id?: unknown; status?: unknown;
  check_in?: unknown; check_out?: unknown; total_amount?: unknown;
}

export type OverlapKind = DuplicateReason;

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Statuses that occupy a room. Anything else (cancelled, checked_out, unknown status) does not block. */
export function blocksRoom(status: unknown): boolean {
  return ['pending', 'confirmed', 'checked_in'].includes(String(status ?? '').trim().toLowerCase());
}

function addDay(day: string): string {
  const m = DAY_RE.exec(day);
  if (!m) return '';
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1)).toISOString().slice(0, 10); // calendar arithmetic only
}

/** A check-out stored as a date (`YYYY-MM-DD` or midnight UTC): it carries no time of day. */
function isDateOnlyCheckOut(value: unknown): boolean {
  const t = String(value ?? '').trim().replace(' ', 'T');
  return DAY_RE.test(t) || /T00:00:00(\.0+)?(Z|\+00(:?00)?)?$/.test(t);
}

const atLocal = (day: string, hhmm: string): number => (DAY_RE.test(day) ? Date.parse(`${day}T${hhmm}:00${CDMX}`) : NaN);

export interface Normalised {
  id: unknown;
  dateOnly: boolean;
  hourly: boolean;
  inDay: string;
  outDay: string;
  /** Instants used for real-time comparison: a date-only check-out counts as 11:00 of that day. */
  ci: number;
  co: number;
}

/** Reads a stay; `null` when its dates cannot be read (such a stay never blocks and cannot be checked). */
export function normalise(row: StayRow): Normalised | null {
  const inDay = bookingDay(row.check_in);
  let outDay = bookingDay(row.check_out);
  if (!inDay || !outDay) return null;
  if (outDay <= inDay) outDay = addDay(inDay);
  const dateOnly = isDateOnlyCheckIn(row.check_in);
  const hourly = isHourlyRental(row.total_amount);
  const ci = instant(row.check_in);
  const co = isDateOnlyCheckOut(row.check_out) ? atLocal(outDay, CHECK_OUT_HOUR) : instant(row.check_out);
  return { id: row.id ?? null, dateOnly, hourly, inDay, outDay, ci, co };
}

/** Real-time interval of a stay; a date-only (or invalid) one uses the conventional 15:00 to 11:00 window. */
function interval(n: Normalised): [number, number] {
  if (n.dateOnly || !(n.co > n.ci)) return [atLocal(n.inDay, CHECK_IN_HOUR), atLocal(n.outDay, CHECK_OUT_HOUR)];
  return [n.ci, n.co];
}

/** How two stays of the same room collide, or `null`. Order does not matter. */
export function stayOverlap(a: StayRow, b: StayRow): OverlapKind | null {
  const x = normalise(a), y = normalise(b);
  if (!x || !y) return null;
  if (x.hourly || y.hourly) {
    const [xs, xe] = interval(x), [ys, ye] = interval(y);
    return xs < ye && ys < xe ? 'time-overlap' : null;
  }
  if (!(x.inDay < y.outDay && y.inDay < x.outDay)) return null; // no shared night
  const nx: NightStay = { id: x.id as never, ci: x.ci, co: x.co, dateOnly: x.dateOnly };
  const ny: NightStay = { id: y.id as never, ci: y.ci, co: y.co, dateOnly: y.dateOnly };
  return isDoubleBooking(nx, ny);
}

export interface ConflictOptions {
  /** The reservation being edited or moved: never conflicts with itself. */
  ignoreId?: unknown;
}

/**
 * Stays of `existing` (already limited to the same room by the caller, or filtered here by `room_id`) that collide
 * with `candidate`. Only stays that block a room are considered.
 */
export function findConflicts<T extends StayRow>(candidate: StayRow, existing: readonly T[], options: ConflictOptions = {}): T[] {
  const ignore = options.ignoreId === undefined || options.ignoreId === null ? null : String(options.ignoreId);
  return existing.filter(row => {
    if (!row || typeof row !== 'object') return false;
    if (ignore !== null && String(row.id) === ignore) return false;
    if (!blocksRoom(row.status)) return false;
    if (candidate.room_id !== undefined && row.room_id !== undefined && Number(row.room_id) !== Number(candidate.room_id)) return false;
    return stayOverlap(candidate, row) !== null;
  });
}

export function overlapsAny(candidate: StayRow, existing: readonly StayRow[], options: ConflictOptions = {}): boolean {
  return findConflicts(candidate, existing, options).length > 0;
}
