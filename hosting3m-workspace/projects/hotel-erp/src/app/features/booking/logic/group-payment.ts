/**
 * Pure rules of the group payment ("Abono grupal"). No Angular, no HTTP.
 * Amounts are pesos rounded to cents; gateway numerics arrive as strings.
 */
import { balanceOf } from '../../../next/logic/balance-due';

export interface GroupRow { id?: unknown; status?: unknown; payment_status?: unknown; total_amount?: unknown; amount_paid?: unknown; }

export interface GroupTotals { total: number; paid: number; balance: number; }

const cents = (v: unknown): number => Math.round((Number(v) || 0) * 100);

/** Cancelled and closed stays take no part in a group payment. */
export function payable<T extends GroupRow>(rows: readonly T[]): T[] {
  return rows.filter(r => r.status !== 'cancelled' && r.status !== 'checked_out' && r.status !== 'no_show');
}

export function groupTotals(rows: readonly GroupRow[]): GroupTotals {
  let total = 0, paid = 0, balance = 0;
  for (const r of rows) {
    total += cents(r.total_amount);
    paid += cents(r.amount_paid);
    balance += cents(balanceOf(r));
  }
  return { total: total / 100, paid: paid / 100, balance: balance / 100 };
}

/**
 * Splits `amount` over the rows in order, covering each pending balance before the next one. Rows that get
 * nothing are left out: they were not paid, so nothing about them changes.
 */
export function distributePayment<T extends GroupRow>(rows: readonly T[], amount: number): { row: T; amount: number }[] {
  let left = cents(amount);
  const plan: { row: T; amount: number }[] = [];
  for (const row of rows) {
    const part = Math.min(left, cents(balanceOf(row)));
    left -= part;
    if (part > 0) plan.push({ row, amount: part / 100 });
  }
  return plan;
}
