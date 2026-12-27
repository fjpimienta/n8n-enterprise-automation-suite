import { addDays, todayInMexico } from '@features/finance/logic/cash-ledger';

/** One row of hotel_audit_log (migration H013), as the gateway returns it. */
export interface AuditEntry {
  id: number | string;
  id_company: number | string;
  table_name: string;
  record_id: string;
  action: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  changed_fields: string[] | null;
  actor_email: string;
  actor_role: string | null;
  actor_source: 'GATEWAY' | 'DB' | string;
  occurred_at: string;
}

export interface AuditFilters {
  table: string;      // '' = every audited table
  from: string;       // YYYY-MM-DD (Mexico City day), '' = open
  to: string;         // YYYY-MM-DD (Mexico City day), '' = open
  bookingId: string;  // '' = any booking
  actor: string;      // case-insensitive text
}

export const EMPTY_FILTERS: AuditFilters = { table: '', from: '', to: '', bookingId: '', actor: '' };

export const AUDIT_TABLES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'hotel_booking_payments', label: 'Cobros' },
  { value: 'hotel_cash_movements', label: 'Movimientos de caja' },
  { value: 'hotel_expenses', label: 'Gastos' },
  { value: 'hotel_bookings', label: 'Reservas (campos de pago)' },
  { value: 'hotel_period_closes', label: 'Cierre de periodo' },
];

const ACTION_LABELS: Record<string, string> = {
  INSERT: 'Alta', UPDATE: 'Cambio', DELETE: 'Baja', PERIOD_CLOSE: 'Cierre de periodo', PERIOD_REOPEN: 'Reapertura de periodo',
};

const FIELD_LABELS: Record<string, string> = {
  amount: 'Monto', method: 'Método', paid_at: 'Fecha de cobro', booking_id: 'Reserva', movement_date: 'Fecha', type: 'Tipo', account: 'Cuenta', note: 'Nota',
  description: 'Descripción', category: 'Categoría', expense_date: 'Fecha del gasto', status: 'Estado', payment_status: 'Estado de pago',
  amount_paid: 'Pagado', total_amount: 'Total', payment_method: 'Método de pago', closed_through: 'Cerrado hasta',
  reason: 'Motivo', corrected_total: 'Total cobrado correcto',
};

export const tableLabel = (t: string): string => AUDIT_TABLES.find(x => x.value === t)?.label ?? t;
export const actionLabel = (a: string): string => ACTION_LABELS[a] ?? a;
export const fieldLabel = (f: string): string => FIELD_LABELS[f] ?? f;

/** Rows come back as `[{}]` when empty: keep only real entries. */
export function realEntries(rows: unknown): AuditEntry[] {
  return (Array.isArray(rows) ? rows : []).filter((r: any) => r && r.id !== undefined && r.id !== null) as AuditEntry[];
}

/**
 * Fail-closed tenant guard. The gateway already scopes the log to the company of the token; the
 * screen refuses to show anything if the answer mixes companies.
 */
export function singleCompanyOrNull(entries: AuditEntry[]): boolean {
  return new Set(entries.map(e => String(e.id_company))).size <= 1 && entries.every(e => e.id_company !== null && e.id_company !== undefined && e.id_company !== '');
}

/** Mexico City day (YYYY-MM-DD) of a timestamp, or '' when it can not be read. */
export function entryDay(occurredAt: unknown): string {
  const d = new Date(String(occurredAt ?? '').replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '' : todayInMexico(d);
}

/** Booking an entry belongs to: the booking itself, or the booking of a payment. */
export function entryBookingId(e: AuditEntry): string {
  if (e.table_name === 'hotel_bookings') return String(e.record_id);
  if (e.table_name === 'hotel_booking_payments') {
    const v = (e.new_values ?? e.old_values) as Record<string, unknown> | null;
    return v?.['booking_id'] === undefined || v?.['booking_id'] === null ? '' : String(v['booking_id']);
  }
  return '';
}

export function filterEntries(entries: AuditEntry[], f: AuditFilters): AuditEntry[] {
  const actor = f.actor.trim().toLowerCase();
  const booking = f.bookingId.trim();
  return entries.filter(e => {
    if (f.table && e.table_name !== f.table) return false;
    const day = entryDay(e.occurred_at);
    if (f.from && (!day || day < f.from)) return false;
    if (f.to && (!day || day > f.to)) return false;
    if (booking && entryBookingId(e) !== booking) return false;
    if (actor && !String(e.actor_email ?? '').toLowerCase().includes(actor)) return false;
    return true;
  });
}

/**
 * Server-side date window. The gateway compares `occurred_at::date` in the database time zone (UTC), so the
 * window is widened by one day on each side and the exact Mexico City day is applied by `filterEntries`.
 */
export function serverWindow(f: AuditFilters): { _gte?: string; _lte?: string } {
  const w: { _gte?: string; _lte?: string } = {};
  if (f.from) w._gte = addDays(f.from, -1);
  if (f.to) w._lte = addDays(f.to, 1);
  return w;
}

export interface AuditChange { field: string; label: string; before: string; after: string }

const show = (v: unknown): string => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Field-by-field view of an entry. INSERT lists the new values, DELETE the old ones, UPDATE only what changed. */
export function entryChanges(e: AuditEntry): AuditChange[] {
  const oldV = e.old_values ?? {};
  const newV = e.new_values ?? {};
  const fields = e.action === 'UPDATE'
    ? (e.changed_fields?.length ? e.changed_fields : Object.keys({ ...oldV, ...newV }))
    : Object.keys(e.action === 'DELETE' ? oldV : newV);
  return fields
    .filter(f => !/^(id|id_company|created_at)$/.test(f))
    .map(f => ({ field: f, label: fieldLabel(f), before: show(oldV[f]), after: show(newV[f]) }));
}

export const isDirectDb = (e: AuditEntry): boolean => e.actor_source === 'DB';
