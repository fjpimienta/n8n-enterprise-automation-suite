import {
  ACCOUNTING_START, Account, buildMovements, CashSummary, DateRange, LedgerSource, plainDay, summarize, todayInMexico
} from '@features/finance/logic/cash-ledger';

/**
 * Bank vs cash reconciliation from the tracking start date. There is NO link to the real bank: BANK is derived from what the
 * system captures (payments by transfer/deposit/card, corporate-card expenses, deposits and withdrawals). Pure functions only:
 * the screen wraps them in Computed Signals. Dates are plain 'YYYY-MM-DD' strings, never `toISOString()`.
 * Tax treatment is NOT involved: balances are real money, not tax bases.
 */

export type PaymentMethod = 'cash' | 'transfer' | 'credit_card';
export type TransferKind = 'TRANSFER_CASH_TO_BANK' | 'TRANSFER_BANK_TO_CASH';
export type Tracked = 'BANK' | 'CASH';
export const TRACKED_ACCOUNTS: readonly Tracked[] = ['BANK', 'CASH'];

export const METHOD_LABELS: Record<PaymentMethod, string> = { cash: 'Efectivo', transfer: 'Transferencia o depósito', credit_card: 'Tarjeta' };
export const MIN_REASON = 5;
export const MAX_REASON = 300;
export const MAX_AMOUNT = 100_000_000;

const norm = (v: unknown): string => String(v ?? '').trim().toLowerCase();
const stripAccents = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const cents = (n: number): number => Math.round(n * 100);

/** A deposit is a payment that goes to the bank: same as a transfer. Anything unknown is returned as typed (it shows as unmapped). */
export function canonicalMethod(method: unknown): string {
  const m = stripAccents(norm(method));
  if (m === 'deposit' || m === 'deposito') return 'transfer';
  return m;
}

export const isPaymentMethod = (m: unknown): m is PaymentMethod => m === 'cash' || m === 'transfer' || m === 'credit_card';

/* ------------------------------------------------------------------ */
/* Tracking start (from hotel_cash_tracking, never a constant)          */
/* ------------------------------------------------------------------ */

export type TrackingResult = { status: 'ok'; start: string } | { status: 'not_configured' | 'mixed_companies' | 'no_tenant' };

/** Rows come back as `[{}]` when empty. Fail closed: every row must belong to the ACTIVE company. */
export function trackingStartOf(rows: unknown, activeCompany: number | null): TrackingResult {
  if (!activeCompany) return { status: 'no_tenant' };
  const real = (Array.isArray(rows) ? rows : []).filter((r: any) => r && r.id_company !== undefined && r.id_company !== null && r.id_company !== '');
  if (real.length === 0) return { status: 'not_configured' };
  if (real.length > 1 || real.some((r: any) => Number(r.id_company) !== Number(activeCompany))) return { status: 'mixed_companies' };
  const start = /^\d{4}-\d{2}-\d{2}/.test(String(real[0].start_date ?? '')) ? String(real[0].start_date).slice(0, 10) : '';
  // The shared ledger math ignores everything before ACCOUNTING_START, so an earlier start would silently drop the opening: refuse it.
  return start && start >= ACCOUNTING_START ? { status: 'ok', start } : { status: 'not_configured' };
}

/** True when every row carries the active company (rows without one are refused). */
export function allBelong(rows: any[] | null | undefined, activeCompany: number | null): boolean {
  if (!activeCompany) return false;
  return (rows ?? []).every(r => r && r.id_company !== undefined && r.id_company !== null && Number(r.id_company) === Number(activeCompany));
}

/* ------------------------------------------------------------------ */
/* Corrections: the payment row never changes, the newest correction wins */
/* ------------------------------------------------------------------ */

/** payment id -> effective method. The newest correction (highest numeric id) wins; invalid methods are ignored. */
export function effectiveMethodMap(corrections: any[]): Map<string, PaymentMethod> {
  const sorted = (corrections ?? []).filter(c => c && c.id != null && c.payment_id != null).sort((a, b) => Number(a.id) - Number(b.id));
  const map = new Map<string, PaymentMethod>();
  for (const c of sorted) {
    const m = canonicalMethod(c.new_method);
    if (isPaymentMethod(m)) map.set(String(c.payment_id), m);
  }
  return map;
}

export interface EffectivePayment {
  id: number | string;
  booking_id: number | string;
  paid_at: string;
  amount: number;
  /** Effective method after corrections (deposit counts as transfer). */
  method: string;
  originalMethod: string;
  corrected: boolean;
  [key: string]: unknown;
}

export function withEffectiveMethods(payments: any[], corrections: any[]): EffectivePayment[] {
  const eff = effectiveMethodMap(corrections);
  return (payments ?? []).filter(p => p && p.id != null).map(p => {
    const override = eff.get(String(p.id));
    return { ...p, method: override ?? canonicalMethod(p.method), originalMethod: canonicalMethod(p.method), corrected: !!override && override !== canonicalMethod(p.method) } as EffectivePayment;
  });
}

/* ------------------------------------------------------------------ */
/* Reconciliation                                                       */
/* ------------------------------------------------------------------ */

export interface OpeningStatus { captured: boolean; amount: number }

export interface Reconciliation {
  /** 'not_started' while today is before the tracking start: nothing is shown as a balance. */
  phase: 'not_started' | 'running';
  start: string;
  end: string;
  summary: CashSummary | null;
  openings: Record<Tracked, OpeningStatus>;
  /** Both accounts have an opening: balances are meaningful. */
  ready: boolean;
  /** Payments from the start date, newest first, with their effective method. */
  payments: EffectivePayment[];
  /** Approved expenses from the start date, newest first. `payment_method` is the effective one when the rows come from ReportService. */
  expenses: any[];
}

const onOrAfter = (day: string, start: string): boolean => !!day && day >= start;

/** Keeps only what happened on or after the start date (bookings stay whole: they are only used to ignore cancelled ones). */
export function sinceStart(src: LedgerSource, start: string): LedgerSource {
  return {
    bookings: src.bookings,
    expenses: src.expenses.filter(e => onOrAfter(plainDay(e?.expense_date), start)),
    capital: src.capital.filter(c => onOrAfter(plainDay(c?.injection_date), start)),
    payments: (src.payments ?? []).filter(p => onOrAfter(plainDay(p?.paid_at), start)),
    cashMovements: (src.cashMovements ?? []).filter(m => onOrAfter(plainDay(m?.movement_date), start)),
  };
}

export function openingStatus(cashMovements: any[], start: string): Record<Tracked, OpeningStatus> {
  const out: Record<Tracked, OpeningStatus> = { BANK: { captured: false, amount: 0 }, CASH: { captured: false, amount: 0 } };
  for (const m of cashMovements ?? []) {
    if (norm(m?.type) !== 'opening' || plainDay(m?.movement_date) !== start) continue;
    const account = String(m?.account ?? '').trim().toUpperCase();
    if (account !== 'BANK' && account !== 'CASH') continue;
    out[account].captured = true;
    out[account].amount += cents(Number(m.amount) || 0) / 100;
  }
  return out;
}

/** Approved expenses on or after the start date, newest first (deleted and pending ones are never shown or counted, as in the ledger). */
export function expensesSince(expenses: any[], start: string): any[] {
  return (expenses ?? [])
    .filter(e => e && e.id != null && norm(e.status) === 'approved' && onOrAfter(plainDay(e.expense_date), start))
    .sort((a, b) => plainDay(b.expense_date).localeCompare(plainDay(a.expense_date)) || Number(b.id) - Number(a.id));
}

export function buildReconciliation(src: LedgerSource, corrections: any[], start: string, today: string = todayInMexico()): Reconciliation {
  const payments = withEffectiveMethods(src.payments ?? [], corrections)
    .filter(p => onOrAfter(plainDay(p.paid_at), start))
    .sort((a, b) => plainDay(b.paid_at).localeCompare(plainDay(a.paid_at)) || Number(b.id) - Number(a.id));
  const expenses = expensesSince(src.expenses, start);
  const openings = openingStatus(src.cashMovements ?? [], start);
  const ready = openings.BANK.captured && openings.CASH.captured;
  if (today < start) return { phase: 'not_started', start, end: today, summary: null, openings, ready, payments, expenses };

  const scoped = sinceStart({ ...src, payments: withEffectiveMethods(src.payments ?? [], corrections) }, start);
  const range: DateRange = { start, end: today };
  const summary = summarize(buildMovements(scoped), range, today);
  return { phase: 'running', start, end: today, summary, openings, ready, payments, expenses };
}

/* ------------------------------------------------------------------ */
/* Input validation (a client check for a good message; the database decides) */
/* ------------------------------------------------------------------ */

export type Validation<T> = { ok: true; value: T } | { ok: false; message: string };

/** Money typed by a person: "1234.5", "1,234.50". At most two decimals; never negative; never NaN. */
export function parseMoney(v: unknown): number | null {
  const s = String(v ?? '').trim();
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) && n <= MAX_AMOUNT ? n : null;
}

export function validateOpening(input: { bank: unknown; cash: unknown }, missing: readonly Tracked[]): Validation<Partial<Record<Tracked, number>>> {
  if (missing.length === 0) return { ok: false, message: 'Los saldos iniciales ya están registrados.' };
  const value: Partial<Record<Tracked, number>> = {};
  for (const a of missing) {
    const n = parseMoney(a === 'BANK' ? input.bank : input.cash);
    if (n === null) return { ok: false, message: `Escribe el saldo inicial de ${a === 'BANK' ? 'banco' : 'efectivo'} (0 o más, máximo 2 decimales).` };
    value[a] = n;
  }
  return { ok: true, value };
}

export interface TransferInput { type: TransferKind; date: string; amount: unknown; note?: string }

export function validateTransfer(input: TransferInput, start: string, today: string = todayInMexico()): Validation<{ type: TransferKind; date: string; amount: number; note: string | null }> {
  if (input.type !== 'TRANSFER_CASH_TO_BANK' && input.type !== 'TRANSFER_BANK_TO_CASH') return { ok: false, message: 'Tipo de movimiento inválido.' };
  const date = plainDay(input.date);
  if (!date) return { ok: false, message: 'Fecha inválida.' };
  if (date < start) return { ok: false, message: 'La fecha no puede ser anterior al inicio del seguimiento.' };
  if (date > today) return { ok: false, message: 'La fecha no puede ser futura.' };
  const amount = parseMoney(input.amount);
  if (amount === null || amount <= 0) return { ok: false, message: 'El monto debe ser mayor a $0 (máximo 2 decimales).' };
  const note = String(input.note ?? '').trim().slice(0, 300);
  return { ok: true, value: { type: input.type, date, amount, note: note || null } };
}

export interface CorrectionInput { paymentId: unknown; newMethod: unknown; reason: unknown }

export function validateCorrection(input: CorrectionInput, currentMethod: string): Validation<{ paymentId: number; newMethod: PaymentMethod; reason: string }> {
  const paymentId = Number(input.paymentId);
  if (!Number.isInteger(paymentId) || paymentId <= 0) return { ok: false, message: 'Cobro inválido.' };
  const method = canonicalMethod(input.newMethod);
  if (!isPaymentMethod(method)) return { ok: false, message: 'Elige el método correcto.' };
  if (method === canonicalMethod(currentMethod)) return { ok: false, message: 'El cobro ya tiene ese método de pago.' };
  const reason = String(input.reason ?? '').trim();
  if (reason.length < MIN_REASON) return { ok: false, message: `El motivo es obligatorio (mínimo ${MIN_REASON} caracteres).` };
  if (reason.length > MAX_REASON) return { ok: false, message: `El motivo no puede pasar de ${MAX_REASON} caracteres.` };
  return { ok: true, value: { paymentId, newMethod: method, reason } };
}

export const accountLabel = (a: Account | Tracked): string => (a === 'BANK' ? 'Banco' : a === 'CASH' ? 'Efectivo' : 'Sin cuenta');
export const methodLabel = (m: string): string => (isPaymentMethod(m) ? METHOD_LABELS[m] : (m || 'Sin método'));
