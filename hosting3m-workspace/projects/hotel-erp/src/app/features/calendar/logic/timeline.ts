/**
 * Pure model of the room timeline ("Calendario"): rooms as rows, days as columns, one bar per reservation.
 * No Angular, no HTTP. A bar covers the NIGHTS of the stay, `[inDay, outDay)`, clipped to the visible window.
 */
import { ReservationStage, STAGE_LABEL, reservationStage } from '../../booking/logic/reservation-stage';
import { todayInMexico } from '../../finance/logic/cash-ledger';
import { addDaysTo, diffDays } from '../../booking/logic/move-rules';
import { StayRow, blocksRoom, normalise } from '../../booking/logic/overlap';
import { inTenant } from '../../booking/logic/tenant-rows';
import { stayAccount } from '../../booking/logic/stay-account';

export const DEFAULT_DAYS = 14;
export const MIN_DAYS = 7;
export const MAX_DAYS = 31;

export interface TimelineBooking extends StayRow {
  id_company?: unknown; amount_paid?: unknown;
  guest_name?: unknown; hotel_guests_data?: { full_name?: unknown } | null;
}
export interface TimelineRoom { id: number; room_number?: string; type?: string; id_company?: unknown }

export interface Bar {
  id: number;
  roomId: number;
  guest: string;
  status: string;
  /** 1-based grid column of the first visible night. */
  col: number;
  span: number;
  /** 0-based line inside the room row (overlapping data is stacked, never hidden). */
  lane: number;
  clippedStart: boolean;
  clippedEnd: boolean;
  /** What is shown: a booking with a balance is not a confirmed reservation yet. */
  stage: ReservationStage;
  hasBalance: boolean;
  balance: number;
  inDay: string;
  outDay: string;
  movable: boolean;
}
export interface RoomRow { room: TimelineRoom; bars: Bar[]; lanes: number }

export function clampDays(n: unknown): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(MAX_DAYS, Math.max(MIN_DAYS, v)) : DEFAULT_DAYS;
}

export function windowDays(start: string, days: number): string[] {
  return Array.from({ length: clampDays(days) }, (_, i) => addDaysTo(start, i)).filter(Boolean);
}

/** Exclusive end of the window. */
export function windowEnd(start: string, days: number): string { return addDaysTo(start, clampDays(days)); }

/** First visible day when opening on "today": yesterday stays in view for context. */
export function startOfView(today: string = todayInMexico()): string { return addDaysTo(today, -1); }

/**
 * Server filters for the window: the stays that start on/before the last visible day AND end on/after the first one
 * (a superset: the gateway compares check_in as a Mexico City day and check_out as a UTC day; the exact trim is
 * `trimToWindow`). The second filter adds the stays in the house, whatever their dates.
 */
export function windowFilters(start: string, days: number): Record<string, unknown>[] {
  const last = addDaysTo(start, clampDays(days) - 1);
  return [
    { check_in: { _lte: addDaysTo(last, 1) }, check_out: { _gte: addDaysTo(start, -1) } },
    { status: 'checked_in' }
  ];
}

const displayName = (b: TimelineBooking): string =>
  String(b.hotel_guests_data?.full_name ?? b.guest_name ?? '').trim() || 'Sin nombre';

/**
 * Rows to keep: real id, ACTIVE company (fail-closed, a row without `id_company` is dropped), a status that
 * occupies a room, readable dates, and at least one night inside the window.
 */
export function trimToWindow<T extends TimelineBooking>(rows: readonly T[], activeTenant: unknown, start: string, days: number): T[] {
  const end = windowEnd(start, days);
  const seen = new Set<string>();
  return rows.filter(r => {
    if (!r || Number(r.id) <= 0 || !inTenant(r, activeTenant) || !blocksRoom(r.status)) return false;
    const n = normalise(r);
    if (!n || !(n.inDay < end && start < n.outDay)) return false;
    const key = String(r.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildRows(
  rooms: readonly TimelineRoom[], bookings: readonly TimelineBooking[], activeTenant: unknown, start: string, days: number
): RoomRow[] {
  const n = clampDays(days);
  const end = windowEnd(start, n);
  const visible = trimToWindow(bookings, activeTenant, start, n);
  const myRooms = rooms.filter(r => r && Number(r.id) > 0 && inTenant(r, activeTenant)) // fail-closed: a room without id_company is dropped too;
  return myRooms.map(room => {
    const mine = visible
      .filter(b => Number(b.room_id) === Number(room.id))
      .map(b => ({ b, n: normalise(b)! }))
      .sort((x, y) => (x.n.inDay < y.n.inDay ? -1 : x.n.inDay > y.n.inDay ? 1 : Number(x.b.id) - Number(y.b.id)));
    const laneEnd: string[] = [];
    const bars: Bar[] = mine.map(({ b, n: s }) => {
      let lane = laneEnd.findIndex(e => e <= s.inDay);
      if (lane < 0) lane = laneEnd.length;
      laneEnd[lane] = s.outDay;
      const from = s.inDay < start ? start : s.inDay;
      const to = s.outDay > end ? end : s.outDay;
      const acc = stayAccount(b);
      return {
        id: Number(b.id), roomId: Number(room.id), guest: displayName(b), status: String(b.status).toLowerCase().trim(), stage: reservationStage(b),
        col: diffDays(start, from) + 1, span: Math.max(1, diffDays(from, to)), lane,
        clippedStart: s.inDay < start, clippedEnd: s.outDay > end,
        hasBalance: acc.balance > 0, balance: acc.balance,
        inDay: s.inDay, outDay: s.outDay,
        movable: ['pending', 'confirmed'].includes(String(b.status).toLowerCase().trim())
      };
    });
    return { room, bars, lanes: Math.max(1, laneEnd.length) };
  });
}

export const STAGE_TEXT: Record<string, string> = { ...STAGE_LABEL, checked_in: 'En casa' };
