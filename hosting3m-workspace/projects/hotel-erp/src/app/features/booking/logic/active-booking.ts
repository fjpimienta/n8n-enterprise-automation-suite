import { inTenant } from './tenant-rows';
import { bookingDay } from '../../finance/logic/cash-ledger';

/** Row of the gateway with a real id (the gateway answers `[{}]` for an empty collection). */
function real(rows: unknown): Record<string, unknown>[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && Number((r as Record<string, unknown>)['id']) > 0);
}

const statusOf = (r: Record<string, unknown>) => String(r['status'] ?? '').toLowerCase().trim();

/**
 * The current stay of a room: its `checked_in` booking of the active company, or null. There is NO fallback to
 * "the first row": a retry must never pick another booking (a future reservation, a past stay). When the gateway
 * lists several `checked_in` rows the first wins, like the panel does (`roomsWithStatus`).
 */
export function pickActiveStay<T>(rows: readonly T[] | null | undefined, activeTenant: unknown): T | null {
  const found = real(rows).find(r => statusOf(r) === 'checked_in' && inTenant(r, activeTenant));
  return (found as T | undefined) ?? null;
}

/**
 * A stay that was already marked `checked_out` today whose room may not have been released (the previous check-out
 * failed halfway). Only used to finish the release of an occupied room that has no `checked_in` booking.
 * `today` is a local calendar day (YYYY-MM-DD). The most recent id wins.
 */
export function pickReleasableStay<T>(rows: readonly T[] | null | undefined, activeTenant: unknown, today: string): T | null {
  const list = real(rows)
    .filter(r => statusOf(r) === 'checked_out' && bookingDay(r['check_out']) === today && inTenant(r, activeTenant))
    .sort((a, b) => Number(b['id']) - Number(a['id']));
  return (list[0] as T | undefined) ?? null;
}
