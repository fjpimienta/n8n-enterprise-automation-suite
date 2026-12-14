import { describe, expect, it } from 'vitest';
import { balanceByRoom, balanceOf, bookingBalance, formatMoney, receivableHint, totalBalanceDue, withBalances } from './balance-due';
import { filterCounts, filterPredicate, toRoomViews } from './room-view';

describe('bookingBalance', () => {
  it('partial payment leaves the difference', () => expect(bookingBalance('1700.00', '1350.00')).toBe(350));
  it('fully paid is 0', () => expect(bookingBalance('1700.00', '1700.00')).toBe(0));
  it('nothing paid owes the total', () => expect(bookingBalance(900, 0)).toBe(900));
  it('zero total (courtesy) is 0', () => {
    expect(bookingBalance('0.00', '0.00')).toBe(0);
    expect(bookingBalance(0, 100)).toBe(0);
  });
  it('a refund lowers amount_paid and raises the debt', () => {
    expect(bookingBalance('1000', '1000')).toBe(0);
    expect(bookingBalance('1000', '600')).toBe(400); // 400 refunded
  });
  it('overpayment is 0, never negative', () => expect(bookingBalance('1000', '1200')).toBe(0));
  it('rounds to cents without float noise', () => expect(bookingBalance('0.30', '0.10')).toBe(0.2));
  it('unreadable amounts never invent a debt', () => {
    expect(bookingBalance(null, '5')).toBe(0);
    expect(bookingBalance('abc', 0)).toBe(0);
    expect(bookingBalance('500', undefined)).toBe(500);
  });
});

describe('balanceByRoom with departed debts', () => {
  it('ignores checked_out stays by default (unchanged)', () => {
    expect(balanceByRoom([{ room_id: 3, status: 'checked_out', total_amount: '800', amount_paid: '0' }]).size).toBe(0);
  });
  it('counts debts of guests who left owing money when asked', () => {
    const m = balanceByRoom([
      { room_id: 3, status: 'checked_out', total_amount: '800', amount_paid: '300' },
      { room_id: 3, status: 'checked_in', total_amount: '500', amount_paid: '0' },
      { room_id: 4, status: 'checked_out', total_amount: '800', amount_paid: '800' }
    ], { includeDeparted: true });
    expect(m.get(3)).toBe(1000);
    expect(m.has(4)).toBe(false);
  });
});

describe('balanceByRoom', () => {
  it('counts only checked_in stays with a debt', () => {
    const m = balanceByRoom([
      { room_id: '1', status: 'checked_in', total_amount: '1000', amount_paid: '650' },
      { room_id: 2, status: 'CHECKED_IN ', total_amount: '800', amount_paid: '800' },
      { room_id: 3, status: 'checked_out', total_amount: '800', amount_paid: '0' },
      { room_id: 4, status: 'confirmed', total_amount: '800', amount_paid: '0' },
      { room_id: 5, status: 'pending', total_amount: '800', amount_paid: '0' }
    ]);
    expect([...m.entries()]).toEqual([[1, 350]]);
  });
  it('first checked_in row per room wins', () => {
    const m = balanceByRoom([
      { room_id: 1, status: 'checked_in', total_amount: 500, amount_paid: 500 },
      { room_id: 1, status: 'checked_in', total_amount: 500, amount_paid: 0 }
    ]);
    expect(m.size).toBe(0);
  });
  it('ignores the gateway empty marker and bad ids', () => {
    expect(balanceByRoom([{}, { room_id: 'x', status: 'checked_in', total_amount: 5, amount_paid: 0 }, null as never]).size).toBe(0);
  });
});

describe('receivable filter and card', () => {
  const rooms = toRoomViews([
    { id: 1, room_number: '101', status: 'occupied' },
    { id: 2, room_number: '102', status: 'occupied', isCheckoutDate: true },
    { id: 3, room_number: '103', status: 'available' }
  ]);
  const views = withBalances(rooms, balanceByRoom([
    { room_id: 1, status: 'checked_in', total_amount: '1000', amount_paid: '800' },
    { room_id: 2, status: 'checked_in', total_amount: '1400', amount_paid: '400' }
  ]));
  it('filters rooms with a balance, departures today included', () => {
    expect(views.filter(filterPredicate('receivable')).map(r => r.room_number)).toEqual(['101', '102']);
    expect(filterCounts(views).receivable).toBe(2);
  });
  it('totals the pending amount', () => {
    expect(totalBalanceDue(views)).toBe(1200);
    expect(receivableHint(1200)).toBe(`${formatMoney(1200)} por cobrar`);
  });
  it('shows 0 gracefully when nobody owes', () => {
    const none = withBalances(rooms, new Map());
    expect(filterCounts(none).receivable).toBe(0);
    expect(totalBalanceDue(none)).toBe(0);
  });
  it('rooms without balance data are not "por cobrar"', () => expect(filterCounts(rooms).receivable).toBe(0));
});

describe('balanceOf (the one balance rule)', () => {
  const row = (o: Record<string, unknown>) => ({ status: 'checked_out', payment_status: 'pending', total_amount: 1000, amount_paid: 0, ...o });

  it('paid with amount_paid < total is 0 (legacy rows)', () => {
    expect(balanceOf(row({ payment_status: 'paid', amount_paid: 400 }))).toBe(0);
    expect(balanceOf(row({ payment_status: 'paid', amount_paid: '0' }))).toBe(0);
    expect(balanceOf(row({ payment_status: ' PAID ', amount_paid: 1 }))).toBe(0);
  });
  it('cancelled is 0, whatever the amounts and payment status', () => {
    expect(balanceOf(row({ status: 'cancelled', amount_paid: 0 }))).toBe(0);
    expect(balanceOf(row({ status: 'Cancelled', payment_status: 'partial', amount_paid: 100 }))).toBe(0);
  });
  it('partial: total - paid', () => {
    expect(balanceOf(row({ payment_status: 'partial', amount_paid: '250.50' }))).toBe(749.5);
  });
  it('pending: the whole total', () => {
    expect(balanceOf(row({}))).toBe(1000);
    expect(balanceOf(row({ status: 'checked_in', total_amount: '1500.00' }))).toBe(1500);
  });
  it('exact paid is 0', () => {
    expect(balanceOf(row({ payment_status: 'paid', amount_paid: 1000 }))).toBe(0);
    expect(balanceOf(row({ payment_status: 'partial', amount_paid: 1000 }))).toBe(0);
  });
  it('overpaid is 0, never negative', () => {
    expect(balanceOf(row({ payment_status: 'partial', amount_paid: 1200 }))).toBe(0);
    expect(balanceOf(row({ payment_status: 'paid', amount_paid: 1200 }))).toBe(0);
  });
  it('courtesy, unreadable amounts and empty input are 0', () => {
    expect(balanceOf(row({ total_amount: 0 }))).toBe(0);
    expect(balanceOf(row({ total_amount: 'abc' }))).toBe(0);
    expect(balanceOf(null)).toBe(0);
    expect(balanceOf(undefined)).toBe(0);
  });

  it('"Por cobrar": legacy paid and cancelled rows no longer count, real debts do', () => {
    const rows = [
      { room_id: 1, status: 'checked_out', payment_status: 'paid', total_amount: 1000, amount_paid: 300 },
      { room_id: 2, status: 'checked_out', payment_status: 'partial', total_amount: 1000, amount_paid: 400 },
      { room_id: 3, status: 'checked_in', payment_status: 'paid', total_amount: 1000, amount_paid: 0 },
      { room_id: 4, status: 'checked_in', payment_status: 'pending', total_amount: 800, amount_paid: 0 },
      { room_id: 5, status: 'cancelled', payment_status: 'pending', total_amount: 800, amount_paid: 0 },
    ];
    expect([...balanceByRoom(rows, { includeDeparted: true })]).toEqual([[2, 600], [4, 800]]);
    expect([...balanceByRoom(rows)]).toEqual([[4, 800]]);
  });
});
