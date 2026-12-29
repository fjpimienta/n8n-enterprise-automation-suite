/** Companies a feature is on for: `'ALL'`, or a list of `id_company`. An empty list turns it off for everybody. */
export type CompanyRollout = 'ALL' | readonly number[];

/** Fail-closed: anything that is not `'ALL'` or a list containing this company means "off". */
export function isCompanyInRollout(companies: CompanyRollout | null | undefined, idCompany: number | null | undefined): boolean {
  if (typeof idCompany !== 'number' || !Number.isSafeInteger(idCompany) || idCompany <= 0) return false;
  return companies === 'ALL' || (Array.isArray(companies) && companies.includes(idCompany));
}
