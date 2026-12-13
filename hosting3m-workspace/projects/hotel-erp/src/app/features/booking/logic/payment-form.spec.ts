import { describe, expect, it } from 'vitest';
import { PAYMENT_METHOD_OPTIONS, hasTenant, isKnownMethod, methodLabel, parseAmount, pendingBalance, validatePayment } from './payment-form';

const base = { amount: '100', balance: 500, method: 'cash', tenantId: 1 };

describe('parseAmount', () => {
  it('reads plain, formatted and numeric values', () => {
    expect(parseAmount('250')).toBe(250);
    expect(parseAmount(' $1,250.50 ')).toBe(1250.5);
    expect(parseAmount(10.456)).toBe(10.46);
  });
  it('rejects unreadable text', () => {
    for (const v of ['', 'abc', '-5', '1e3', '1.2.3', null, undefined, NaN]) expect(parseAmount(v)).toBeNaN();
  });
});

describe('validatePayment', () => {
  it('accepts a valid payment', () => expect(validatePayment(base)).toEqual({ ok: true, value: { amount: 100, method: 'cash' } }));
  it('accepts the full balance', () => expect(validatePayment({ ...base, amount: '500' }).ok).toBe(true));
  it('rejects zero, negative and unreadable amounts', () => {
    for (const amount of ['0', '-1', '', 'x']) expect(validatePayment({ ...base, amount }).ok).toBe(false);
  });
  it('rejects more than the balance', () => expect(validatePayment({ ...base, amount: '500.01' })).toMatchObject({ ok: false }));
  it('rejects when there is no balance', () => expect(validatePayment({ ...base, balance: 0 }).ok).toBe(false));
  it('rejects an unknown or missing method instead of defaulting to cash', () => {
    for (const method of ['', undefined, 'bitcoin', 'Efectivo']) expect(validatePayment({ ...base, method }).ok).toBe(false);
  });
  it('is fail-closed without tenant', () => {
    for (const tenantId of [null, undefined, '', 0, 'x']) expect(validatePayment({ ...base, tenantId }).ok).toBe(false);
  });
  it('keeps each method value as is', () => {
    for (const o of PAYMENT_METHOD_OPTIONS) expect(validatePayment({ ...base, method: o.value })).toMatchObject({ ok: true, value: { method: o.value } });
  });
});

describe('helpers', () => {
  it('maps methods to the ledger values and labels', () => {
    expect(PAYMENT_METHOD_OPTIONS.map(o => o.value)).toEqual(['cash', 'credit_card', 'transfer']);
    expect(methodLabel('credit_card')).toBe('Tarjeta');
    expect(methodLabel('transfer')).toBe('Transferencia');
    expect(methodLabel(null)).toBe('Efectivo');
    expect(isKnownMethod('cash')).toBe(true);
    expect(isKnownMethod('x')).toBe(false);
  });
  it('computes the balance from gateway strings', () => expect(pendingBalance('1700.00', '1350.00')).toBe(350));
  it('hasTenant', () => { expect(hasTenant('1')).toBe(true); expect(hasTenant(0)).toBe(false); });
});
