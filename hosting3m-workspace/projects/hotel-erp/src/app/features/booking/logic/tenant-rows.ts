/**
 * Fail-closed tenant filter for rows the gateway returns. The gateway already scopes by the token; the screen refuses to
 * show (or act on) any row that does not carry the ACTIVE company. A missing `id_company` is refused too.
 */
/** True when the session has a usable active company (a positive number). */
export function hasActiveTenant(tenant: unknown): boolean {
  const n = Number(tenant);
  return tenant !== null && tenant !== undefined && tenant !== '' && Number.isFinite(n) && n > 0;
}

export function inTenant(row: unknown, activeTenant: unknown): boolean {
  const active = Number(activeTenant);
  if (!Number.isFinite(active) || active <= 0) return false;
  if (!row || typeof row !== 'object') return false;
  const company = (row as Record<string, unknown>)['id_company'];
  if (company === null || company === undefined || company === '') return false;
  return Number(company) === active;
}

/** Rows of the active company only (see `inTenant`). Returns an empty list when the tenant is unknown. */
export function onlyTenant<T>(rows: readonly T[], activeTenant: unknown): T[] {
  return rows.filter(r => inTenant(r, activeTenant));
}
