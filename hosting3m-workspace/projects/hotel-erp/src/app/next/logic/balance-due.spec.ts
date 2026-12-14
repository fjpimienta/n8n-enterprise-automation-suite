import { describe, expect, it } from 'vitest';
import { balanceByRoom, bookingBalance, formatMoney, receivableHint, totalBalanceDue, withBalances } from './balance-due';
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
