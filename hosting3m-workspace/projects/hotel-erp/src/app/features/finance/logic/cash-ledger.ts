/**
 * Cash/bank ledger logic for "Caja y gastos" (Phase 1).
 *
 * Pure functions only (no Angular, no HTTP) so every rule is unit-testable.
 * Business rules confirmed by the owner (2026-12-11):
 *  - Accounting starts on ACCOUNTING_START with opening balances of 0.
 *  - Income = collected rentals only (amount_paid rules in `bookingCollected`).
 *  - CASH = cash; BANK = transfer, credit card, corporate card (see `accountOf`).
 *  - CAPEX reduces the balance but is not part of the operating result.
 *  - Tanda (savings scheme) moves balances but is never operating result.
 *  - Balances are cumulative: closing(period) = opening + movements up to its end,
 *    so closing(period N) === opening(period N+1) in every view.
 *
 * Fiscal math (IVA 16 %, ISH 2 %) is not involved here.
 */

/** Day the books start (opening balances are 0 on this day). */
export const ACCOUNTING_START = '2026-01-01';

export type Account = 'CASH' | 'BANK' | 'UNMAPPED';

export type MovementClass =
  | 'INGRESO'      // collected rental income (operating)
  | 'OPEX'         // operating expense
  | 'CAPEX'        // investment expense (shown apart from the operating result)
  | 'TANDA_COBRO'  // tanda money received (non-operating)
  | 'TANDA_PAGO'   // tanda payment made by the hotel (non-operating)
  | 'APORTE_OTRO'; // any other capital row (account unknown on purpose)

export interface Movement {
  /** Local day, YYYY-MM-DD. */
  date: string;
  cls: MovementClass;
  account: Account;
  /** Signed amount in pesos: inflows positive, outflows negative. */
  amount: number;
  sourceId: string;
}

export type PeriodFilter = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'custom';

export interface DateRange { start: string; end: string; }

export interface PeriodOptions {
  customStart?: string;
  customEnd?: string;
  /** Calendar year used by the quarter view (defaults to the year of `today`). */
  year?: number;
  /** 1..4 (defaults to the quarter of `today`). */
  quarter?: number;
}

/* ------------------------------------------------------------------ */
/* Account mapping                                                      */
/* ------------------------------------------------------------------ */

const norm = (v: unknown): string => String(v ?? '').trim().toLowerCase();

const stripAccents = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Single source of truth for "which account does this payment method touch".
 *  - Bookings: `cash` or NULL (old data, all of it was cash) -> CASH;
 *    `transfer`, `credit_card` -> BANK.
 *  - Expenses: `Efectivo` -> CASH; `Transferencia`, `Tarjeta Corp` -> BANK.
 * Anything else is UNMAPPED so the UI can warn instead of guessing.
 */
export function accountOf(method: unknown, source: 'booking' | 'expense' = 'expense'): Account {
  const m = norm(method);
  if (source === 'booking') {
    if (m === '' || m === 'cash') return 'CASH';
    if (m === 'transfer' || m === 'credit_card') return 'BANK';
    return 'UNMAPPED';
  }
  if (m === 'efectivo') return 'CASH';
  if (m === 'transferencia' || m === 'tarjeta corp') return 'BANK';
  return 'UNMAPPED';
}

/* ------------------------------------------------------------------ */
/* Dates (string arithmetic only: never toISOString, never browser TZ)  */
/* ------------------------------------------------------------------ */

const pad = (n: number): string => String(n).padStart(2, '0');

const fmt = (dt: Date): string => `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;

const parts = (day: string): [number, number, number] => {
  const [y, m, d] = day.split('-').map(Number);
  return [y, m, d];
};

export function addDays(day: string, n: number): string {
  const [y, m, d] = parts(day);
  return fmt(new Date(Date.UTC(y, m - 1, d + n)));
}

export function dayOfWeek(day: string): number {
  const [y, m, d] = parts(day);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
}

export function lastDayOfMonth(year: number, month: number): string {
  return fmt(new Date(Date.UTC(year, month, 0)));
}

/** Today's date in Mexico City (YYYY-MM-DD). */
export function todayInMexico(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(now);
}

export function quarterOf(day: string): number {
  return Math.floor((parts(day)[1] - 1) / 3) + 1;
}

/**
 * Local (Mexico City) day of a booking `check_in`.
 * Midnight UTC is how date-only bookings are stored, so that day is kept as is
 * (the documented "midnight UTC" convention); any other instant is converted
 * to Mexico City time.
 */
export function bookingDay(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = s.replace(' ', 'T');
  if (/T00:00:00(\.0+)?(Z|\+00(:?00)?)?$/.test(t)) return t.slice(0, 10);
  const hasZone = /T.*(Z|[+-]\d{2}(:?\d{2})?)$/.test(t);
  const date = new Date(hasZone ? t : `${t}Z`);
  if (Number.isNaN(date.getTime())) return '';
  return todayInMexico(date);
}

/** Calendar day of a value that already is a local date (expense_date, injection_date). */
export function plainDay(value: unknown): string {
  const s = String(value ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}

export function inRange(day: string, range: DateRange | null): boolean {
  return !!range && !!day && day >= range.start && day <= range.end;
}

/**
 * Inclusive date range of a period. Same function for every view, which is what
 * guarantees period boundaries line up. Weeks run Sunday..Saturday.
 * Returns null for an incomplete or inverted custom range.
 */
export function periodRange(filter: PeriodFilter, today: string, opts: PeriodOptions = {}): DateRange | null {
  const [ty, tm] = parts(today);
  switch (filter) {
    case 'day':
      return { start: today, end: today };
    case 'week': {
      const start = addDays(today, -dayOfWeek(today));
      return { start, end: addDays(start, 6) };
    }
    case 'month':
      return { start: `${ty}-${pad(tm)}-01`, end: lastDayOfMonth(ty, tm) };
    case 'quarter': {
      const year = opts.year ?? ty;
      const q = Math.min(4, Math.max(1, Math.trunc(opts.quarter ?? quarterOf(today))));
      const firstMonth = (q - 1) * 3 + 1;
      return { start: `${year}-${pad(firstMonth)}-01`, end: lastDayOfMonth(year, firstMonth + 2) };
    }
    case 'year':
      return { start: `${ty}-01-01`, end: `${ty}-12-31` };
    case 'custom': {
      const { customStart, customEnd } = opts;
      if (!customStart || !customEnd || customStart > customEnd) return null;
      return { start: customStart, end: customEnd };
    }
    default:
      return { start: today, end: today };
  }
}

/* ------------------------------------------------------------------ */
/* Income rules                                                         */
/* ------------------------------------------------------------------ */

const isCancelled = (b: any): boolean => norm(b?.status) === 'cancelled';

/**
 * Collected amount of a booking.
 *  - paid: amount_paid when > 0, otherwise total_amount (old bookings were paid
 *    but have amount_paid = 0).
 *  - partial: amount_paid.
 *  - pending / cancelled / anything else: 0.
 */
export function bookingCollected(b: any): number {
  if (isCancelled(b)) return 0;
  const paid = Number(b?.amount_paid) || 0;
  const total = Number(b?.total_amount) || 0;
  const status = norm(b?.payment_status);
  if (status === 'paid') return paid > 0 ? paid : total;
  if (status === 'partial') return paid;
  return 0;
}

/** Still to collect: partial = total - amount_paid; pending counts in full; paid/cancelled = 0. */
export function bookingPending(b: any): number {
  if (isCancelled(b)) return 0;
  const total = Number(b?.total_amount) || 0;
  const status = norm(b?.payment_status);
  if (status === 'paid') return 0;
  if (status === 'partial') return Math.max(total - (Number(b?.amount_paid) || 0), 0);
  return total;
}

/* ------------------------------------------------------------------ */
/* Expense / capital classification                                     */
/* ------------------------------------------------------------------ */

/**
 * Historic hotel_expenses ids that are tanda payments. They live with
 * category "Caja Chica", so the id (or the exact description "Tanda") is the marker.
 */
export const TANDA_EXPENSE_IDS: ReadonlySet<string> = new Set(
  ['128', '158', '188', '244', '280', '313', '353', '365']
);

export function isTandaExpense(e: any): boolean {
  if (TANDA_EXPENSE_IDS.has(String(e?.id))) return true;
  return stripAccents(norm(e?.description)) === 'tanda';
}

export function isCapexExpense(e: any): boolean {
  return String(e?.expense_type ?? '').trim().toUpperCase() === 'CAPEX';
}

export function isTandaCobro(c: any): boolean {
  return stripAccents(norm(c?.description)).startsWith('cobro de tanda');
}

export function expenseClass(e: any): 'TANDA_PAGO' | 'CAPEX' | 'OPEX' {
  if (isTandaExpense(e)) return 'TANDA_PAGO';
  if (isCapexExpense(e)) return 'CAPEX';
  return 'OPEX';
}

const cents = (n: number): number => Math.round(n * 100);

/* ------------------------------------------------------------------ */
/* Movements                                                            */
/* ------------------------------------------------------------------ */

export interface LedgerSource {
  bookings: any[];
  expenses: any[];
  /** Rows of hotel_capital_injections. */
  capital: any[];
}

/** Turns raw rows into signed, dated, account-tagged movements. */
export function buildMovements(src: LedgerSource): Movement[] {
  const out: Movement[] = [];

  for (const b of src.bookings) {
    const amount = bookingCollected(b);
    if (amount <= 0) continue;
    const date = bookingDay(b.check_in);
    if (!date) continue;
    out.push({
      date, cls: 'INGRESO', account: accountOf(b.payment_method, 'booking'),
      amount: cents(amount) / 100, sourceId: `booking:${b.id}`
    });
  }

  for (const e of src.expenses) {
    if (String(e?.status ?? '').trim().toUpperCase() !== 'APPROVED') continue;
    const date = plainDay(e.expense_date);
    if (!date) continue;
    out.push({
      date, cls: expenseClass(e), account: accountOf(e.payment_method, 'expense'),
      amount: -cents(Number(e.amount) || 0) / 100, sourceId: `expense:${e.id}`
    });
  }

  for (const c of src.capital) {
    const date = plainDay(c?.injection_date);
    if (!date) continue;
    const tanda = isTandaCobro(c);
    out.push({
      date,
      cls: tanda ? 'TANDA_COBRO' : 'APORTE_OTRO',
      // The tanda was received in cash; any other capital row has no known account.
      account: tanda ? 'CASH' : 'UNMAPPED',
      amount: cents(Number(c.amount) || 0) / 100,
      sourceId: `capital:${c.id}`
    });
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Cumulative summary                                                   */
/* ------------------------------------------------------------------ */

export interface AccountFlow { inflow: number; outflow: number; net: number; }

export interface CashSummary {
  range: DateRange;
  /** TOTAL (bank + cash) balance before the period. */
  opening: number;
  /** Net movements inside the period. */
  movements: number;
  /** opening + movements. */
  closing: number;
  /** Period flows per account (no per-account balances in Phase 1). */
  flows: Record<Account, AccountFlow>;
  /** INGRESO + OPEX inside the period. */
  operatingResult: number;
  /** CAPEX spent inside the period (positive number). */
  capex: number;
  /** Tanda, cumulative from ACCOUNTING_START up to the end of the period. */
  tanda: { cobrado: number; pagado: number; neto: number };
  /** Other capital rows inside the period (account unknown, counted in the total). */
  otherCapital: number;
  /** Movements whose payment method is unknown (they are in the total). */
  unmappedCount: number;
  /**
   * Income collected for bookings dated after today. It is NOT in the balance, the
   * operating result or the flows; it is reported apart. Only the part inside the period.
   */
  futureAdvances: { amount: number; count: number };
}

/**
 * @param today Mexico City date. Income dated after it is excluded everywhere (balance,
 *   opening included) and reported in `futureAdvances`, so periods that end today or
 *   earlier are unaffected and closing(period) still equals opening(next period).
 */
export function summarize(movements: Movement[], range: DateRange, today: string = todayInMexico()): CashSummary {
  let opening = 0, inside = 0, op = 0, capex = 0, cobrado = 0, pagado = 0, other = 0, unmapped = 0;
  let advances = 0, advancesCount = 0;
  const f: Record<Account, { i: number; o: number }> = {
    CASH: { i: 0, o: 0 }, BANK: { i: 0, o: 0 }, UNMAPPED: { i: 0, o: 0 }
  };

  for (const m of movements) {
    if (m.date < ACCOUNTING_START) continue;
    const c = cents(m.amount);

    if (m.cls === 'INGRESO' && m.date > today) {
      if (m.date >= range.start && m.date <= range.end) { advances += c; advancesCount++; }
      continue;
    }

    if (m.date <= range.end) {
      if (m.cls === 'TANDA_COBRO') cobrado += c;
      if (m.cls === 'TANDA_PAGO') pagado += -c;
    }

    if (m.date < range.start) { opening += c; continue; }
    if (m.date > range.end) continue;

    inside += c;
    if (c >= 0) f[m.account].i += c; else f[m.account].o += -c;
    if (m.cls === 'INGRESO' || m.cls === 'OPEX') op += c;
    if (m.cls === 'CAPEX') capex += -c;
    if (m.cls === 'APORTE_OTRO') other += c;
    if (m.account === 'UNMAPPED') unmapped++;
  }

  const flow = (a: Account): AccountFlow => ({
    inflow: f[a].i / 100, outflow: f[a].o / 100, net: (f[a].i - f[a].o) / 100
  });

  return {
    range,
    opening: opening / 100,
    movements: inside / 100,
    closing: (opening + inside) / 100,
    flows: { CASH: flow('CASH'), BANK: flow('BANK'), UNMAPPED: flow('UNMAPPED') },
    operatingResult: op / 100,
    capex: capex / 100,
    tanda: { cobrado: cobrado / 100, pagado: pagado / 100, neto: (cobrado - pagado) / 100 },
    otherCapital: other / 100,
    unmappedCount: unmapped,
    futureAdvances: { amount: advances / 100, count: advancesCount }
  };
}
