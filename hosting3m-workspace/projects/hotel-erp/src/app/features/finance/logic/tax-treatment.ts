/**
 * Tax treatment of prices: do the amounts the hotel stores INCLUDE IVA 16% and ISH 2%, or are taxes added on top?
 *
 * Today every price and total includes taxes. From 2027 prices move to "plus IVA" gradually, per company and date, so no new
 * code may hard-code the divisor 1.18. This is the single place to ask. It is a pure function: when the owner confirms the
 * rules (and an accountant approves them) the body reads a per-company, per-date setting; the callers do not change.
 *
 * NOT wired into existing calculations on purpose (fiscal behavior is the owner's decision). Existing dependents:
 * `hotel-kpis.ts` (TAX_DIVISOR), `reservation-manager` PDF (taxRate/ishRate) and `ui-pdf-export`. See
 * `docs/changes/2026-12-12_bank-cash-reconciliation.md`.
 */
export interface TaxTreatment {
  /** True when stored amounts already include IVA and ISH. */
  includesTax: boolean;
  ivaRate: number;
  ishRate: number;
  /** Divisor that turns a tax-included amount into a base amount (1 when taxes are not included). */
  divisor: number;
}

export const DEFAULT_IVA_RATE = 0.16;
export const DEFAULT_ISH_RATE = 0.02;

/** @param companyId Active company (from the session, never from user input). @param day Local day, YYYY-MM-DD. */
export function taxTreatmentFor(companyId: number | null | undefined, day: string): TaxTreatment {
  void companyId; void day; // every company and date is tax-included until a setting says otherwise
  return { includesTax: true, ivaRate: DEFAULT_IVA_RATE, ishRate: DEFAULT_ISH_RATE, divisor: 1 + DEFAULT_IVA_RATE + DEFAULT_ISH_RATE };
}

/** Base amount (before taxes) of a stored amount. */
export function baseAmount(amount: number, treatment: TaxTreatment): number {
  return treatment.includesTax ? amount / treatment.divisor : amount;
}
