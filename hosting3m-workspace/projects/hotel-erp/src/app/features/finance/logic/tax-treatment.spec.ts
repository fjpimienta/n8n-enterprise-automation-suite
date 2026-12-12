import { baseAmount, taxTreatmentFor } from './tax-treatment';

describe('taxTreatmentFor', () => {
  it('keeps today\'s behavior: prices include IVA 16% and ISH 2% for any company and date', () => {
    for (const [c, d] of [[1, '2026-12-12'], [1, '2027-06-01'], [2, '2030-01-01'], [null, '2027-01-01']] as const) {
      expect(taxTreatmentFor(c, d)).toEqual({ includesTax: true, ivaRate: 0.16, ishRate: 0.02, divisor: 1.18 });
    }
  });
  it('turns a tax-included amount into its base, and leaves a plus-IVA amount alone', () => {
    expect(baseAmount(118, taxTreatmentFor(1, '2027-01-01'))).toBeCloseTo(100, 6);
    expect(baseAmount(100, { includesTax: false, ivaRate: 0.16, ishRate: 0.02, divisor: 1 })).toBe(100);
  });
});
