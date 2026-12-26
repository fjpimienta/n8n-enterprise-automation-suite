/**
 * Pure rules of the group payment ("Abono grupal"). No Angular, no HTTP.
 * Amounts are pesos rounded to cents; gateway numerics arrive as strings.
 */
import { pendingBalance } from './payment-form';

export interface GroupRow { id?: unknown; status?: unknown; total_amount?: unknown; amount_paid?: unknown; }

export interface GroupTotals { total: number; paid: number; balance: number; }

const cents = (v: unknown): number => Math.round((Number(v) || 0) * 100);

/** Cancelled and closed stays take no part in a group payment. */
export function payable<T extends GroupRow>(rows: readonly T[]): T[] {
  return rows.filter(r => r.status !== 'cancelled' && r.status !== 'checked_out');
}

export function groupTotals(rows: readonly GroupRow[]): GroupTotals {
  let total = 0, paid = 0, balance = 0;
  for (const r of rows) {
    total += cents(r.total_amount);
    paid += cents(r.amount_paid);
    balance += cents(pendingBalance(r.total_amount, r.amount_paid));
  }
  return { total: total / 100, paid: paid / 100, balance: balance / 100 };
}

/**
 * Splits `amount` over the rows in order, covering each pending balance before the next one. Rows that get nothing are
 * kept only when they are `pending`: a group payment also confirms them.
 */
export function distributePayment<T extends GroupRow>(rows: readonly T[], amount: number): { row: T; amount: number }[] {
  let left = cents(amount);
  const plan: { row: T; amount: number }[] = [];
  for (const row of rows) {
    const part = Math.min(left, cents(pendingBalance(row.total_amount, row.amount_paid)));
    left -= part;
    if (part > 0 || row.status === 'pending') plan.push({ row, amount: part / 100 });
  }
  return plan;
}
