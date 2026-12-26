/**
 * Gateway errors reach the browser as HTTP 200 with `error: true` (suite-wide Silent Error Shield).
 * `GatewayError` carries the SAFE, user-facing Spanish message the gateway produced, so forms can show it
 * instead of a success notice. It never carries SQL text or database internals.
 */
export class GatewayError extends Error {
  constructor(message: string, readonly code?: string, readonly closedThrough?: string) {
    super(message);
    this.name = 'GatewayError';
  }
}

const SQL_LEAK = /(\b(insert|update|delete|select)\b[\s\S]*\b(into|from|set|where)\b|failed query|\$\d+\b|hotel_set_actor)/i;
const CLOSED_THROUGH = /closed through (\d{4}-\d{2}-\d{2})/i;

/** dd/mm/yyyy from an ISO day. */
export function formatDay(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function periodClosedMessage(closedThrough: string): string {
  return `El periodo hasta ${formatDay(closedThrough)} está cerrado. Reabre el mes para modificar.`;
}

/**
 * Safe message for a gateway answer. Prefers the explicit code/date the gateway sends; also understands the raw
 * `PERIOD_CLOSED: ... closed through YYYY-MM-DD` text of an older gateway, and never passes anything that looks like SQL.
 */
export function gatewayMessage(res: any, fallback: string): { message: string; code?: string; closedThrough?: string } {
  const raw = typeof res?.message === 'string' ? res.message : '';
  const code: string | undefined = typeof res?.code === 'string' ? res.code : (/^PERIOD_[A-Z_]+/.exec(raw)?.[0]);
  const closedThrough: string | undefined = (typeof res?.closed_through === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(res.closed_through))
    ? res.closed_through : CLOSED_THROUGH.exec(raw)?.[1];
  if (code === 'PERIOD_CLOSED' && closedThrough) return { message: periodClosedMessage(closedThrough), code, closedThrough };
  if (raw && raw.length <= 200 && !SQL_LEAK.test(raw) && !/^PERIOD_[A-Z_]+:/.test(raw)) return { message: raw, code, closedThrough };
  return { message: fallback, code, closedThrough };
}

/** Throws a GatewayError when the answer carries `error: true`; otherwise returns. */
export function throwIfGatewayError(res: any, fallback: string): void {
  if (!res?.error) return;
  const { message, code, closedThrough } = gatewayMessage(res, fallback);
  throw new GatewayError(message, code, closedThrough);
}

/** For writes: also treats an empty answer as a failure, because a failed gateway run answers HTTP 200 with no body. */
export function assertWritten(res: any, fallback: string): void {
  if (res === null || res === undefined || res === '') throw new GatewayError(fallback);
  throwIfGatewayError(res, fallback);
}

/**
 * Rows of a list read. An empty body, `error: true` or an answer without a list is a failure, never "there are no records":
 * an empty table comes as `[{}]`, whose marker row (no id) is dropped here.
 */
export function readRows<T = any>(res: any, fallback: string): T[] {
  assertWritten(res, fallback);
  const rows = Array.isArray(res) ? res : res.data;
  if (!Array.isArray(rows)) throw new GatewayError(fallback);
  return rows.filter(row => Number(row?.id) > 0);
}

/** Text for an alert: the safe gateway message when there is one, else the given fallback. */
export function friendlyError(error: unknown, fallback: string): string {
  return error instanceof GatewayError ? error.message : fallback;
}
