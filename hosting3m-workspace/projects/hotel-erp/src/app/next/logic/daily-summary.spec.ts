import { LedgerSource } from '@features/finance/logic/cash-ledger';
import { buildDailySummary, summaryLines, summaryMessage } from './daily-summary';
import { toRoomViews } from './room-view';

const TODAY = '2026-12-26';
const rooms = toRoomViews([1, 2, 3, 4].map(id => ({ id, room_number: String(100 + id), type: 'DOBLE', status: id <= 2 ? 'occupied' : 'available' })));
const stay = (id: number, room_id: number, status: string, check_in: string, check_out: string, extra: Record<string, unknown> = {}) =>
  ({ id, room_id, status, check_in, check_out, total_amount: '1000.00', amount_paid: '1000.00', payment_status: 'paid', hotel_guests_data: { full_name: 'Nombre Inventado', phone: '0000000001' }, ...extra });

const source: LedgerSource = {
  bookings: [
    stay(1, 1, 'checked_in', '2026-12-25', '2026-12-27', { amount_paid: '400.00', payment_status: 'partial' }),
    stay(2, 2, 'checked_in', '2026-12-27T02:30:00.000Z', '2026-12-28'), // 20:30 of the 26th in Mexico City
    stay(3, 3, 'checked_out', '2026-12-24', '2026-12-26T17:00:00.000Z'),
    stay(4, 4, 'confirmed', '2026-12-26', '2026-12-27'),
    stay(5, 3, 'pending', '2026-12-27', '2026-12-29', { amount_paid: '0', payment_status: 'pending', notes: 'Web Lead: 2' }),
    stay(6, 3, 'checked_out', '2026-12-26T20:00:00.000Z', '2026-12-26T23:00:00.000Z', { total_amount: '300.00' }),
    stay(7, 4, 'cancelled', '2026-12-26', '2026-12-27', { amount_paid: '900.00' })
  ],
  expenses: [
    { id: 1, status: 'APPROVED', expense_date: TODAY, amount: '150.50', payment_method: 'Efectivo' },
    { id: 2, status: 'APPROVED', expense_date: TODAY, amount: '99.50', payment_method: 'Tarjeta Corp', expense_type: 'CAPEX' },
    { id: 3, status: 'REJECTED', expense_date: TODAY, amount: '5000', payment_method: 'Efectivo' },
    { id: 4, status: 'APPROVED', expense_date: '2026-12-25', amount: '10', payment_method: 'Efectivo' }
  ],
  capital: [],
  payments: [
    { id: 1, booking_id: 1, paid_at: TODAY, amount: '400.00', method: 'cash' },
    { id: 2, booking_id: 4, paid_at: TODAY, amount: '1000.00', method: 'transfer' },
    { id: 3, booking_id: 2, paid_at: '2026-12-25', amount: '1000.00', method: 'credit_card' },
    { id: 4, booking_id: 7, paid_at: TODAY, amount: '900.00', method: 'cash' }
  ],
  cashMovements: [{ id: 1, movement_date: TODAY, amount: '700', type: 'TRANSFER_CASH_TO_BANK' }]
};

describe('buildDailySummary', () => {
  const s = buildDailySummary(source, rooms, TODAY, TODAY);

  it('today: occupancy from the rooms, as in the panel', () => {
    expect(s).toMatchObject({ occupied: 2, totalRooms: 4, hourlyRentals: 1 });
  });

  it('counts the money received that day; cancelled bookings and deposits to the bank are not income', () => {
    expect(s.income).toEqual({ total: 1400, cash: 400, transfer: 1000, card: 0, other: 0 });
  });

  it('counts approved expenses of the day, investments included, split by account', () => {
    expect(s.expenses).toEqual({ total: 250, cash: 150.5, bank: 99.5, other: 0 });
  });

  it('arrivals and departures use the Mexico City day and leave out rentals by the hour', () => {
    expect(s.arrivals).toEqual({ done: 1, pending: 1 });
    expect(s.departures).toEqual({ done: 1, pending: 0 });
    expect(s.tomorrow).toEqual({ arrivals: 1, departures: 1 });
    expect(s.webRequests).toBe(1);
  });

  it('lists what each room owes', () => {
    expect(s.receivable).toEqual({ total: 600, rooms: [{ number: '101', amount: 600 }] });
  });

  it('yesterday: rooms slept in that night, and no figures of tomorrow', () => {
    const y = buildDailySummary(source, rooms, '2026-12-25', TODAY);
    expect(y).toMatchObject({ isToday: false, occupied: 2, tomorrow: null, arrivals: { done: 1, pending: 0 } });
    expect(y.income).toMatchObject({ total: 1000, card: 1000 });
    expect(summaryLines(y).map(l => l.label)).toContain('Por cobrar al día de hoy');
  });

  it('a day without movement gives zeros, not errors', () => {
    const empty = buildDailySummary({ bookings: [], expenses: [], capital: [], payments: [], cashMovements: [] }, rooms, TODAY, TODAY);
    expect(empty).toMatchObject({ income: { total: 0 }, expenses: { total: 0 }, receivable: { total: 0, rooms: [] } });
  });
});

describe('summaryMessage', () => {
  const text = summaryMessage(buildDailySummary(source, rooms, TODAY, TODAY), { hotel: 'Hotel Demo', date: 'sábado 26 de diciembre' });

  it('writes every figure', () => {
    expect(text.split('\n')).toEqual([
      '*Hotel Demo: resumen del día*', 'sábado 26 de diciembre', '',
      '*Ocupación:* 2 de 4 (50%)', '*Rentas por hora:* 1',
      '*Cobros:* $1,400.00', 'Efectivo: $400.00', 'Transferencia: $1,000.00',
      '*Gastos:* $250.00', 'Efectivo: $150.50', 'Banco: $99.50',
      '*Llegadas:* 2 (1 por llegar)', '*Salidas:* 1',
      '*Por cobrar:* $600.00', 'Hab. 101: $600.00',
      '*Mañana:* 1 llegada y 1 salida', '*Solicitudes web por atender:* 1'
    ]);
  });

  it('never carries the name or phone of a guest', () => {
    expect(text).not.toContain('Inventado');
    expect(text).not.toContain('0000000001');
  });
});
