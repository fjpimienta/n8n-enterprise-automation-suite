/** "Disponibilidad": free rooms for a stay, by type, with their total. Pure: no Angular, no HTTP. */
import { addDays, bookingDay } from '@features/finance/logic/cash-ledger';
import { validateReservationDates } from '@features/booking/logic/reservation-rules';
import { RoomView, groupRooms, toRoomViews } from './room-view';

export const PAST_ENTRY_TEXT = 'La entrada no puede ser anterior a hoy.';

/** Why the dates cannot be searched, or '' when they can. */
export function stayDatesError(start: string, end: string, today: string): string {
  const dates = validateReservationDates(start, end);
  if (!dates.ok) return dates.error;
  return start < today ? PAST_ENTRY_TEXT : '';
}

/** Nights between two calendar days; 0 when unreadable or not after the entry. */
export function nightsOf(start: string, end: string): number {
  const nights = Math.round((Date.parse(bookingDay(end)) - Date.parse(bookingDay(start))) / 86_400_000);
  return nights > 0 ? nights : 0;
}

export interface FreeRoom {
  id: number;
  number: string;
  /** Price per night and of the whole stay; `null` when the room has no price. */
  price: number | null;
  total: number | null;
  /** What to check before offering it, or ''. */
  note: string;
}

export interface FreeGroup { key: string; label: string; free: FreeRoom[]; total: number }

export interface Availability { nights: number; free: number; total: number; groups: FreeGroup[] }

/** The present state of a room only matters for a stay that starts today, except a fault, which may last longer. */
function noteOf(room: RoomView, entersToday: boolean): string {
  if (room.status === 'maintenance') return 'Hoy en mantenimiento';
  if (!entersToday) return '';
  if (room.status === 'occupied') return 'Ocupada ahora: confirma la salida';
  return room.cleaning_status === 'dirty' ? 'Por limpiar' : '';
}

/**
 * @param rows active and inactive rooms as the gateway sends them (inactive ones are dropped).
 * @param freeIds rooms without a reservation that clashes with the stay (`BookingService.checkAvailability`).
 */
export function availabilityByType(rows: readonly unknown[], freeIds: ReadonlySet<number>, stay: { start: string; end: string }, today: string): Availability {
  const nights = nightsOf(stay.start, stay.end);
  const entersToday = stay.start === today;
  const prices = new Map(rows.map(r => {
    const row = r as { id?: unknown; price_night?: unknown } | null;
    return [Number(row?.id), Number(row?.price_night)] as const;
  }));
  const rooms = toRoomViews(rows);
  const groups = groupRooms(rooms).map(g => ({
    key: g.key, label: g.label, total: g.rooms.length,
    free: g.rooms
      .filter(r => freeIds.has(r.id) && !(entersToday && r.status === 'maintenance'))
      .map(r => {
        const stored = prices.get(r.id) ?? 0;
        const price = stored > 0 ? stored : null;
        return { id: r.id, number: r.room_number, price, total: price === null ? null : Math.round(price * nights * 100) / 100, note: noteOf(r, entersToday) };
      })
  }));
  return { nights, free: groups.reduce((n, g) => n + g.free.length, 0), total: rooms.length, groups };
}

/** Check-out to propose after the entry changes: kept when still later, otherwise the next day. */
export function checkOutAfter(start: string, end: string): string {
  return !start || end > start ? end : addDays(start, 1);
}
