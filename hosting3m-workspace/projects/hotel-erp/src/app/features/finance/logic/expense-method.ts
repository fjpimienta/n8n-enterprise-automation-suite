import { MAX_REASON, MIN_REASON } from '@features/bank-reconciliation/logic/reconciliation';
import { accountOf } from './cash-ledger';

/**
 * Payment method of an EXPENSE (hotel_expenses.payment_method) and its corrections (H016).
 * The expense row keeps its original method; the effective one is the newest correction. Pure functions only:
 * the company, the actor and the old method are never computed here (the database takes them from the token).
 */
export type ExpenseMethod = 'Efectivo' | 'Transferencia' | 'Tarjeta Corp';

export const EXPENSE_METHODS: readonly ExpenseMethod[] = ['Efectivo', 'Transferencia', 'Tarjeta Corp'];

/** The exact label the database accepts, or null. Case and surrounding spaces are tolerated; nothing else is guessed. */
export function canonicalExpenseMethod(method: unknown): ExpenseMethod | null {
  const m = String(method ?? '').trim().toLowerCase();
  return EXPENSE_METHODS.find(x => x.toLowerCase() === m) ?? null;
}

/** Account an expense method touches: Efectivo = cash, Transferencia and Tarjeta Corp = bank (single source: `accountOf`). */
export const expenseAccount = (method: unknown): 'CASH' | 'BANK' | 'UNMAPPED' => accountOf(method, 'expense');

/** expense id -> effective method. The newest correction (highest numeric id) wins; a row with an invalid method is ignored. */
export function effectiveExpenseMethodMap(corrections: any[]): Map<string, ExpenseMethod> {
  const sorted = (corrections ?? []).filter(c => c && c.id != null && c.expense_id != null).sort((a, b) => Number(a.id) - Number(b.id));
  const map = new Map<string, ExpenseMethod>();
  for (const c of sorted) {
    const m = canonicalExpenseMethod(c.new_method);
    if (m) map.set(String(c.expense_id), m);
  }
  return map;
}

export interface EffectiveExpense {
  id: number | string;
  /** Effective method after corrections (what every balance and report uses). */
  payment_method: string;
  original_payment_method: string | null;
  method_corrected: boolean;
  [key: string]: unknown;
}

/**
 * Every expense with its effective method. Only the method changes: status, dates and amounts are untouched, so a DELETED or
 * not APPROVED expense is still ignored by the ledger exactly as before, with or without corrections.
 */
export function withEffectiveExpenseMethods(expenses: any[], corrections: any[] | null | undefined): EffectiveExpense[] {
  const eff = effectiveExpenseMethodMap(corrections ?? []);
  return (expenses ?? []).map(e => {
    const original = e?.payment_method ?? null;
    const override = e && e.id != null ? eff.get(String(e.id)) : undefined;
    return { ...e, payment_method: override ?? original, original_payment_method: original, method_corrected: !!override && override !== canonicalExpenseMethod(original) } as EffectiveExpense;
  });
}

export interface ExpenseCorrectionInput { expenseId: unknown; newMethod: unknown; reason: unknown }

export type ExpenseCorrectionValidation =
  | { ok: true; value: { expenseId: number; newMethod: ExpenseMethod; reason: string } }
  | { ok: false; message: string };

/** Client check for a good Spanish message; the database decides. A change of method needs a reason of at least MIN_REASON characters. */
export function validateExpenseCorrection(input: ExpenseCorrectionInput, currentMethod: unknown): ExpenseCorrectionValidation {
  const expenseId = Number(input.expenseId);
  if (!Number.isInteger(expenseId) || expenseId <= 0) return { ok: false, message: 'Gasto inválido.' };
  const method = canonicalExpenseMethod(input.newMethod);
  if (!method) return { ok: false, message: 'Elige el método correcto.' };
  if (method === canonicalExpenseMethod(currentMethod)) return { ok: false, message: 'El gasto ya tiene ese método de pago.' };
  const reason = String(input.reason ?? '').trim();
  if (reason.length < MIN_REASON) return { ok: false, message: `El motivo es obligatorio (mínimo ${MIN_REASON} caracteres).` };
  if (reason.length > MAX_REASON) return { ok: false, message: `El motivo no puede pasar de ${MAX_REASON} caracteres.` };
  return { ok: true, value: { expenseId, newMethod: method, reason } };
}
