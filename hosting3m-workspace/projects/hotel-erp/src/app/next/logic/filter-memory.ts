import { RACK_FILTERS, RackFilter } from './room-view';

/** Filter shown on first load (and whenever nothing valid is remembered): the rooms staff can use right now. */
export const DEFAULT_FILTER: RackFilter = 'available';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function positiveInt(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Storage key scoped by user AND company. Fail-closed: when either id is missing or not a positive integer the
 * tenant context is ambiguous, so there is no key and nothing is read or written (never a shared fallback key).
 */
export function filterStorageKey(userId: unknown, companyId: unknown): string | null {
  const user = positiveInt(userId);
  const company = positiveInt(companyId);
  return user === null || company === null ? null : `hotel-erp:rack-filter:${company}:${user}`;
}

function isRackFilter(value: unknown): value is RackFilter {
  return RACK_FILTERS.some(f => f.value === value);
}

/** Last filter used by this user in this company, or the default when unknown, invalid or unreadable. */
export function loadFilter(storage: StorageLike | null, userId: unknown, companyId: unknown): RackFilter {
  const key = filterStorageKey(userId, companyId);
  if (!storage || key === null) return DEFAULT_FILTER;
  try {
    const stored = storage.getItem(key);
    return isRackFilter(stored) ? stored : DEFAULT_FILTER;
  } catch {
    return DEFAULT_FILTER;
  }
}

/** Returns true when the filter was stored; false when the tenant context is ambiguous or storage failed. */
export function saveFilter(storage: StorageLike | null, userId: unknown, companyId: unknown, filter: RackFilter): boolean {
  const key = filterStorageKey(userId, companyId);
  if (!storage || key === null || !isRackFilter(filter)) return false;
  try {
    storage.setItem(key, filter);
    return true;
  } catch {
    return false;
  }
}
