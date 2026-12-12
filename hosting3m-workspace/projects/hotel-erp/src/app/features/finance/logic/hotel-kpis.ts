import { addDays, bookingDay, DateRange } from './cash-ledger';

/**
 * Hotel performance indicators (occupancy, ADR, RevPAR).
 *
 * Definitions (confirmed by the owner, 2026-12-12):
 *  - Sold room-nights: every night of a booking whose status is confirmed, checked_in or
 *    checked_out. Cancelled, no-show, pending and unknown statuses never count.
 *  - A night is identified by its date: it runs from the check-in day (inclusive) to the
 *    check-out day (exclusive). A same-day stay counts as one night.
 *  - Bookings crossing the period boundary are prorated: only the nights inside the range count.
 *  - Room revenue = total_amount / 1.18 (total_amount already includes IVA 16% and ISH 2%),
 *    spread in equal parts over the nights of the booking. Cents are rounded only at the end.
 *  - Available room-nights = rooms in the active tenant x days of the period. Rooms in
 *    maintenance are NOT excluded (no status history exists, only the current status).
 *  - Occupancy = sold / available. ADR = revenue / sold. RevPAR = revenue / available.
 *
 * Dates are plain YYYY-MM-DD strings: never toISOString, never the browser time zone.
 * Tenant scope is enforced by the gateway from the token; this module only does arithmetic.
 */

export const TAX_DIVISOR = 1.18;
export const SOLD_STATUSES: ReadonlySet<string> = new Set(['confirmed', 'checked_in', 'checked_out']);

export interface HotelKpis {
  availableNights: number;
  soldNights: number;
  /** Room revenue before IVA and ISH, in MXN. */
  revenue: number;
  /** Fraction 0..1 (can exceed 1 only if data has overlapping bookings). */
  occupancy: number;
  adr: number;
  revPar: number;
}

export interface KpiComparison {
  current: HotelKpis;
  previous: HotelKpis;
  previousRange: DateRange;
}

/** Whole days of an inclusive range. */
export function daysInRange(range: DateRange): number {
  const [y1, m1, d1] = range.start.split('-').map(Number);
  const [y2, m2, d2] = range.end.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) + 1;
}

/** Nights between two days (end exclusive). */
function nightsBetween(start: string, end: string): number {
  return daysInRange({ start, end: addDays(end, -1) });
}

/** Previous period of the same length, immediately before `range`. */
export function previousRange(range: DateRange): DateRange {
  const n = daysInRange(range);
  return { start: addDays(range.start, -n), end: addDays(range.start, -1) };
}

const safeDiv = (a: number, b: number): number => (b > 0 ? a / b : 0);

export function computeHotelKpis(bookings: any[], roomCount: number, range: DateRange): HotelKpis {
  const days = daysInRange(range);
  const availableNights = Math.max(0, Math.trunc(roomCount)) * days;
  let soldNights = 0;
  let revenueCents = 0;
  const periodEndExclusive = addDays(range.end, 1);

  for (const b of bookings) {
    if (!SOLD_STATUSES.has(String(b?.status ?? '').trim().toLowerCase())) continue;
    const inDay = bookingDay(b.check_in);
    let outDay = bookingDay(b.check_out);
    if (!inDay) continue;
    if (!outDay || outDay <= inDay) outDay = addDays(inDay, 1); // same-day stay = 1 night
    const total = nightsBetween(inDay, outDay);
    const from = inDay > range.start ? inDay : range.start;
    const to = outDay < periodEndExclusive ? outDay : periodEndExclusive;
    if (to <= from) continue;
    const inside = nightsBetween(from, to);
    soldNights += inside;
    const net = (Number(b.total_amount) || 0) / TAX_DIVISOR;
    revenueCents += (net * 100 * inside) / total;
  }

  const revenue = Math.round(revenueCents) / 100;
  return {
    availableNights, soldNights, revenue,
    occupancy: safeDiv(soldNights, availableNights),
    adr: safeDiv(revenue, soldNights),
    revPar: safeDiv(revenue, availableNights)
  };
}

export function compareHotelKpis(bookings: any[], roomCount: number, range: DateRange): KpiComparison {
  const prev = previousRange(range);
  return {
    current: computeHotelKpis(bookings, roomCount, range),
    previous: computeHotelKpis(bookings, roomCount, prev),
    previousRange: prev
  };
}

/** Relative change in %, or null when the previous value is 0 (no base to compare). */
export function pctChange(current: number, previous: number): number | null {
  return previous > 0 ? ((current - previous) / previous) * 100 : null;
}
