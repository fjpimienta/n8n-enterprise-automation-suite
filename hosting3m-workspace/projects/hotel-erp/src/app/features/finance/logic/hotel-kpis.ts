import { addDays, bookingDay, DateRange } from './cash-ledger';

/**
 * Hotel performance indicators (occupancy, ADR, RevPAR), hourly rentals and data quality.
 *
 * Definitions (owner decisions, 2026-12-12 and 2026-12-13):
 *  - Hourly rental ("Descanso"): 0 < total_amount < HOURLY_PRICE_THRESHOLD. Decided by the price only, never by the
 *    guest name. total_amount = 0 (courtesy) is NOT hourly: it stays a night with 0 revenue.
 *  - Night stay: every other booking whose status is confirmed, checked_in or checked_out. Cancelled, no-show,
 *    pending and unknown statuses never count, for nights or hourly rentals.
 *  - A night is identified by its date: it runs from the check-in day (inclusive) to the check-out day
 *    (exclusive). A same-day or inverted stay counts as one night (stay duration is unreliable in the data).
 *  - Bookings crossing the period boundary are prorated: only the nights inside the range count.
 *  - Sold room-nights = DISTINCT (room_id, night) pairs of night stays: a room sold twice the same night is one night.
 *    The quality panel flags such a night only when the stays really collide (`isDoubleBooking`), not when they are sequential.
 *  - Room revenue = sum of ALL night stays, total_amount / 1.18 (total_amount already includes IVA 16% and ISH 2%),
 *    spread in equal parts over the nights of each booking. Cents are rounded only at the end.
 *  - Courtesy (owner decision, 2026-12-14): a night booking with total_amount = 0 (a readable 0, not a missing or
 *    unreadable total). It is a sold room-night for occupancy and RevPAR. A room-night is "courtesy-only" when every
 *    booking on it is a courtesy; those nights leave the ADR denominator. A night shared with a paying booking keeps
 *    counting in the ADR, with that booking's revenue. Hourly rentals are not involved: 0 is never hourly, so a
 *    zero-total same-day booking is a courtesy night (a same-day stay counts as one night).
 *  - Available room-nights = rooms in the active tenant x days of the period. Rooms in maintenance are NOT excluded
 *    (no status history exists, only the current status).
 *  - Occupancy = sold / available. ADR = night revenue / (sold - courtesy-only nights). RevPAR = night revenue / available. Hourly rentals are
 *    outside these three on purpose and reported apart (`hourly`), together with the total revenue.
 *  - An hourly rental belongs to the period of its check-in day.
 *
 * Dates are plain YYYY-MM-DD strings: never toISOString, never the browser time zone.
 * Tenant scope is enforced by the gateway from the token; this module only does arithmetic.
 */

export const TAX_DIVISOR = 1.18;
export const SOLD_STATUSES: ReadonlySet<string> = new Set(['confirmed', 'checked_in', 'checked_out']);
/** Price (total_amount, taxes included) below which a positive-priced booking is an hourly rental. */
export const HOURLY_PRICE_THRESHOLD = 400;
/** Night stays shorter than this are reported as data-quality issues (a stay of a few seconds is a capture artefact). */
export const SHORT_STAY_MINUTES = 5;

/** True for 0 < total < HOURLY_PRICE_THRESHOLD. Zero (courtesy), negative and unreadable totals are not hourly. */
export function isHourlyRental(totalAmount: unknown): boolean {
  const total = Number(totalAmount) || 0;
  return total > 0 && total < HOURLY_PRICE_THRESHOLD;
}

export interface HourlyRentals {
  count: number;
  /** Net of IVA and ISH (total / 1.18), like the night revenue. */
  revenue: number;
  /** total_amount as stored (taxes included). */
  revenueGross: number;
  /** revenue / count (net). */
  averageTicket: number;
  /** count / (rooms x days): rentals per available room per day. */
  perRoomPerDay: number;
}

export interface BookingRef { id: number | string | null; roomId: number | string | null }
/** `time-overlap`: the stays overlap in real time. `date-only`: at least one of them was captured as a date (00:00 UTC). */
export type DuplicateReason = 'time-overlap' | 'date-only';
export interface DuplicateNight { roomId: number | string | null; night: string; bookingIds: (number | string | null)[]; reason: DuplicateReason }

/** Informational only: nothing here changes the indicators. */
export interface DataQuality {
  /** Night stays whose check-out is 0 to 5 minutes after the check-in (a check-out not after the check-in is listed apart). */
  shortStays: BookingRef[];
  /** Room-nights with a real double booking: two night stays that overlap in time (see `isDoubleBooking`). */
  duplicateNights: DuplicateNight[];
  /** Counted bookings (nights or hourly) whose check-out is not after the check-in. */
  invertedCheckouts: BookingRef[];
  /** shortStays + duplicateNights + invertedCheckouts. */
  total: number;
}

export interface HotelKpis {
  availableNights: number;
  /** Distinct (room, night) pairs of night stays. */
  soldNights: number;
  /** Night revenue before IVA and ISH, in MXN (hourly rentals excluded). */
  revenue: number;
  /** Sold room-nights made up only of courtesy bookings (total_amount = 0); they are outside the ADR denominator. */
  courtesyOnlyNights: number;
  /** Sold room-nights that count in the ADR: soldNights - courtesyOnlyNights. */
  adrNights: number;
  /** Fraction 0..1 (can exceed 1 only if the room count is lower than the rooms actually sold). */
  occupancy: number;
  adr: number;
  revPar: number;
  hourly: HourlyRentals;
  /** Night revenue + hourly revenue, both net. */
  totalRevenue: number;
  /** Night + hourly with taxes included (total_amount), the figure closest to the cash ledger. */
  totalRevenueGross: number;
  quality: DataQuality;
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

/**
 * Nights of one stay, counted by calendar day in Mexico City (never by hours: a date-only stay has no real times).
 * Same rule as the KPIs: a same-day, inverted or unreadable stay counts as 1.
 */
export function stayNights(checkIn: unknown, checkOut: unknown): number {
  const inDay = bookingDay(checkIn), outDay = bookingDay(checkOut);
  return inDay && outDay > inDay ? nightsBetween(inDay, outDay) : 1;
}

/** Previous period of the same length, immediately before `range`. */
export function previousRange(range: DateRange): DateRange {
  const n = daysInRange(range);
  return { start: addDays(range.start, -n), end: addDays(range.start, -1) };
}

const safeDiv = (a: number, b: number): number => (b > 0 ? a / b : 0);

/** Instant in ms of a gateway timestamp (no zone means UTC, like `bookingDay`), or NaN. */
export function instant(value: unknown): number {
  const s = String(value ?? '').trim();
  if (!s) return NaN;
  const t = s.replace(' ', 'T');
  return Date.parse(/T.*(Z|[+-]\d{2}(:?\d{2})?)$/.test(t) || /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : `${t}Z`);
}

/** Exact instants a date-only check-in takes: midnight UTC as stored, and the 15:00Z the report service rewrites it to. */
const DATE_ONLY_CHECK_IN = /T(00|15):00:00(\.0+)?(Z|\+00(:?00)?)?$/;

/** A check-in captured as a plain date (no time of day). */
export function isDateOnlyCheckIn(value: unknown): boolean {
  const s = String(value ?? '').trim().replace(' ', 'T');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) || DATE_ONLY_CHECK_IN.test(s);
}

export interface NightStay { id: number | string | null; ci: number; co: number; dateOnly: boolean }

/**
 * Two night stays that share a room-night are a double booking only when they really collide:
 *  - at least one was captured as a date (00:00 UTC): a date has no time of day, so both on the same night is a clash; or
 *  - both have real times and overlap as instants (a.check_in < b.check_out and b.check_in < a.check_out).
 * Sequential stays on the same calendar day (a short stay in the morning, a night stay in the evening) are NOT flagged.
 * A stay without a readable, increasing check-in/check-out has no interval, so it cannot overlap in time.
 */
export function isDoubleBooking(a: NightStay, b: NightStay): DuplicateReason | null {
  if (a.dateOnly || b.dateOnly) return 'date-only';
  if (!(a.co > a.ci) || !(b.co > b.ci)) return null; // NaN or not increasing: no interval
  return a.ci < b.co && b.ci < a.co ? 'time-overlap' : null;
}

/** A readable total of exactly 0. A missing, empty or unreadable total is NOT a courtesy (it keeps its old treatment). */
export function isCourtesy(totalAmount: unknown): boolean {
  if (totalAmount === null || totalAmount === undefined || String(totalAmount).trim() === '') return false;
  const n = Number(totalAmount);
  return Number.isFinite(n) && n === 0;
}

const ref = (b: any): BookingRef => ({ id: b?.id ?? null, roomId: b?.room_id ?? null });
const num = (v: number | string | null): number => { const n = Number(v); return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER; };
const byRoomThenId = (a: BookingRef, b: BookingRef) => num(a.roomId) - num(b.roomId) || num(a.id) - num(b.id);

export function computeHotelKpis(bookings: any[], roomCount: number, range: DateRange): HotelKpis {
  const days = daysInRange(range);
  const availableNights = Math.max(0, Math.trunc(roomCount)) * days;
  const periodEndExclusive = addDays(range.end, 1);

  let nightNetCents = 0;
  let nightGross = 0;
  let hourlyCount = 0;
  let hourlyNet = 0;
  let hourlyGross = 0;
  const soldKeys = new Set<string>();
  /** Room-nights that have at least one non-courtesy booking. */
  const payingKeys = new Set<string>();
  const nightBookingsByKey = new Map<string, { roomId: number | string | null; night: string; stays: NightStay[] }>();
  const shortStays: BookingRef[] = [];
  const invertedCheckouts: BookingRef[] = [];

  const checkDuration = (b: any, isNight: boolean): void => {
    const start = instant(b.check_in);
    const end = instant(b.check_out);
    if (Number.isNaN(start) || Number.isNaN(end)) return;
    if (end <= start) invertedCheckouts.push(ref(b));
    else if (isNight && end - start < SHORT_STAY_MINUTES * 60000) shortStays.push(ref(b));
  };

  bookings.forEach((b, index) => {
    if (!SOLD_STATUSES.has(String(b?.status ?? '').trim().toLowerCase())) return;
    const inDay = bookingDay(b.check_in);
    if (!inDay) return;
    const total = Number(b.total_amount) || 0;

    if (isHourlyRental(total)) {
      if (inDay < range.start || inDay > range.end) return;
      hourlyCount++;
      hourlyNet += total / TAX_DIVISOR;
      hourlyGross += total;
      checkDuration(b, false);
      return;
    }

    let outDay = bookingDay(b.check_out);
    if (!outDay || outDay <= inDay) outDay = addDays(inDay, 1); // same-day stay = 1 night
    const totalNights = nightsBetween(inDay, outDay);
    const from = inDay > range.start ? inDay : range.start;
    const to = outDay < periodEndExclusive ? outDay : periodEndExclusive;
    if (to <= from) return;
    const inside = nightsBetween(from, to);
    nightNetCents += (total / TAX_DIVISOR * 100 * inside) / totalNights;
    nightGross += (total * inside) / totalNights;
    checkDuration(b, true);

    // Without a room there is nothing to merge on: such a booking never collides with another one.
    const room = b.room_id ?? `booking#${b.id ?? index}`;
    const courtesy = isCourtesy(b.total_amount);
    const stay: NightStay = { id: b.id ?? null, ci: instant(b.check_in), co: instant(b.check_out), dateOnly: isDateOnlyCheckIn(b.check_in) };
    for (let night = from; night < to; night = addDays(night, 1)) {
      const key = `${room}|${night}`;
      soldKeys.add(key);
      if (!courtesy) payingKeys.add(key);
      const entry = nightBookingsByKey.get(key);
      if (entry) entry.stays.push(stay);
      else nightBookingsByKey.set(key, { roomId: b.room_id ?? null, night, stays: [stay] });
    }
  });

  const duplicateNights: DuplicateNight[] = [];
  for (const e of nightBookingsByKey.values()) {
    if (e.stays.length < 2) continue;
    const involved = new Set<NightStay>();
    let reason: DuplicateReason | null = null;
    for (let i = 0; i < e.stays.length; i++) {
      for (let j = i + 1; j < e.stays.length; j++) {
        const r = isDoubleBooking(e.stays[i], e.stays[j]);
        if (!r) continue;
        involved.add(e.stays[i]); involved.add(e.stays[j]);
        if (reason !== 'time-overlap') reason = r;
      }
    }
    if (reason) duplicateNights.push({ roomId: e.roomId, night: e.night, bookingIds: [...involved].map(x => x.id).sort((x, y) => num(x) - num(y)), reason });
  }
  duplicateNights.sort((a, b) => num(a.roomId) - num(b.roomId) || a.night.localeCompare(b.night));
  shortStays.sort(byRoomThenId);
  invertedCheckouts.sort(byRoomThenId);

  const soldNights = soldKeys.size;
  const adrNights = payingKeys.size; // payingKeys is a subset of soldKeys
  const revenue = Math.round(nightNetCents) / 100;
  const hourlyRevenue = Math.round(hourlyNet * 100) / 100;
  return {
    availableNights, soldNights, courtesyOnlyNights: soldNights - adrNights, adrNights, revenue,
    occupancy: safeDiv(soldNights, availableNights),
    adr: safeDiv(revenue, adrNights),
    revPar: safeDiv(revenue, availableNights),
    hourly: {
      count: hourlyCount,
      revenue: hourlyRevenue,
      revenueGross: Math.round(hourlyGross * 100) / 100,
      averageTicket: safeDiv(hourlyRevenue, hourlyCount),
      perRoomPerDay: safeDiv(hourlyCount, availableNights)
    },
    totalRevenue: Math.round((nightNetCents + hourlyNet * 100)) / 100,
    totalRevenueGross: Math.round((nightGross + hourlyGross) * 100) / 100,
    quality: { shortStays, duplicateNights, invertedCheckouts, total: shortStays.length + duplicateNights.length + invertedCheckouts.length }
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
