import {
  allBelong, buildReconciliation, canonicalMethod, effectiveMethodMap, openingStatus, parseMoney, sinceStart, trackingStartOf,
  validateCorrection, validateOpening, validateTransfer, withEffectiveMethods
} from './reconciliation';

const START = '2027-01-01';
const pay = (id: number, paid_at: string, amount: number, method: string, booking_id = 1) => ({ id, id_company: 1, booking_id, paid_at, amount, method });
const mv = (id: number, movement_date: string, type: string, amount: number, account: string | null = null, derived = false) => ({ id, id_company: 1, movement_date, type, amount, account, derived });
const exp = (id: number, expense_date: string, amount: number, payment_method: string) => ({ id, id_company: 1, expense_date, amount, payment_method, status: 'APPROVED', category: 'X' });
const src = (o: any = {}) => ({ bookings: [{ id: 1, status: 'confirmed' }], expenses: [], capital: [], payments: [], cashMovements: [], ...o });

describe('tracking start', () => {
  it('reads the start of the active company only (fail closed)', () => {
    expect(trackingStartOf([{ id_company: 1, start_date: '2027-01-01T00:00:00.000Z' }], 1)).toEqual({ status: 'ok', start: '2027-01-01' });
    expect(trackingStartOf([{}], 1)).toEqual({ status: 'not_configured' });
    expect(trackingStartOf([], 1)).toEqual({ status: 'not_configured' });
    expect(trackingStartOf([{ id_company: 2, start_date: '2027-01-01' }], 1)).toEqual({ status: 'mixed_companies' });
    expect(trackingStartOf([{ id_company: 1, start_date: '2027-01-01' }], null)).toEqual({ status: 'no_tenant' });
    expect(trackingStartOf([{ id_company: 1, start_date: 'x' }], 1)).toEqual({ status: 'not_configured' });
    expect(trackingStartOf([{ id_company: 1, start_date: '2025-12-31' }], 1)).toEqual({ status: 'not_configured' }); // before the shared ledger's own start
  });
  it('allBelong refuses rows of another company or without a company', () => {
    expect(allBelong([{ id_company: '1' }], 1)).toBe(true);
    expect(allBelong([{ id_company: 2 }], 1)).toBe(false);
    expect(allBelong([{ id: 5 }], 1)).toBe(false);
    expect(allBelong([], null)).toBe(false);
  });
});

describe('methods and corrections', () => {
  it('a deposit is a transfer; unknown methods stay as typed', () => {
    expect(canonicalMethod('Depósito')).toBe('transfer');
    expect(canonicalMethod('deposit')).toBe('transfer');
    expect(canonicalMethod(' Credit_Card ')).toBe('credit_card');
    expect(canonicalMethod('bitcoin')).toBe('bitcoin');
  });
  it('the newest correction wins and invalid methods are ignored', () => {
    const m = effectiveMethodMap([
      { id: 2, payment_id: 10, new_method: 'credit_card' }, { id: 1, payment_id: 10, new_method: 'cash' }, { id: 3, payment_id: 11, new_method: 'bitcoin' }]);
    expect(m.get('10')).toBe('credit_card');
    expect(m.has('11')).toBe(false);
  });
  it('keeps the original method and flags corrected payments', () => {
    const [p, q] = withEffectiveMethods([pay(10, '2027-01-05', 100, 'transfer'), pay(11, '2027-01-05', 50, 'cash')], [{ id: 1, payment_id: 10, new_method: 'cash' }]);
    expect(p).toMatchObject({ method: 'cash', originalMethod: 'transfer', corrected: true });
    expect(q).toMatchObject({ method: 'cash', corrected: false });
  });
});

describe('buildReconciliation', () => {
  const rows = src({
    payments: [pay(1, '2026-12-30', 999, 'cash'), pay(2, '2027-01-02', 100, 'cash'), pay(3, '2027-01-03', 200, 'transfer'), pay(4, '2027-01-04', 300, 'credit_card'), pay(5, '2027-01-05', 40, 'deposit')],
    expenses: [exp(1, '2026-12-31 10:00:00', 500, 'Efectivo'), exp(2, '2027-01-06 09:00:00', 30, 'Efectivo'), exp(3, '2027-01-06 09:00:00', 20, 'Tarjeta Corp'), exp(4, '2027-01-07', 70, 'Transferencia')],
    cashMovements: [mv(1, '2026-12-10', 'ADJUSTMENT', -12, 'BANK', true), mv(2, START, 'OPENING', 1000, 'BANK'), mv(3, START, 'OPENING', 50, 'CASH'),
                    mv(4, '2027-01-08', 'TRANSFER_CASH_TO_BANK', 60), mv(5, '2027-01-09', 'TRANSFER_BANK_TO_CASH', 25)],
  });
  const r = buildReconciliation(rows, [], START, '2027-01-10');

  it('ignores everything before the start date, including derived rows of 2026', () => {
    // BANK: 1000 + 200 + 300 + 40 (deposit) - 20 (corp card) - 70 + 60 - 25 = 1485 ; CASH: 50 + 100 - 30 - 60 + 25 = 85
    expect(r.summary!.balances.BANK.closing).toBe(1485);
    expect(r.summary!.balances.CASH.closing).toBe(85);
    expect(r.summary!.closing).toBe(1570);
  });
  it('is ready only with both openings, and reports the amounts', () => {
    expect(r.ready).toBe(true);
    expect(r.openings).toEqual({ BANK: { captured: true, amount: 1000 }, CASH: { captured: true, amount: 50 } });
    const none = buildReconciliation(src(), [], START, '2027-01-10');
    expect(none.ready).toBe(false);
    const half = buildReconciliation(src({ cashMovements: [mv(1, START, 'OPENING', 5, 'BANK')] }), [], START, '2027-01-10');
    expect(half.ready).toBe(false);
  });
  it('an opening dated on another day is not an opening', () => {
    expect(openingStatus([mv(1, '2027-01-02', 'OPENING', 5, 'BANK')], START).BANK.captured).toBe(false);
  });
  it('corporate card expenses count as BANK and payroll in cash as CASH', () => {
    expect(r.summary!.flows.BANK.outflow).toBe(90); // 20 corp card + 70 transfer
    expect(r.summary!.flows.CASH.outflow).toBe(30);
  });
  it('a correction moves the payment between accounts from its original date', () => {
    const fixed = buildReconciliation(rows, [{ id: 1, payment_id: 3, new_method: 'cash' }], START, '2027-01-10');
    expect(fixed.summary!.balances.BANK.closing).toBe(1285);
    expect(fixed.summary!.balances.CASH.closing).toBe(285);
    expect(fixed.summary!.closing).toBe(r.summary!.closing); // the total never changes
    expect(fixed.payments.find(p => p.id === 3)).toMatchObject({ method: 'cash', corrected: true });
  });
  it('lists payments from the start, newest first; 2026 payments are not listed', () => {
    expect(r.payments.map(p => p.id)).toEqual([5, 4, 3, 2]);
  });
  it('shows nothing as a balance before the tracking starts', () => {
    const early = buildReconciliation(rows, [], START, '2026-12-31');
    expect(early.phase).toBe('not_started');
    expect(early.summary).toBeNull();
  });
  it('a cancelled booking\'s payments are not counted', () => {
    const c = buildReconciliation(src({ bookings: [{ id: 1, status: 'cancelled' }], payments: [pay(2, '2027-01-02', 100, 'cash')], cashMovements: [mv(2, START, 'OPENING', 0, 'BANK'), mv(3, START, 'OPENING', 0, 'CASH')] }), [], START, '2027-01-10');
    expect(c.summary!.balances.CASH.closing).toBe(0);
  });
  it('the end of the day in Mexico City decides "today", not the browser clock: dates are plain strings', () => {
    expect(sinceStart(rows, START).payments!.length).toBe(4);
  });
});

describe('validation', () => {
  it('parses money strictly', () => {
    expect(parseMoney('1,234.50')).toBe(1234.5);
    expect(parseMoney('0')).toBe(0);
    for (const bad of ['', '-5', '1.234', '1,23', 'abc', '1e3', '1.5.0', 'NaN', '1000000000']) expect(parseMoney(bad)).toBeNull();
  });
  it('opening: only the missing accounts, and a 0.00 opening is valid', () => {
    expect(validateOpening({ bank: '10', cash: '0' }, ['BANK', 'CASH'])).toEqual({ ok: true, value: { BANK: 10, CASH: 0 } });
    expect(validateOpening({ bank: '', cash: '5' }, ['CASH'])).toEqual({ ok: true, value: { CASH: 5 } });
    expect(validateOpening({ bank: 'x', cash: '5' }, ['BANK']).ok).toBe(false);
    expect(validateOpening({ bank: '1', cash: '1' }, []).ok).toBe(false);
  });
  it('transfer: not before the start, not in the future, positive amount', () => {
    const base = { type: 'TRANSFER_CASH_TO_BANK' as const, date: '2027-01-05', amount: '100' };
    expect(validateTransfer(base, START, '2027-01-10')).toEqual({ ok: true, value: { type: 'TRANSFER_CASH_TO_BANK', date: '2027-01-05', amount: 100, note: null } });
    expect(validateTransfer({ ...base, date: '2026-12-31' }, START, '2027-01-10').ok).toBe(false);
    expect(validateTransfer({ ...base, date: '2027-01-11' }, START, '2027-01-10').ok).toBe(false);
    expect(validateTransfer({ ...base, amount: '0' }, START, '2027-01-10').ok).toBe(false);
    expect(validateTransfer({ ...base, type: 'OPENING' as any }, START, '2027-01-10').ok).toBe(false);
  });
  it('correction: reason of 5+ characters, a real change, a known method', () => {
    expect(validateCorrection({ paymentId: 7, newMethod: 'cash', reason: '  era efectivo  ' }, 'transfer')).toEqual({ ok: true, value: { paymentId: 7, newMethod: 'cash', reason: 'era efectivo' } });
    expect(validateCorrection({ paymentId: 7, newMethod: 'cash', reason: 'abcd' }, 'transfer').ok).toBe(false);
    expect(validateCorrection({ paymentId: 7, newMethod: 'cash', reason: '     ' }, 'transfer').ok).toBe(false);
    expect(validateCorrection({ paymentId: 7, newMethod: 'deposit', reason: 'depósito real' }, 'transfer').ok).toBe(false); // deposit = transfer: no change
    expect(validateCorrection({ paymentId: 7, newMethod: 'bitcoin', reason: 'xxxxxx' }, 'cash').ok).toBe(false);
    expect(validateCorrection({ paymentId: 0, newMethod: 'cash', reason: 'xxxxxx' }, 'transfer').ok).toBe(false);
    expect(validateCorrection({ paymentId: 7, newMethod: 'cash', reason: 'x'.repeat(301) }, 'transfer').ok).toBe(false);
  });
});
