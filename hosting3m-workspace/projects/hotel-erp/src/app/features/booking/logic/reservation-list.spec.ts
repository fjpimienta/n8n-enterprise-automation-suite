import { EMPTY_FILTER, filterReservations, isFiltering, isOverstay, statusLabel } from './reservation-list';

const today = '2026-12-25';
const rows = [
  { id: 10, room_id: 1, status: 'pending', total_amount: '900', amount_paid: '100', check_in: '2026-12-26', check_out: '2026-12-28', hotel_guests_data: { full_name: 'José Núñez', phone: '55 1234 5678' } },
  { id: 11, room_id: 2, status: 'confirmed', check_in: '2026-12-30T00:00:00.000Z', check_out: '2026-12-31', guest_name: 'Ana López' },
  { id: 12, room_id: 3, status: 'checked_in', check_in: '2026-12-20', check_out: '2026-12-24', guest_name: 'Luis' },
  // 19:00 of Dec 25 in Mexico City
  { id: 13, room_id: 4, status: 'checked_in', check_in: '2026-12-26T01:00:00.000Z', check_out: '2026-12-27', guest_name: 'Eva' }
];
const run = (f: object) => filterReservations(rows, { ...EMPTY_FILTER, ...f }, r => `10${r.room_id}`, today).map(r => r.id);

describe('reservations list', () => {
  it('labels every status in Spanish and flags an overstay', () => {
    expect(rows.map(r => statusLabel(r, today))).toEqual(['Prerreserva', 'Confirmada', 'Demorada', 'Hospedado']);
    expect(isOverstay(rows[1], '2027-01-05')).toBe(false);
  });

  it('searches by guest without accents, by phone digits, by room and by number', () => {
    expect(run({ text: 'jose nunez' })).toEqual([10]);
    expect(run({ text: '1234-5678' })).toEqual([10]);
    expect(run({ text: '102' })).toEqual([11]);
    expect(run({ text: '#12' })).toEqual([12]);
    expect(run({ text: 'nadie' })).toEqual([]);
  });

  it('filters by status and by check-in day in the hotel time zone', () => {
    expect(run({ status: 'checked_in' })).toEqual([12, 13]);
    expect(run({ status: 'prereservation' })).toEqual([10]);
    expect(run({ status: 'pending' })).toEqual([]);
    expect(run({ status: 'overstay' })).toEqual([12]);
    expect(run({ from: '2026-12-25', to: '2026-12-25' })).toEqual([13]);
    expect(run({ from: '2026-12-30' })).toEqual([11]);
  });

  it('knows when a filter is active', () => {
    expect(isFiltering(EMPTY_FILTER)).toBe(false);
    expect(isFiltering({ ...EMPTY_FILTER, text: '  ' })).toBe(false);
    expect(isFiltering({ ...EMPTY_FILTER, to: today })).toBe(true);
  });
});
