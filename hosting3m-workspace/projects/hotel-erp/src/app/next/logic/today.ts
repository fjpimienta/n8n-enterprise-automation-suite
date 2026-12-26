import { RACK_FILTERS, RoomView } from './room-view';
import { bookingDay } from '@features/finance/logic/cash-ledger';

export interface TodayItem { roomId: number; roomNumber: string; guest: string }

interface ReservationLike {
  room_id?: unknown; status?: unknown; check_in?: unknown; check_out?: unknown;
  hotel_guests_data?: { full_name?: unknown } | null;
}

/** Valid reservation rows only (drops the gateway's `[{}]` empty marker and non-objects). */
export function validReservations(rows: readonly unknown[] | null | undefined): ReservationLike[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter((r): r is ReservationLike & { id: unknown } =>
    !!r && typeof r === 'object' && Number.isFinite(Number((r as Record<string, unknown>)['id'])) && Number((r as Record<string, unknown>)['id']) > 0);
}

function guestName(res: ReservationLike | undefined): string {
  const name = res?.hotel_guests_data?.full_name;
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : '—';
}

function status(res: ReservationLike): string {
  return typeof res.status === 'string' ? res.status.toLowerCase().trim() : '';
}

/** Arrivals: the same rooms the "Llegan hoy" filter shows, decorated with the guest of today's pending/confirmed booking. */
export function arrivalsToday(rooms: readonly RoomView[], reservations: readonly ReservationLike[], today: string): TodayItem[] {
  return rooms.filter(r => r.hasIncomingToday && r.status === 'available').map(r => {
    const res = reservations.find(x => Number(x.room_id) === r.id && ['confirmed', 'pending'].includes(status(x)) && bookingDay(x.check_in) === today);
    return { roomId: r.id, roomNumber: r.room_number, guest: guestName(res) };
  });
}

/** Departures: the same rooms the "Salen hoy" filter shows, decorated with the checked-in guest. */
export function departuresToday(rooms: readonly RoomView[], reservations: readonly ReservationLike[]): TodayItem[] {
  return rooms.filter(r => r.isCheckoutDate && r.status === 'occupied').map(r => {
    const res = reservations.find(x => Number(x.room_id) === r.id && status(x) === 'checked_in');
    return { roomId: r.id, roomNumber: r.room_number, guest: guestName(res) };
  });
}

export type AgendaKind = 'departure' | 'arrival' | 'cleaning';
export interface AgendaItem extends TodayItem { kind: AgendaKind }

const cleaningTest = RACK_FILTERS.find(f => f.value === 'cleaning')!.test;
const byNumber = (a: AgendaItem, b: AgendaItem) => a.roomNumber.localeCompare(b.roomNumber, 'es', { numeric: true });

/**
 * "Para hoy": one list ordered by urgency. Departures first (the room must be freed), then arrivals, then rooms to
 * clean, with the dirty rooms that receive a guest today ahead of the others. Every kind uses the same predicate as
 * its card filter, so the list and the counts always agree. A room may appear twice (arrival and cleaning).
 */
export function todayAgenda(rooms: readonly RoomView[], reservations: readonly ReservationLike[], today: string): AgendaItem[] {
  const departures = departuresToday(rooms, reservations).map(i => ({ ...i, kind: 'departure' as const })).sort(byNumber);
  const arrivals = arrivalsToday(rooms, reservations, today).map(i => ({ ...i, kind: 'arrival' as const })).sort(byNumber);
  const guestOfArrival = new Map(arrivals.map(a => [a.roomId, a.guest]));
  const dirty = rooms.filter(cleaningTest);
  const cleaning = (list: readonly RoomView[]) => list.map(r => ({ roomId: r.id, roomNumber: r.room_number, guest: guestOfArrival.get(r.id) ?? '', kind: 'cleaning' as const })).sort(byNumber);
  return [
    ...departures,
    ...arrivals,
    ...cleaning(dirty.filter(r => r.hasIncomingToday)),
    ...cleaning(dirty.filter(r => !r.hasIncomingToday))
  ];
}

/** The calendar day after "YYYY-MM-DD", from local calendar fields (never `toISOString()`), or null when unreadable. */
export function nextDay(day: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Rooms whose current `checked_in` stay ends tomorrow. One per room: a second `checked_in` row for the same room is ignored. */
export function departuresTomorrow(reservations: readonly ReservationLike[], today: string): number {
  const tomorrow = nextDay(today);
  if (tomorrow === null) return 0;
  const rooms = new Set<number>();
  for (const r of reservations) {
    if (status(r) === 'checked_in' && bookingDay(r.check_out) === tomorrow && Number(r.room_id) > 0) rooms.add(Number(r.room_id));
  }
  return rooms.size;
}

/**
 * Guest line for each room tile: the checked-in guest of an occupied room, otherwise the guest of the nearest
 * pending/confirmed reservation that starts today or later. Rooms without a named guest are left out.
 */
export function roomGuests(rooms: readonly RoomView[], reservations: readonly ReservationLike[], today: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const r of rooms) {
    let res: ReservationLike | undefined;
    if (r.status === 'occupied') {
      res = reservations.find(x => Number(x.room_id) === r.id && status(x) === 'checked_in');
    } else {
      res = reservations
        .filter(x => Number(x.room_id) === r.id && ['confirmed', 'pending'].includes(status(x)) && bookingDay(x.check_in) >= today)
        .sort((a, b) => bookingDay(a.check_in).localeCompare(bookingDay(b.check_in)))[0];
    }
    const name = guestName(res);
    if (name !== '—') out.set(r.id, name);
  }
  return out;
}
