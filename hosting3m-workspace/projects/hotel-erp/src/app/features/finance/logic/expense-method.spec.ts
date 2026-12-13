import { buildMovements } from './cash-ledger';
import {
  canonicalExpenseMethod, effectiveExpenseMethodMap, expenseAccount, validateExpenseCorrection, withEffectiveExpenseMethods
} from './expense-method';

describe('expense payment method', () => {
  describe('canonicalExpenseMethod and the account mapping', () => {
    it('accepts only the three labels (case and spaces tolerated)', () => {
      expect(canonicalExpenseMethod(' efectivo ')).toBe('Efectivo');
      expect(canonicalExpenseMethod('TARJETA CORP')).toBe('Tarjeta Corp');
      for (const bad of ['cash', 'Tarjeta', '', null, undefined, 7]) expect(canonicalExpenseMethod(bad)).toBeNull();
    });
    it('keeps the mapping: Efectivo is CASH; Transferencia and Tarjeta Corp are BANK', () => {
      expect(expenseAccount('Efectivo')).toBe('CASH');
      expect(expenseAccount('Transferencia')).toBe('BANK');
      expect(expenseAccount('Tarjeta Corp')).toBe('BANK');
      expect(expenseAccount('Cheque')).toBe('UNMAPPED');
    });
  });

  describe('effective method', () => {
    const corr = (id: number, expense_id: number, new_method: string) => ({ id, expense_id, new_method });
    it('the newest correction wins, regardless of the order received', () => {
      const m = effectiveExpenseMethodMap([corr(9, 1, 'Tarjeta Corp'), corr(3, 1, 'Transferencia'), corr(4, 2, 'Efectivo')]);
      expect(m.get('1')).toBe('Tarjeta Corp');
      expect(m.get('2')).toBe('Efectivo');
    });
    it('ignores invalid rows and sorts ids as numbers, not text', () => {
      const m = effectiveExpenseMethodMap([corr(10, 1, 'Transferencia'), corr(9, 1, 'Tarjeta Corp'), { id: 11, expense_id: 1, new_method: 'cash' }, { id: null, expense_id: 1, new_method: 'Efectivo' }, {}, null as any]);
      expect(m.get('1')).toBe('Transferencia');
    });
    it('adds the effective method and keeps the original; untouched expenses stay as they are', () => {
      const out = withEffectiveExpenseMethods([{ id: 1, payment_method: 'Efectivo' }, { id: 2, payment_method: 'Transferencia' }, { id: 3, payment_method: null }], [corr(1, 1, 'Transferencia'), corr(2, 3, 'Efectivo')]);
      expect(out[0]).toMatchObject({ payment_method: 'Transferencia', original_payment_method: 'Efectivo', method_corrected: true });
      expect(out[1]).toMatchObject({ payment_method: 'Transferencia', original_payment_method: 'Transferencia', method_corrected: false });
      expect(out[2]).toMatchObject({ payment_method: 'Efectivo', original_payment_method: null, method_corrected: true });
    });
    it('without corrections (model not served) nothing changes', () => {
      const rows = [{ id: 1, payment_method: 'Efectivo' }];
      expect(withEffectiveExpenseMethods(rows, null)[0]).toMatchObject({ payment_method: 'Efectivo', method_corrected: false });
    });
  });

  describe('the ledger follows the corrected method', () => {
    const src = (expenses: any[]) => ({ bookings: [], expenses, capital: [], payments: [], cashMovements: [] });
    const expense = (o: any) => ({ id: 1, amount: 100, status: 'APPROVED', expense_date: '2027-01-05', category: 'Insumos', payment_method: 'Efectivo', ...o });
    it('moves the expense from CASH to BANK and back', () => {
      const raw = buildMovements(src([expense({})]) as any).filter(m => m.sourceId === 'expense:1');
      expect(raw[0].account).toBe('CASH');
      const toBank = buildMovements(src(withEffectiveExpenseMethods([expense({})], [{ id: 1, expense_id: 1, new_method: 'Tarjeta Corp' }])) as any).filter(m => m.sourceId === 'expense:1');
      expect(toBank[0].account).toBe('BANK');
      expect(toBank[0].amount).toBe(-100);
      const back = buildMovements(src(withEffectiveExpenseMethods([expense({})], [{ id: 1, expense_id: 1, new_method: 'Tarjeta Corp' }, { id: 2, expense_id: 1, new_method: 'Efectivo' }])) as any).filter(m => m.sourceId === 'expense:1');
      expect(back[0].account).toBe('CASH');
    });
    it('a deleted (or not approved) expense is still ignored, corrected or not', () => {
      const deleted = withEffectiveExpenseMethods([expense({ status: 'DELETED' }), expense({ id: 2, status: 'PENDING' })], [{ id: 1, expense_id: 1, new_method: 'Transferencia' }, { id: 2, expense_id: 2, new_method: 'Transferencia' }]);
      expect(buildMovements(src(deleted) as any).filter(m => String(m.sourceId).startsWith('expense:'))).toHaveLength(0);
    });
  });

  describe('validateExpenseCorrection', () => {
    const base = { expenseId: 7, newMethod: 'Transferencia', reason: 'Se pagó por transferencia' };
    it('accepts a valid correction and trims the reason', () => {
      expect(validateExpenseCorrection({ ...base, reason: '  Se pagó por transferencia  ' }, 'Efectivo')).toEqual({ ok: true, value: { expenseId: 7, newMethod: 'Transferencia', reason: 'Se pagó por transferencia' } });
    });
    it('rejects a missing, blank or too short reason with a Spanish message', () => {
      for (const reason of [undefined, null, '', '    ', 'abcd', ' ab ']) {
        const v = validateExpenseCorrection({ ...base, reason }, 'Efectivo');
        expect(v).toEqual({ ok: false, message: 'El motivo es obligatorio (mínimo 5 caracteres).' });
      }
      expect(validateExpenseCorrection({ ...base, reason: 'abcde' }, 'Efectivo').ok).toBe(true);
    });
    it('rejects a reason that is too long', () => {
      const v = validateExpenseCorrection({ ...base, reason: 'x'.repeat(301) }, 'Efectivo');
      expect(v.ok).toBe(false);
    });
    it('rejects an unknown method, a no-op and a bad id', () => {
      expect(validateExpenseCorrection({ ...base, newMethod: 'cash' }, 'Efectivo')).toEqual({ ok: false, message: 'Elige el método correcto.' });
      expect(validateExpenseCorrection({ ...base, newMethod: '' }, 'Efectivo')).toEqual({ ok: false, message: 'Elige el método correcto.' });
      expect(validateExpenseCorrection({ ...base, newMethod: 'efectivo' }, 'Efectivo')).toEqual({ ok: false, message: 'El gasto ya tiene ese método de pago.' });
      for (const id of [0, -1, 1.5, 'x', null]) expect(validateExpenseCorrection({ ...base, expenseId: id }, 'Efectivo')).toEqual({ ok: false, message: 'Gasto inválido.' });
    });
    it('a legacy expense without a method can be given one', () => {
      expect(validateExpenseCorrection(base, null).ok).toBe(true);
    });
  });
});
