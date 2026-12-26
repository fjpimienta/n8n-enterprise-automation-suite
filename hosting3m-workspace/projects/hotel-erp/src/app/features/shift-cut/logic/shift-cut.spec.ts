import { buildRequest, checkCount, cutStamp, differenceKind, differenceOf, OpenShift, readCuts, readOpenShift } from './shift-cut';

const openRow = {
  id_company: 1, previous_id: 7, opened_at: '2026-12-26T14:00:00Z', opening_cash: '500.00', cash_in: '1049.50', cash_in_count: 3, cash_out: '120.00', cash_out_count: 1,
  cancelled_cash: '0.00', late_cash: '0.00', expected_cash: '1429.50',
};
const shift = readOpenShift([openRow], 1) as OpenShift;

describe('shift cut logic', () => {
  it('reads the open shift, with numerics as text', () => {
    expect(shift).toMatchObject({ previousId: 7, opening: 500, cashIn: 1049.5, cashInCount: 3, cashOut: 120, expected: 1429.5 });
    expect(readOpenShift([{ ...openRow, previous_id: null, expected_cash: null }], 1)).toMatchObject({ previousId: null, expected: null });
  });

  it('fails closed on another company, an empty answer or a missing amount', () => {
    expect(readOpenShift([openRow], 2)).toBeNull();
    expect(readOpenShift([{}], 1)).toBeNull();
    expect(readOpenShift([openRow, openRow], 1)).toBeNull();
    expect(() => readOpenShift([{ ...openRow, cash_in: undefined }], 1)).toThrow();
  });

  it('reads the history newest first and refuses a row of another company', () => {
    const row = { ...openRow, id: '8', counted_cash: '1400.00', difference: '-29.50', withdrawn_cash: '900.00', left_cash: '500.00', note: 'cambio', closed_by: 'a@example.test', created_at: '2026-12-26T22:00:00Z' };
    expect(readCuts([row, { ...row, id: '12' }], 1)?.map(c => c.id)).toEqual([12, 8]);
    expect(readCuts([row], 1)?.[0]).toMatchObject({ counted: 1400, difference: -29.5, left: 500 });
    expect(readCuts([{}], 1)).toEqual([]);
    expect(readCuts([row, { ...row, id: 9, id_company: 2 }], 1)).toBeNull();
  });

  it('asks for the count and never takes an empty field as zero', () => {
    expect(checkCount('', '')).toMatchObject({ ok: false });
    expect(checkCount(null, 0)).toMatchObject({ ok: false });
    expect(checkCount(-1, 0)).toMatchObject({ ok: false });
    expect(checkCount(100, 101)).toMatchObject({ ok: false });
    expect(checkCount(0, '')).toEqual({ ok: true, counted: 0, withdrawn: 0 });
    expect(checkCount('1400.505', '900')).toEqual({ ok: true, counted: 1400.51, withdrawn: 900 });
  });

  it('computes the difference in cents', () => {
    expect(differenceOf(shift, 1429.5)).toBe(0);
    expect(differenceOf({ ...shift, expected: 0.3 }, 0.1)).toBe(-0.2);
    expect(differenceOf({ ...shift, expected: null }, 800)).toBe(0);
    expect([0, -1, 1].map(differenceKind)).toEqual(['even', 'short', 'over']);
  });

  it('needs a note only when there is a difference, and sends the amounts that were shown', () => {
    expect(buildRequest(shift, 1400, 0, ' abc ')).toMatchObject({ ok: false });
    expect(buildRequest(shift, 1400, 900, ' faltó cambio ')).toEqual({ ok: true, request: { previous_id: 7, expected_cash: 1429.5, counted_cash: 1400, withdrawn_cash: 900, note: 'faltó cambio' } });
    expect(buildRequest(shift, 1429.5, 0, '')).toMatchObject({ ok: true, request: { note: null } });
    expect(buildRequest({ ...shift, previousId: null, expected: null }, 800, 0, '')).toMatchObject({ ok: true, request: { previous_id: null, expected_cash: null } });
  });

  it('shows Mexico City time', () => {
    expect(cutStamp('2026-12-27T02:30:00Z')).toContain('26 dic 2026');
    expect(cutStamp(null)).toBe('');
  });
});
