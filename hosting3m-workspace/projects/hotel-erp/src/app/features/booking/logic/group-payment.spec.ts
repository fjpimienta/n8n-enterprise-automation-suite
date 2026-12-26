import { distributePayment, groupTotals, payable } from './group-payment';

const row = (id: number, total: unknown, paid: unknown, status = 'confirmed') => ({ id, total_amount: total, amount_paid: paid, status });

describe('group payment', () => {
  it('leaves cancelled and closed stays out', () => {
    expect(payable([row(1, 1, 0), row(2, 1, 0, 'cancelled'), row(3, 1, 0, 'checked_out')]).map(r => r.id)).toEqual([1]);
  });

  it('adds text amounts in cents and never lets an overpaid room lower the balance', () => {
    expect(groupTotals([row(1, '100.10', '0.00'), row(2, '200.20', '50.00'), row(3, '100', '130')])).toEqual({ total: 400.3, paid: 180, balance: 250.3 });
  });

  it('covers each balance in order and skips the rooms already paid', () => {
    const plan = distributePayment([row(1, '500', '500'), row(2, '500', '200'), row(3, '500', '0')], 400);
    expect(plan.map(p => [p.row.id, p.amount])).toEqual([[2, 300], [3, 100]]);
  });

  it('keeps a pending reservation that gets nothing (it is confirmed), not a confirmed one', () => {
    const plan = distributePayment([row(1, 100, 0), row(2, 100, 0, 'pending'), row(3, 100, 0)], 100);
    expect(plan.map(p => [p.row.id, p.amount])).toEqual([[1, 100], [2, 0]]);
  });
});
