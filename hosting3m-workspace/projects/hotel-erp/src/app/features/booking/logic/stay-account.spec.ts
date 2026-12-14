import { DEBT_DENIED_TEXT, checkinSummary, checkoutTimeLabel, decideCheckout, stayAccount } from './stay-account';

describe('stayAccount', () => {
  it('parses gateway strings', () => {
    expect(stayAccount({ total_amount: '1700.00', amount_paid: '500' })).toEqual({ total: 1700, paid: 500, balance: 1200, status: 'partial' });
  });
  it('classifies paid, pending and courtesy', () => {
    expect(stayAccount({ total_amount: 900, amount_paid: 900 }).status).toBe('paid');
    expect(stayAccount({ total_amount: 900, amount_paid: 0 }).status).toBe('pending');
    expect(stayAccount({ total_amount: 0, amount_paid: 0 }).status).toBe('courtesy');
    expect(stayAccount(null).balance).toBe(0);
  });
  it('never shows a negative balance', () => expect(stayAccount({ total_amount: 100, amount_paid: 150 }).balance).toBe(0));
});

describe('decideCheckout', () => {
  const base = { balance: 800, mode: null, method: 'cash', canLeaveWithDebt: false, tenantId: 1 } as const;
  it('needs no decision when nothing is owed', () => expect(decideCheckout({ ...base, balance: 0 })).toEqual({ ok: true, collect: null, debt: 0 }));
  it('requires a choice when money is owed', () => expect(decideCheckout(base).ok).toBe(false));
  it('collect takes the whole balance with a known method', () => {
    expect(decideCheckout({ ...base, mode: 'collect' })).toEqual({ ok: true, collect: { amount: 800, method: 'cash' }, debt: 0 });
    expect(decideCheckout({ ...base, mode: 'collect', method: 'bitcoin' }).ok).toBe(false);
  });
  it('leaving with debt is ADMIN only', () => {
    expect(decideCheckout({ ...base, mode: 'debt' })).toEqual({ ok: false, error: DEBT_DENIED_TEXT });
    expect(decideCheckout({ ...base, mode: 'debt', canLeaveWithDebt: true })).toEqual({ ok: true, collect: null, debt: 800 });
  });
  it('fails closed without an active company', () => expect(decideCheckout({ ...base, balance: 0, tenantId: null }).ok).toBe(false));
});

describe('checkinSummary', () => {
  it('collects only the increase over what was already paid', () => {
    expect(checkinSummary(1000, 600, 200)).toEqual({ total: 1000, paidAfter: 600, balance: 400, collectNow: 400 });
    expect(checkinSummary(1000, 200, 200).collectNow).toBe(0);
    expect(checkinSummary('1000', 0, undefined)).toMatchObject({ balance: 1000, collectNow: 0 });
  });
});

describe('checkoutTimeLabel', () => {
  it('uses 12:00 for date-only values', () => {
    expect(checkoutTimeLabel('2026-12-14')).toBe('12:00');
    expect(checkoutTimeLabel('2026-12-14T00:00:00.000Z')).toBe('12:00');
    expect(checkoutTimeLabel('2026-12-14 00:00:00')).toBe('12:00');
  });
  it('shows the real time in Mexico City', () => {
    expect(checkoutTimeLabel('2026-12-14T18:30:00Z')).toBe('12:30'); // UTC-6
  });
  it('is empty when unreadable', () => { expect(checkoutTimeLabel('')).toBe(''); expect(checkoutTimeLabel('nope')).toBe(''); });
});

describe('stayAccount and checkinSummary use the one balance rule', () => {
  it('a paid reservation with amount_paid < total owes nothing, so the check-out collects nothing', () => {
    const a = stayAccount({ payment_status: 'paid', status: 'checked_in', total_amount: '1000', amount_paid: '300' });
    expect(a).toMatchObject({ total: 1000, paid: 300, balance: 0, status: 'paid' });
    expect(decideCheckout({ balance: a.balance, mode: null, method: null, canLeaveWithDebt: false, tenantId: 1 })).toEqual({ ok: true, collect: null, debt: 0 });
  });
  it('cancelled owes nothing; partial and pending keep their balance', () => {
    expect(stayAccount({ status: 'cancelled', total_amount: 500, amount_paid: 0 }).balance).toBe(0);
    expect(stayAccount({ payment_status: 'partial', total_amount: 1000, amount_paid: 400 })).toMatchObject({ balance: 600, status: 'partial' });
    expect(stayAccount({ payment_status: 'pending', total_amount: 1000, amount_paid: 0 })).toMatchObject({ balance: 1000, status: 'pending' });
  });
  it('check-in of an already paid reservation collects nothing and shows no balance', () => {
    expect(checkinSummary(1000, 1000, 300, true)).toEqual({ total: 1000, paidAfter: 1000, balance: 0, collectNow: 0 });
    expect(checkinSummary(1000, 1000, 300)).toMatchObject({ balance: 0, collectNow: 700 }); // not marked paid: unchanged
  });
});
