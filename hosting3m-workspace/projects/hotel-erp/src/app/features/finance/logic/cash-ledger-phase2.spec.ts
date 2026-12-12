import { buildMovements, buildPeriodReport, ledgerEntryText, LedgerEntry, paymentDrift, summarize } from './cash-ledger';

const R = (start: string, end: string) => ({ start, end });
const booking = (o: any = {}) => ({ id: 1, status: 'checked_out', payment_status: 'paid', total_amount: 1000, amount_paid: 1000, payment_method: 'cash', check_in: '2026-03-10T15:00:00Z', ...o });
const pay = (o: any = {}) => ({ id: 1, booking_id: 1, paid_at: '2026-03-10', amount: '1000.00', method: 'cash', ...o });
const src = (o: any = {}) => ({ bookings: [booking()], expenses: [], capital: [], payments: [pay()], cashMovements: [], ...o });
const T = '2026-12-11';

describe('cash ledger phase 2', () => {
  it('counts a payment once, on the day it was received (not on the check-in day)', () => {
    const s = src({ bookings: [booking({ check_in: '2026-03-10T15:00:00Z' })], payments: [pay({ paid_at: '2026-03-02', amount: '300' }), pay({ id: 2, paid_at: '2026-03-10', amount: '700' })] });
    const mar2 = summarize(buildMovements(s), R('2026-03-02', '2026-03-02'), T);
    const mar10 = summarize(buildMovements(s), R('2026-03-10', '2026-03-10'), T);
    expect(mar2.operatingResult).toBe(300);
    expect(mar10.operatingResult).toBe(700);
    expect(summarize(buildMovements(s), R('2026-01-01', '2026-12-31'), T).operatingResult).toBe(1000);
  });

  it('ignores every payment of a cancelled booking', () => {
    const s = src({ bookings: [booking({ status: 'cancelled' })] });
    expect(summarize(buildMovements(s), R('2026-01-01', '2026-12-31'), T).closing).toBe(0);
  });

  it('keeps refunds (negative payments) as negative income', () => {
    const s = src({ payments: [pay(), pay({ id: 2, amount: '-200', paid_at: '2026-03-12' })] });
    expect(summarize(buildMovements(s), R('2026-01-01', '2026-12-31'), T).operatingResult).toBe(800);
  });

  it('maps payment methods to accounts', () => {
    const s = src({ payments: [pay({ amount: '100', method: 'cash' }), pay({ id: 2, amount: '200', method: 'transfer' }), pay({ id: 3, amount: '300', method: 'credit_card' })] });
    const c = summarize(buildMovements(s), R('2026-01-01', '2026-12-31'), T);
    expect(c.flows.CASH.net).toBe(100);
    expect(c.flows.BANK.net).toBe(500);
  });

  it('a transfer moves money between accounts without touching income, expense or the total', () => {
    const s = src({ cashMovements: [{ id: 1, movement_date: '2026-03-20', type: 'TRANSFER_CASH_TO_BANK', account: null, amount: '400', derived: false }] });
    const c = summarize(buildMovements(s), R('2026-01-01', '2026-12-31'), T);
    expect(c.balances.CASH.closing).toBe(600);
    expect(c.balances.BANK.closing).toBe(400);
    expect(c.closing).toBe(1000);
    expect(c.operatingResult).toBe(1000);
    expect(c.hasLedgerEntries).toBe(true);
    expect(c.ledgerEntries).toEqual([expect.objectContaining({ kind: 'TRANSFER_CASH_TO_BANK', amount: 400, derived: false })]);
  });

  it('a bank-to-cash transfer goes the other way', () => {
    const s = src({ payments: [pay({ method: 'transfer' })], cashMovements: [{ id: 1, movement_date: '2026-03-20', type: 'TRANSFER_BANK_TO_CASH', amount: '250' }] });
    const c = summarize(buildMovements(s), R('2026-01-01', '2026-12-31'), T);
    expect(c.balances.BANK.closing).toBe(750);
    expect(c.balances.CASH.closing).toBe(250);
  });

  it('the adjustment is visible, non-operating and flagged derived', () => {
    const s = src({ cashMovements: [{ id: 5, movement_date: '2026-12-10', type: 'ADJUSTMENT', account: 'BANK', amount: '-250.75', derived: true, note: 'H012 DERIVED' }] });
    const c = summarize(buildMovements(s), R('2026-01-01', '2026-12-31'), T);
    expect(c.operatingResult).toBe(1000);
    expect(c.balances.BANK.adjustments).toBe(-250.75);
    expect(c.closing).toBeCloseTo(1000 - 250.75, 2);
    expect(c.ledgerEntries[0]).toEqual(expect.objectContaining({ kind: 'ADJUSTMENT', derived: true, account: 'BANK', amount: -250.75 }));
  });

  it('closing of a period equals the opening of the next, per account', () => {
    const s = src({ cashMovements: [{ id: 1, movement_date: '2026-03-20', type: 'TRANSFER_CASH_TO_BANK', amount: '400' }] });
    const m = buildMovements(s);
    const a = summarize(m, R('2026-03-01', '2026-03-15'), T), b = summarize(m, R('2026-03-16', '2026-03-31'), T);
    expect(b.balances.CASH.opening).toBe(a.balances.CASH.closing);
    expect(b.balances.BANK.opening).toBe(a.balances.BANK.closing);
  });

  it('falls back to the phase 1 booking rule when payments are not available', () => {
    const s = src({ payments: null, cashMovements: null, bookings: [booking({ amount_paid: 0, total_amount: 800 })] });
    const c = summarize(buildMovements(s), R('2026-01-01', '2026-12-31'), T);
    expect(c.operatingResult).toBe(800);
    expect(c.hasLedgerEntries).toBe(false);
  });

  it('keeps the tanda out of the operating result and income by method adds up', () => {
    const s = src({ capital: [{ id: 1, amount: '100000', description: 'Cobro de Tanda', injection_date: '2026-05-23' }] });
    const r = buildPeriodReport(s, R('2026-01-01', '2026-12-31'), T);
    expect(r.summary.operatingResult).toBe(1000);
    expect(r.incomeByMethod.cash).toBe(1000);
    expect(r.tandaPeriod.cobrado).toBe(100000);
  });

  it('flags advances of bookings dated after today', () => {
    const s = src({ bookings: [booking({ check_in: '2027-01-10T15:00:00Z' })], payments: [pay({ paid_at: '2026-12-01', amount: '300' })] });
    const c = summarize(buildMovements(s), R('2026-01-01', '2026-12-31'), T);
    expect(c.futureAdvances).toEqual({ amount: 300, count: 1 });
    expect(c.operatingResult).toBe(300);
  });

  describe('paymentDrift', () => {
    it('is empty when payments match amount_paid', () => {
      expect(paymentDrift([booking()], [pay()])).toEqual([]);
    });
    it('flags a booking whose payments differ from the collected amount', () => {
      const d = paymentDrift([booking()], [pay({ amount: '600' })]);
      expect(d).toEqual([{ bookingId: '1', expected: 1000, paymentsSum: 600, difference: -400 }]);
    });
    it('uses amount_paid when > 0 for paid bookings and ignores pending and cancelled ones', () => {
      const bs = [booking({ id: 1, amount_paid: 800 }), booking({ id: 2, payment_status: 'pending', amount_paid: 0 }), booking({ id: 3, status: 'cancelled' })];
      expect(paymentDrift(bs, [pay({ amount: '800' })])).toEqual([]);
    });
    it('flags a booking with collected money and no payments', () => {
      expect(paymentDrift([booking()], []).length).toBe(1);
    });
  });
});

describe('ledgerEntryText', () => {
  const base: LedgerEntry = { date: '2026-12-10', kind: 'ADJUSTMENT', account: 'BANK', amount: -12115.52, derived: true, note: 'H012 DERIVED: unexplained difference ...' };

  it('shows Spanish text for a derived adjustment and keeps the stored note as detail', () => {
    const t = ledgerEntryText(base);
    expect(t.text).toContain('Diferencia sin explicar');
    expect(t.text).toContain('2026-12-10');
    expect(t.detail).toBe(base.note);
  });

  it('translates derived transfers by direction', () => {
    expect(ledgerEntryText({ ...base, kind: 'TRANSFER_CASH_TO_BANK' }).text).toContain('de efectivo a banco');
    expect(ledgerEntryText({ ...base, kind: 'TRANSFER_BANK_TO_CASH' }).text).toContain('de banco a efectivo');
  });

  it('leaves notes typed by a person untouched', () => {
    expect(ledgerEntryText({ ...base, derived: false, note: 'Depósito del 5' })).toEqual({ text: 'Depósito del 5' });
    expect(ledgerEntryText({ ...base, derived: false, note: undefined }).text).toBeUndefined();
  });

  it('falls back to the stored note for a derived kind without a translation', () => {
    expect(ledgerEntryText({ ...base, kind: 'OPENING' })).toEqual({ text: base.note });
  });
});
