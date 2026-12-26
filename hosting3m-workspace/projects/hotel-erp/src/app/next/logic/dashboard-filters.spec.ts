import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTER, filterStorageKey, loadFilter, loadFolded, saveFilter, saveFolded, StorageLike } from './filter-memory';
import { quickAction } from './room-actions';
import { computeKpis, occupiedCardHint } from './kpis';
import { RACK_FILTERS, filterPredicate, toRoomViews } from './room-view';
import { departuresTomorrow, nextDay, roomGuests, todayAgenda, validReservations } from './today';

const room = (o: Record<string, unknown>) => ({ id: 1, room_number: '101', type: 'doble', status: 'available', cleaning_status: 'clean', hasPendingTicket: false, ...o });
const memory = (): StorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

describe('remembered filter (per user and company, fail-closed)', () => {
  it('defaults to available and keys by company and user', () => {
    expect(DEFAULT_FILTER).toBe('available');
    expect(filterStorageKey(7, 1)).toBe('hotel-erp:rack-filter:1:7');
    expect(filterStorageKey('7', '1')).toBe('hotel-erp:rack-filter:1:7');
  });
  it('has no key, so no read or write, when user or company is missing or invalid', () => {
    const store = memory();
    for (const [u, c] of [[null, 1], [7, null], [undefined, undefined], [0, 1], [7, -2], ['x', 1], [7, 1.5]] as const) {
      expect(filterStorageKey(u, c)).toBeNull();
      expect(saveFilter(store, u, c, 'occupied')).toBe(false);
      expect(loadFilter(store, u, c)).toBe('available');
    }
    expect(store.data.size).toBe(0);
  });
  it('never shares a filter across companies or users', () => {
    const store = memory();
    saveFilter(store, 7, 1, 'departures');
    expect(loadFilter(store, 7, 1)).toBe('departures');
    expect(loadFilter(store, 7, 2)).toBe('available');
    expect(loadFilter(store, 8, 1)).toBe('available');
  });
  it('remembers a cleared filter and ignores garbage or failing storage', () => {
    const store = memory();
    saveFilter(store, 7, 1, 'all');
    expect(loadFilter(store, 7, 1)).toBe('all');
    store.data.set('hotel-erp:rack-filter:1:7', 'hacked');
    expect(loadFilter(store, 7, 1)).toBe('available');
    const broken: StorageLike = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
    expect(loadFilter(broken, 7, 1)).toBe('available');
    expect(saveFilter(broken, 7, 1, 'cleaning')).toBe(false);
    expect(loadFilter(null, 7, 1)).toBe('available');
  });
});

describe('remembered folded room types', () => {
  it('are kept per user and company, and never without both', () => {
    const store = memory();
    expect(saveFolded(store, 7, 1, new Set(['DOBLE', 'KING']))).toBe(true);
    expect([...loadFolded(store, 7, 1)]).toEqual(['DOBLE', 'KING']);
    expect(loadFolded(store, 7, 2).size).toBe(0);
    expect(loadFolded(store, 8, 1).size).toBe(0);
    expect(saveFolded(store, null, 1, new Set(['DOBLE']))).toBe(false);
    expect(store.data.size).toBe(1);
  });
  it('ignore garbage or failing storage', () => {
    const store = memory();
    for (const bad of ['{', '"DOBLE"', 'null']) {
      store.data.set('hotel-erp:rack-folded:1:7', bad);
      expect(loadFolded(store, 7, 1).size).toBe(0);
    }
    const broken: StorageLike = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
    expect(loadFolded(broken, 7, 1).size).toBe(0);
    expect(saveFolded(broken, 7, 1, new Set())).toBe(false);
  });
});

describe('card filters and counts', () => {
  const rooms = toRoomViews([
    room({ id: 1, room_number: '1', status: 'occupied', isCheckoutDate: true }),
    room({ id: 2, room_number: '2', status: 'occupied' }),
    room({ id: 3, room_number: '3' }),
    room({ id: 4, room_number: '4', hasIncomingToday: true }),
    room({ id: 5, room_number: '5', cleaning_status: 'dirty' }),
    room({ id: 6, room_number: '6', status: 'maintenance', hasPendingTicket: true })
  ]);
  it('each card count equals the rooms its filter shows', () => {
    const k = computeKpis({ rooms, reservationsKnown: true });
    const shown = (f: 'available' | 'departures' | 'arrivals' | 'cleaning' | 'occupied' | 'maintenance') => rooms.filter(filterPredicate(f)).length;
    expect(k.availableRooms).toBe(shown('available'));
    expect(k.availableRooms).toBe(1);
    expect(k.departuresToday).toBe(shown('departures'));
    expect(k.arrivalsToday).toBe(shown('arrivals'));
    expect(k.roomsToClean).toBe(shown('cleaning'));
    expect(k.occupiedRooms).toBe(shown('occupied'));
    expect(k.roomsWithOpenTicket).toBe(shown('maintenance'));
  });
  it('keeps "all" as the cleared state', () => {
    expect(RACK_FILTERS.map(f => f.value)).toContain('all');
    expect(rooms.filter(filterPredicate('all')).length).toBe(rooms.length);
  });
  it('counts rooms still occupied tonight without today\'s departures', () => {
    const k = computeKpis({ rooms, reservationsKnown: true });
    expect(k.occupiedRooms).toBe(2);
    expect(k.occupiedTonight).toBe(1);
    expect(occupiedCardHint(k)).toBe('33% · 1 esta noche');
  });
  it('shows tonight as unknown, not zero, when reservations are unknown', () => {
    const k = computeKpis({ rooms, reservationsKnown: false });
    expect(k.occupiedTonight).toBeNull();
    expect(occupiedCardHint(k)).toBe('33% · — esta noche');
    expect(occupiedCardHint(computeKpis({ rooms: [], reservationsKnown: false }))).toBe('Sin datos');
  });
});

describe('Para hoy agenda', () => {
  const rooms = toRoomViews([
    room({ id: 1, room_number: '12', status: 'occupied', isCheckoutDate: true }),
    room({ id: 2, room_number: '3', status: 'occupied', isCheckoutDate: true }),
    room({ id: 3, room_number: '5', hasIncomingToday: true, cleaning_status: 'dirty' }),
    room({ id: 4, room_number: '4', cleaning_status: 'dirty' }),
    room({ id: 5, room_number: '9', hasIncomingToday: true })
  ]);
  const reservations = validReservations([
    { id: 1, room_id: 1, status: 'checked_in', hotel_guests_data: { full_name: 'Ana' } },
    { id: 2, room_id: 2, status: 'checked_in', hotel_guests_data: { full_name: 'Luis' } },
    { id: 3, room_id: 3, status: 'confirmed', check_in: '2026-12-12T00:00:00.000Z', hotel_guests_data: { full_name: 'Marta' } },
    { id: 4, room_id: 5, status: 'pending', check_in: '2026-12-12T00:00:00.000Z', hotel_guests_data: { full_name: 'Raúl' } }
  ]);
  it('orders departures, arrivals, urgent cleaning, then the rest, numerically inside each group', () => {
    const agenda = todayAgenda(rooms, reservations, '2026-12-12');
    expect(agenda.map(i => `${i.kind}:${i.roomNumber}`)).toEqual(['departure:3', 'departure:12', 'arrival:5', 'arrival:9', 'cleaning:5', 'cleaning:4']);
  });
  it('keeps room number and guest for departures, and the arriving guest on its cleaning row', () => {
    const agenda = todayAgenda(rooms, reservations, '2026-12-12');
    expect(agenda[0]).toEqual({ roomId: 2, roomNumber: '3', guest: 'Luis', kind: 'departure' });
    expect(agenda.find(i => i.kind === 'cleaning' && i.roomId === 3)?.guest).toBe('Marta');
    expect(agenda.find(i => i.kind === 'cleaning' && i.roomId === 4)?.guest).toBe('');
  });
  it('is empty for a quiet day', () => {
    expect(todayAgenda(toRoomViews([room({})]), [], '2026-12-12')).toEqual([]);
  });
  it('names the stay guest or the nearest upcoming reservation for each tile', () => {
    const more = validReservations([
      { id: 1, room_id: 1, status: 'checked_in', hotel_guests_data: { full_name: 'Ana' } },
      { id: 5, room_id: 4, status: 'confirmed', check_in: '2026-12-20', hotel_guests_data: { full_name: 'Lejos' } },
      { id: 6, room_id: 4, status: 'confirmed', check_in: '2026-12-14', hotel_guests_data: { full_name: 'Cerca' } },
      { id: 7, room_id: 5, status: 'confirmed', check_in: '2026-12-01', hotel_guests_data: { full_name: 'Pasada' } }
    ]);
    const g = roomGuests(rooms, more, '2026-12-12');
    expect(g.get(1)).toBe('Ana');
    expect(g.get(4)).toBe('Cerca');
    expect(g.has(5)).toBe(false);
  });
});

describe('direct room actions', () => {
  const r = (o: Record<string, unknown>) => toRoomViews([room(o)])[0];
  it('offers check-in for a free room, check-out for an occupied one, nothing in maintenance', () => {
    expect(quickAction(r({}), 'EDITOR')).toBe('checkin');
    expect(quickAction(r({ status: 'occupied' }), 'EDITOR')).toBe('checkout');
    expect(quickAction(r({ status: 'maintenance' }), 'ADMIN')).toBeNull();
  });
  it('offers cleaning for a dirty room only to roles that may clean, never check-in', () => {
    expect(quickAction(r({ cleaning_status: 'dirty' }), 'ADMIN')).toBe('clean');
    expect(quickAction(r({ cleaning_status: 'dirty' }), 'EDITOR')).toBe('clean');
    expect(quickAction(r({ cleaning_status: 'dirty' }), 'CUSTOMER')).toBeNull();
    expect(quickAction(r({ cleaning_status: 'dirty' }), null)).toBeNull();
  });
});

describe('Para hoy summary helpers', () => {
  it('nextDay rolls over months and years and rejects bad input', () => {
    expect(nextDay('2026-12-12')).toBe('2026-12-13');
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
    expect(nextDay('2026-02-28')).toBe('2026-03-01');
    expect(nextDay('mañana')).toBeNull();
  });
  it('counts rooms whose checked_in stay ends tomorrow, one per room', () => {
    const rows = [
      { room_id: 1, status: 'checked_in', check_out: '2026-12-13T00:00:00.000Z' },
      { room_id: 1, status: 'checked_in', check_out: '2026-12-13 12:00:00' },
      { room_id: 2, status: 'checked_in', check_out: '2026-12-12' },
      { room_id: 3, status: 'confirmed', check_out: '2026-12-13' },
      { room_id: 4, status: 'CHECKED_IN', check_out: '2026-12-13' },
      { room_id: 5, status: 'checked_in', check_out: null }
    ];
    expect(departuresTomorrow(rows, '2026-12-12')).toBe(2);
    expect(departuresTomorrow([], '2026-12-12')).toBe(0);
    expect(departuresTomorrow(rows, 'bad')).toBe(0);
  });
});
