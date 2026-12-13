import { totalBalanceDue } from './balance-due';
import { RACK_FILTERS, RoomView } from './room-view';

/** `null` = unknown. The UI renders it as "—", never as 0. */
export interface Kpis {
  occupiedRooms: number | null;
  totalRooms: number | null;
  /** Whole percent, or null. */
  occupancyPercent: number | null;
  /** Rooms the "Disponibles" filter shows. */
  availableRooms: number | null;
  /** Occupied rooms that stay occupied tonight (today's departures excluded); null while departures are unknown. */
  occupiedTonight: number | null;
  arrivalsToday: number | null;
  departuresToday: number | null;
  roomsToClean: number | null;
  roomsWithOpenTicket: number | null;
  /** Rooms the "Por cobrar" filter shows; null while reservations are unknown. */
  roomsReceivable: number | null;
  /** Sum of their pending balances, null while unknown. */
  receivableTotal: number | null;
}

export interface KpiInput {
  rooms: readonly RoomView[];
  /** True when the reservations list has at least one valid row (an empty list cannot be told apart from a failed load). */
  reservationsKnown: boolean;
}

/**
 * Occupancy rule, kept in one place (owner decision, 2026-11-28): denominator = ALL ACTIVE rooms, rooms in
 * maintenance included. Inactive rooms are already dropped by `toRoomViews`.
 */
export function occupancyPercent(occupied: number, total: number): number | null {
  return total > 0 ? Math.round((occupied / total) * 100) : null;
}

const receivableTest = RACK_FILTERS.find(f => f.value === 'receivable')!.test;
const availableTest = RACK_FILTERS.find(f => f.value === 'available')!.test;

export function computeKpis(input: KpiInput): Kpis {
  const { rooms, reservationsKnown } = input;
  if (rooms.length === 0) {
    return { occupiedRooms: null, totalRooms: null, occupancyPercent: null, availableRooms: null, occupiedTonight: null, arrivalsToday: null, departuresToday: null, roomsToClean: null, roomsWithOpenTicket: null, roomsReceivable: null, receivableTotal: null };
  }
  const occupied = rooms.filter(r => r.status === 'occupied').length;
  const ticketsKnown = rooms.every(r => r.hasPendingTicket !== null);
  return {
    occupiedRooms: occupied,
    totalRooms: rooms.length,
    occupancyPercent: occupancyPercent(occupied, rooms.length),
    availableRooms: rooms.filter(availableTest).length,
    occupiedTonight: reservationsKnown ? rooms.filter(r => r.status === 'occupied' && !r.isCheckoutDate).length : null,
    arrivalsToday: reservationsKnown ? rooms.filter(r => r.hasIncomingToday && r.status === 'available').length : null,
    departuresToday: reservationsKnown ? rooms.filter(r => r.isCheckoutDate && r.status === 'occupied').length : null,
    roomsToClean: rooms.filter(r => r.cleaning_status === 'dirty').length,
    roomsWithOpenTicket: ticketsKnown ? rooms.filter(r => r.hasPendingTicket === true).length : null,
    roomsReceivable: reservationsKnown ? rooms.filter(receivableTest).length : null,
    receivableTotal: reservationsKnown ? totalBalanceDue(rooms.filter(receivableTest)) : null
  };
}

/** Display text for a KPI count: "—" when unknown. */
export function kpiText(value: number | null): string {
  return value === null ? '—' : String(value);
}

export function occupancyText(k: Kpis): string {
  return k.occupancyPercent === null ? '—' : `${k.occupancyPercent}%`;
}

export function occupancyHint(k: Kpis): string {
  return k.occupiedRooms === null || k.totalRooms === null ? 'Sin datos' : `${k.occupiedRooms} de ${k.totalRooms} habitaciones`;
}

/** Hint of the "Ocupadas" card: percentage and rooms still occupied tonight ("—" when departures are unknown). */
export function occupiedCardHint(k: Kpis): string {
  if (k.occupancyPercent === null) return 'Sin datos';
  return `${k.occupancyPercent}% · ${k.occupiedTonight === null ? '—' : k.occupiedTonight} esta noche`;
}
