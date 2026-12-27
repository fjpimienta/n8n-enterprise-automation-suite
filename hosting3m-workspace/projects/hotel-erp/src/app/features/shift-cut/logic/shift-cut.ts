/** Cash count at the end of a shift (migration H017). The database computes every amount; this file only reads, validates the form and words the result. */

/** The shift that is open now (gateway model `hotel_shift_open`). `expected` is null until the first cut exists. */
export interface OpenShift {
  previousId: number | null;
  openedAt: string | null;
  opening: number;
  cashIn: number;
  cashInCount: number;
  cashOut: number;
  cashOutCount: number;
  cancelled: number;
  late: number;
  expected: number | null;
}

/** One saved cut (gateway model `hotel_shift_cuts`). */
export interface ShiftCut extends OpenShift {
  id: number;
  expected: number;
  counted: number;
  difference: number;
  withdrawn: number;
  left: number;
  note: string;
  closedBy: string;
  createdAt: string;
}

export interface CutRequest {
  previous_id: number | null;
  expected_cash: number | null;
  counted_cash: number;
  withdrawn_cash: number;
  note: string | null;
}

export const MIN_NOTE = 5;
export const MAX_NOTE = 300;

const cents = (n: number): number => Math.round(n * 100) / 100;
/** Gateway numerics arrive as text; an unreadable amount must never become a zero. */
function amount(row: any, key: string): number {
  const n = row?.[key] === null || row?.[key] === undefined || row?.[key] === '' ? NaN : Number(row[key]);
  if (!Number.isFinite(n)) throw new Error(`Corte de caja: falta ${key}`);
  return cents(n);
}
const optional = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : cents(Number(v)));

function toShift(row: any): OpenShift {
  return {
    previousId: optional(row.previous_id),
    openedAt: row.opened_at ?? null,
    opening: amount(row, 'opening_cash'),
    cashIn: amount(row, 'cash_in'),
    cashInCount: amount(row, 'cash_in_count'),
    cashOut: amount(row, 'cash_out'),
    cashOutCount: amount(row, 'cash_out_count'),
    cancelled: amount(row, 'cancelled_cash'),
    late: amount(row, 'late_cash'),
    expected: optional(row.expected_cash),
  };
}

const sameCompany = (row: any, company: number): boolean => Number(row?.id_company) === company;

/** The open shift, or null when the answer is not exactly one row of the active company (fail closed). */
export function readOpenShift(rows: unknown, company: number): OpenShift | null {
  const list = Array.isArray(rows) ? rows : [];
  return list.length === 1 && sameCompany(list[0], company) ? toShift(list[0]) : null;
}

/** Saved cuts, newest first; null when any row belongs to another company. An empty table comes as `[{}]`. */
export function readCuts(rows: unknown, company: number): ShiftCut[] | null {
  const list = (Array.isArray(rows) ? rows : []).filter((r: any) => Number(r?.id) > 0);
  if (!list.every(r => sameCompany(r, company))) return null;
  return list.map((r: any) => ({
    ...toShift(r),
    id: Number(r.id),
    expected: amount(r, 'expected_cash'),
    counted: amount(r, 'counted_cash'),
    difference: amount(r, 'difference'),
    withdrawn: amount(r, 'withdrawn_cash'),
    left: amount(r, 'left_cash'),
    note: String(r.note ?? ''),
    closedBy: String(r.closed_by ?? ''),
    createdAt: String(r.created_at ?? ''),
  })).sort((a, b) => b.id - a.id);
}

/** Amount typed in a number field: null when it is empty, negative or not a number. */
export function typedAmount(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? cents(n) : null;
}

export type CountCheck = { ok: true; counted: number; withdrawn: number } | { ok: false; message: string };

/** First step of the form: what was counted and what leaves the drawer. An empty withdrawal is zero; an empty count is not. */
export function checkCount(counted: unknown, withdrawn: unknown): CountCheck {
  const c = typedAmount(counted);
  if (c === null) return { ok: false, message: 'Escribe el efectivo que contaste. Si no hay, escribe 0.' };
  const empty = withdrawn === null || withdrawn === undefined || String(withdrawn).trim() === '';
  const w = empty ? 0 : typedAmount(withdrawn);
  if (w === null) return { ok: false, message: 'El efectivo que se retira no es válido.' };
  if (w > c) return { ok: false, message: 'No se puede retirar más de lo que contaste.' };
  return { ok: true, counted: c, withdrawn: w };
}

/** Counted minus expected; the first cut has nothing to compare with. */
export function differenceOf(shift: OpenShift, counted: number): number {
  return shift.expected === null ? 0 : cents(counted - shift.expected);
}

export type DifferenceKind = 'even' | 'short' | 'over';
export function differenceKind(difference: number): DifferenceKind {
  return difference === 0 ? 'even' : difference < 0 ? 'short' : 'over';
}

export type RequestCheck = { ok: true; request: CutRequest } | { ok: false; message: string };

/** The cut to save. It carries the amounts that were on screen, so the database refuses it when they are no longer current. */
export function buildRequest(shift: OpenShift, counted: number, withdrawn: number, note: string): RequestCheck {
  const text = note.trim();
  if (differenceOf(shift, counted) !== 0 && text.length < MIN_NOTE) {
    return { ok: false, message: `Hay una diferencia: escribe una nota que la explique (mínimo ${MIN_NOTE} caracteres).` };
  }
  return {
    ok: true,
    request: { previous_id: shift.previousId, expected_cash: shift.expected, counted_cash: counted, withdrawn_cash: withdrawn, note: text.slice(0, MAX_NOTE) || null },
  };
}

/** Date and time in Mexico City. */
export function cutStamp(value: string | null): string {
  const d = new Date(String(value ?? '').replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short' });
}
