/**
 * "Por cobrar": rooms whose current stay (`checked_in`, today's departures included) still owes money.
 * Pure logic, no Angular and no dates (the rule depends on the booking status only), so the classic dashboard can reuse it.
 *
 * `amount_paid` is already net of refunds (payments minus refunds; `vw_booking_payment_drift` reports 0 rows for company 1),
 * so it is the only paid figure used here. Past check-outs are out of scope: they belong to reservations/finance.
 * Gateway numerics arrive as strings and are parsed explicitly.
 */

export interface StayLike {
  room_id?: unknown;
  status?: unknown;
  total_amount?: unknown;
  amount_paid?: unknown;
}

function toMoney(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : 0;
}

/**
 * Pending balance of one booking, in pesos rounded to cents. Never negative: an overpayment is 0 (no credit shown)
 * and a zero total (courtesy) is 0. Unreadable amounts count as 0, so a malformed row never invents a debt.
 */
export function bookingBalance(total: unknown, paid: unknown): number {
  const t = toMoney(total);
  if (t <= 0) return 0;
  const cents = Math.round((t - toMoney(paid)) * 100);
  return cents > 0 ? cents / 100 : 0;
}

/**
 * Debt per room id, only for rooms whose current `checked_in` stay owes money. When a room has more than one
 * `checked_in` row the first one wins, like `roomsWithStatus` does.
 */
export function balanceByRoom(reservations: readonly StayLike[], options: { includeDeparted?: boolean } = {}): Map<number, number> {
  const seen = new Set<number>();
  const out = new Map<number, number>();
  for (const res of reservations) {
    if (!res || typeof res !== 'object') continue;
    const status = typeof res.status === 'string' ? res.status.toLowerCase().trim() : '';
    if (options.includeDeparted && status === 'checked_out') {
      // A guest who left owing money (ADMIN-authorised check-out): the debt stays on the room's "Por cobrar" until paid.
      const roomId = Number(res.room_id);
      const due = bookingBalance(res.total_amount, res.amount_paid);
      if (Number.isFinite(roomId) && roomId > 0 && due > 0) out.set(roomId, Math.round(((out.get(roomId) ?? 0) + due) * 100) / 100);
      continue;
    }
    if (status !== 'checked_in') continue;
    const roomId = Number(res.room_id);
    if (!Number.isFinite(roomId) || roomId <= 0 || seen.has(roomId)) continue;
    seen.add(roomId);
    const due = bookingBalance(res.total_amount, res.amount_paid);
    if (due > 0) out.set(roomId, Math.round(((out.get(roomId) ?? 0) + due) * 100) / 100);
  }
  return out;
}

/** Copy of the rooms with `balanceDue` set from the map (0 when the room owes nothing). */
export function withBalances<T extends { id: number }>(rooms: readonly T[], balances: ReadonlyMap<number, number>): (T & { balanceDue: number })[] {
  return rooms.map(r => ({ ...r, balanceDue: balances.get(r.id) ?? 0 }));
}

/** Sum of the rooms' pending balances, rounded to cents. */
export function totalBalanceDue(rooms: readonly { balanceDue?: number }[]): number {
  return Math.round(rooms.reduce((sum, r) => sum + (r.balanceDue ?? 0) * 100, 0)) / 100;
}

/** Same money format as the rest of the app (es-MX, MXN). */
export function formatMoney(n: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);
}

/** Card hint, e.g. "$1,200.00 por cobrar". */
export function receivableHint(total: number): string {
  return `${formatMoney(total)} por cobrar`;
}
