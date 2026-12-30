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
 *  - An OPENING row says what an account REALLY had when its day started: it replaces the
 *    accumulated balance of that account, it is never added on top of it (see `anchorOpenings`).
 *
 * Fiscal math (IVA 16 %, ISH 2 %) is not involved here.
 */

/** Day the books start (opening balances are 0 on this day). */
export const ACCOUNTING_START = '2026-01-01';

export type Account = 'CASH' | 'BANK' | 'UNMAPPED';

export type MovementClass =
  | 'INGRESO'      // collected rental income (operating); negative rows are refunds
  | 'OPEX'         // operating expense
  | 'CAPEX'        // investment expense (shown apart from the operating result)
  | 'TANDA_COBRO'  // tanda money received (non-operating)
  | 'TANDA_PAGO'   // tanda payment made by the hotel (non-operating)
  | 'APORTE_OTRO'  // any other capital row (account unknown on purpose)
  | 'TRANSFER'     // cash <-> bank transfer leg (neither income nor expense)
  | 'AJUSTE'       // reconciliation adjustment (non-operating, always visible)
  | 'APERTURA';    // opening balance of an account

export interface Movement {
  /** Local day, YYYY-MM-DD. */
  date: string;
  cls: MovementClass;
  account: Account;
  /** Signed amount in pesos: inflows positive, outflows negative. */
  amount: number;
  sourceId: string;
  /** Local check-in day of the booking a payment belongs to (informational: advances). */
  bookingDate?: string;
  /** Derived by the reconciliation script (H012), not typed by a person. */
  derived?: boolean;
  note?: string;
  /** Direction of a transfer leg. */
  transfer?: 'CASH_TO_BANK' | 'BANK_TO_CASH';
  /** Balance typed in an OPENING row. `amount` is then the difference against the accumulated balance. */
  declared?: number;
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

export const isCancelled = (b: any): boolean => norm(b?.status) === 'cancelled';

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

/** Money collected so far for a booking row. Legacy rows marked paid may carry no amount_paid: their whole total was collected. */
export function collectedBefore(b: any): number {
  const paid = Number(b?.amount_paid) || 0;
  return paid > 0 ? paid : norm(b?.payment_status) === 'paid' ? Number(b?.total_amount) || 0 : 0;
}

/** For a write that changes the total: stores the amount that a legacy paid row only implied, so the new total does not change it. */
export function explicitCollected(b: any): { amount_paid?: number } {
  const collected = collectedBefore(b);
  return collected > 0 && !(Number(b?.amount_paid) > 0) ? { amount_paid: collected } : {};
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
  /**
   * Rows of hotel_booking_payments. `null`/undefined = the cash ledger is not available
   * (H010 not applied): income then comes from the bookings (phase 1 rule).
   */
  payments?: any[] | null;
  /** Rows of hotel_cash_movements (transfers, adjustments, openings). */
  cashMovements?: any[] | null;
}

const accountFromLedger = (v: unknown): Account => {
  const a = String(v ?? '').trim().toUpperCase();
  return a === 'BANK' ? 'BANK' : a === 'CASH' ? 'CASH' : 'UNMAPPED';
};

/** Turns raw rows into signed, dated, account-tagged movements. */
export function buildMovements(src: LedgerSource): Movement[] {
  const out: Movement[] = [];

  if (Array.isArray(src.payments)) {
    // Phase 2: every collection is its own row, counted ONCE on the day it was received.
    // Payments of a cancelled booking are treated as refunded (as before).
    const byId = new Map<string, any>(src.bookings.map(b => [String(b.id), b]));
    for (const p of src.payments) {
      const b = byId.get(String(p?.booking_id));
      if (b && isCancelled(b)) continue;
      const amount = cents(Number(p?.amount) || 0) / 100;
      const date = plainDay(p?.paid_at);
      if (!amount || !date) continue;
      out.push({
        date, cls: 'INGRESO', account: accountOf(p?.method, 'booking'), amount,
        sourceId: `payment:${p.id}`, bookingDate: b ? (bookingDay(b.check_in) || date) : date
      });
    }
  } else {
    // Phase 1 fallback: one collection per booking, dated by check-in.
    for (const b of src.bookings) {
      const amount = bookingCollected(b);
      if (amount <= 0) continue;
      const date = bookingDay(b.check_in);
      if (!date) continue;
      out.push({
        date, cls: 'INGRESO', account: accountOf(b.payment_method, 'booking'),
        amount: cents(amount) / 100, sourceId: `booking:${b.id}`, bookingDate: date
      });
    }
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

  for (const m of src.cashMovements ?? []) {
    const date = plainDay(m?.movement_date);
    const amount = cents(Number(m?.amount) || 0) / 100;
    const type = String(m?.type ?? '').trim().toUpperCase();
    // An account may open at 0.00: that row still replaces the accumulated balance.
    if (!date || (!amount && type !== 'OPENING')) continue;
    const base = { date, sourceId: `ledger:${m.id}`, derived: !!m.derived, note: m.note ? String(m.note) : undefined };
    if (type === 'TRANSFER_CASH_TO_BANK' || type === 'TRANSFER_BANK_TO_CASH') {
      const toBank = type === 'TRANSFER_CASH_TO_BANK';
      const abs = Math.abs(amount);
      const direction = toBank ? 'CASH_TO_BANK' : 'BANK_TO_CASH';
      out.push({ ...base, cls: 'TRANSFER', account: 'CASH', amount: toBank ? -abs : abs, transfer: direction });
      out.push({ ...base, cls: 'TRANSFER', account: 'BANK', amount: toBank ? abs : -abs, transfer: direction });
    } else if (type === 'ADJUSTMENT') {
      out.push({ ...base, cls: 'AJUSTE', account: accountFromLedger(m.account), amount });
    } else if (type === 'OPENING') {
      out.push({ ...base, cls: 'APERTURA', account: accountFromLedger(m.account), amount, declared: amount });
    }
  }

  return anchorOpenings(out);
}

/**
 * Turns each OPENING into the difference between the balance the person typed and what the account had accumulated
 * before that day, so the account starts the day exactly at the typed balance. When BANK and CASH open on the same day,
 * all the real money is in those two balances: what was accumulated without a known account is cancelled too.
 * Without earlier movements (the reconciliation screen) the difference is the typed balance itself.
 */
function anchorOpenings(movements: Movement[]): Movement[] {
  const openings = movements.filter(m => m.cls === 'APERTURA' && m.date >= ACCOUNTING_START).sort((a, b) => a.date.localeCompare(b.date));
  if (openings.length === 0) return movements;
  const before = (account: Account, day: string): number => movements
    .filter(m => m.account === account && m.date >= ACCOUNTING_START && m.date < day)
    .reduce((sum, m) => sum + cents(m.amount), 0);

  for (const o of openings) o.amount = (cents(o.declared ?? 0) - before(o.account, o.date)) / 100;

  for (const day of new Set(openings.map(o => o.date))) {
    const opened = (a: Account) => openings.some(o => o.date === day && o.account === a);
    const rest = opened('CASH') && opened('BANK') ? before('UNMAPPED', day) : 0;
    if (rest !== 0) movements.push({ date: day, cls: 'APERTURA', account: 'UNMAPPED', amount: -rest / 100, sourceId: `opening-rest:${day}` });
  }
  return movements;
}

/* ------------------------------------------------------------------ */
/* Cumulative summary                                                   */
/* ------------------------------------------------------------------ */

export interface AccountFlow { inflow: number; outflow: number; net: number; }

/** Balance of one account: opening + operating flows + transfers + adjustments = closing. */
export interface AccountBalance {
  opening: number;
  /** Net transfers between accounts inside the period (+ received, - sent). */
  transfers: number;
  /** Reconciliation adjustments and opening entries inside the period. */
  adjustments: number;
  closing: number;
}

export interface LedgerEntry {
  date: string;
  kind: 'TRANSFER_CASH_TO_BANK' | 'TRANSFER_BANK_TO_CASH' | 'ADJUSTMENT' | 'OPENING';
  account?: Account;
  amount: number;
  derived: boolean;
  note?: string;
}

/**
 * Spanish text for a ledger entry. Rows written by the H012 reconciliation script carry an English note that cannot be
 * updated (the gateway denies UPDATE), so for derived rows the text is chosen from the movement kind and the stored
 * note is returned apart as `detail` (shown as a tooltip). Rows typed by a person keep their own note untouched.
 */
export function ledgerEntryText(e: LedgerEntry): { text?: string; detail?: string } {
  if (!e.derived) return { text: e.note };
  const where = e.date ? ` al ${e.date}` : '';
  let text: string | undefined;
  switch (e.kind) {
    case 'ADJUSTMENT':
      text = `Diferencia sin explicar entre el saldo calculado y el real${where} (se muestra aparte, nunca oculta).`;
      break;
    case 'TRANSFER_CASH_TO_BANK':
      text = `Traspaso de calibración de efectivo a banco para que el libro llegue a los saldos reales${where}. No es un depósito registrado.`;
      break;
    case 'TRANSFER_BANK_TO_CASH':
      text = `Traspaso de calibración de banco a efectivo para que el libro llegue a los saldos reales${where}. No es un retiro registrado.`;
      break;
    default:
      text = undefined;
  }
  return text ? { text, detail: e.note } : { text: e.note };
}

export interface CashSummary {
  range: DateRange;
  /** TOTAL (bank + cash) balance before the period. */
  opening: number;
  /** Net movements inside the period. */
  movements: number;
  /** opening + movements. */
  closing: number;
  /** Operating and tanda flows per account inside the period (transfers and adjustments are apart). */
  flows: Record<Account, AccountFlow>;
  /** Per-account cumulative balances. Meaningful only once the ledger has entries (see `hasLedgerEntries`). */
  balances: Record<Account, AccountBalance>;
  /** True when hotel_cash_movements has at least one entry up to the end of the period. */
  hasLedgerEntries: boolean;
  /** Transfers and adjustments inside the period, for the report (derived ones flagged). */
  ledgerEntries: LedgerEntry[];
  /** INGRESO + OPEX inside the period (refunds included as negative income). */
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
   * Informational: part of the period's income collected for bookings dated after today. It IS
   * included in the balance, the operating result and the flows (the balance is a cash balance).
   */
  futureAdvances: { amount: number; count: number };
}

const ACCOUNTS: Account[] = ['CASH', 'BANK', 'UNMAPPED'];
const OPERATIONAL: ReadonlySet<MovementClass> = new Set(['INGRESO', 'OPEX', 'CAPEX', 'TANDA_COBRO', 'TANDA_PAGO', 'APORTE_OTRO']);

/**
 * @param today Mexico City date, used only to report `futureAdvances`. Closing of a period always
 *   equals the opening of the next one, in every view.
 */
export function summarize(movements: Movement[], range: DateRange, today: string = todayInMexico()): CashSummary {
  let opening = 0, inside = 0, op = 0, capex = 0, cobrado = 0, pagado = 0, other = 0, unmapped = 0;
  let advances = 0, advancesCount = 0, ledgerCount = 0;
  const f = Object.fromEntries(ACCOUNTS.map(a => [a, { i: 0, o: 0 }])) as Record<Account, { i: number; o: number }>;
  const bal = Object.fromEntries(ACCOUNTS.map(a => [a, { open: 0, tr: 0, adj: 0, flow: 0 }])) as Record<Account, { open: number; tr: number; adj: number; flow: number }>;
  const entries: LedgerEntry[] = [];

  for (const m of movements) {
    if (m.date < ACCOUNTING_START) continue;
    const c = cents(m.amount);

    if (m.date <= range.end) {
      if (m.cls === 'TANDA_COBRO') cobrado += c;
      if (m.cls === 'TANDA_PAGO') pagado += -c;
      if (m.cls === 'TRANSFER' || m.cls === 'AJUSTE' || m.cls === 'APERTURA') ledgerCount++;
    }

    if (m.date < range.start) { opening += c; bal[m.account].open += c; continue; }
    if (m.date > range.end) continue;

    inside += c;
    if (m.cls === 'TRANSFER') bal[m.account].tr += c;
    else if (m.cls === 'AJUSTE' || m.cls === 'APERTURA') bal[m.account].adj += c;
    else bal[m.account].flow += c;

    if (OPERATIONAL.has(m.cls)) {
      if (c >= 0) f[m.account].i += c; else f[m.account].o += -c;
    }
    if (m.cls === 'INGRESO' || m.cls === 'OPEX') op += c;
    if (m.cls === 'CAPEX') capex += -c;
    if (m.cls === 'APORTE_OTRO') other += c;
    if (m.account === 'UNMAPPED' && OPERATIONAL.has(m.cls)) unmapped++;
    if (m.cls === 'INGRESO' && (m.bookingDate ?? m.date) > today && c > 0) { advances += c; advancesCount++; }

    if (m.cls === 'TRANSFER' && m.account === 'CASH') {
      entries.push({ date: m.date, kind: m.transfer === 'CASH_TO_BANK' ? 'TRANSFER_CASH_TO_BANK' : 'TRANSFER_BANK_TO_CASH', amount: Math.abs(m.amount), derived: !!m.derived, note: m.note });
    } else if (m.cls === 'AJUSTE') {
      entries.push({ date: m.date, kind: 'ADJUSTMENT', account: m.account, amount: m.amount, derived: !!m.derived, note: m.note });
    } else if (m.cls === 'APERTURA' && m.declared !== undefined) {
      entries.push({ date: m.date, kind: 'OPENING', account: m.account, amount: m.declared, derived: !!m.derived, note: m.note });
    }
  }

  const flow = (a: Account): AccountFlow => ({
    inflow: f[a].i / 100, outflow: f[a].o / 100, net: (f[a].i - f[a].o) / 100
  });
  const balance = (a: Account): AccountBalance => ({
    opening: bal[a].open / 100,
    transfers: bal[a].tr / 100,
    adjustments: bal[a].adj / 100,
    closing: (bal[a].open + bal[a].tr + bal[a].adj + bal[a].flow) / 100
  });
  entries.sort((x, y) => x.date.localeCompare(y.date));

  return {
    range,
    opening: opening / 100,
    movements: inside / 100,
    closing: (opening + inside) / 100,
    flows: { CASH: flow('CASH'), BANK: flow('BANK'), UNMAPPED: flow('UNMAPPED') },
    balances: { CASH: balance('CASH'), BANK: balance('BANK'), UNMAPPED: balance('UNMAPPED') },
    hasLedgerEntries: ledgerCount > 0,
    ledgerEntries: entries,
    operatingResult: op / 100,
    capex: capex / 100,
    tanda: { cobrado: cobrado / 100, pagado: pagado / 100, neto: (cobrado - pagado) / 100 },
    otherCapital: other / 100,
    unmappedCount: unmapped,
    futureAdvances: { amount: advances / 100, count: advancesCount }
  };
}

/* ------------------------------------------------------------------ */
/* Period report (PDF) and drift check                                  */
/* ------------------------------------------------------------------ */

export interface PeriodReport {
  range: DateRange;
  summary: CashSummary;
  /** Collected income of the period by payment method (refunds negative). */
  incomeByMethod: { cash: number; transfer: number; credit_card: number; other: number; total: number };
  /** OPEX of the period by category, largest first. */
  opexByCategory: { category: string; total: number }[];
  /** CAPEX items of the period. */
  capexItems: { date: string; description: string; phase: string; amount: number }[];
  /** Tanda movements inside the period. */
  tandaPeriod: { cobrado: number; pagado: number };
}

/** Everything the period PDF prints, computed from the same movements as the cards. */
export function buildPeriodReport(src: LedgerSource, range: DateRange, today: string = todayInMexico()): PeriodReport {
  const movements = buildMovements(src);
  const summary = summarize(movements, range, today);
  const within = (d: string) => d >= range.start && d <= range.end && d >= ACCOUNTING_START;

  let cash = 0, transfer = 0, card = 0, other = 0;
  let tCob = 0, tPag = 0;
  for (const m of movements) {
    if (!within(m.date)) continue;
    const c = cents(m.amount);
    if (m.cls === 'INGRESO') {
      if (m.account === 'CASH') cash += c; else if (m.account === 'BANK') {
        // credit_card and transfer both land in BANK: split by the original method when known
        const method = m.sourceId.startsWith('payment:') ? paymentMethodOf(src.payments, m.sourceId) : paymentMethodOfBooking(src.bookings, m.sourceId);
        if (method === 'credit_card') card += c; else transfer += c;
      } else other += c;
    }
    if (m.cls === 'TANDA_COBRO') tCob += c;
    if (m.cls === 'TANDA_PAGO') tPag += -c;
  }

  const categories = new Map<string, number>();
  const capexItems: PeriodReport['capexItems'] = [];
  for (const e of src.expenses) {
    if (String(e?.status ?? '').trim().toUpperCase() !== 'APPROVED') continue;
    const date = plainDay(e.expense_date);
    if (!within(date)) continue;
    const cls = expenseClass(e);
    const amount = Number(e.amount) || 0;
    if (cls === 'OPEX') {
      const key = String(e.category || 'Sin categoría');
      categories.set(key, (categories.get(key) ?? 0) + cents(amount));
    } else if (cls === 'CAPEX') {
      capexItems.push({ date, description: String(e.description ?? ''), phase: String(e.project_phase ?? ''), amount });
    }
  }

  return {
    range,
    summary,
    incomeByMethod: { cash: cash / 100, transfer: transfer / 100, credit_card: card / 100, other: other / 100, total: (cash + transfer + card + other) / 100 },
    opexByCategory: [...categories.entries()].map(([category, c]) => ({ category, total: c / 100 })).sort((a, b) => b.total - a.total),
    capexItems: capexItems.sort((a, b) => a.date.localeCompare(b.date)),
    tandaPeriod: { cobrado: tCob / 100, pagado: tPag / 100 }
  };
}

function paymentMethodOf(payments: any[] | null | undefined, sourceId: string): string {
  const id = sourceId.slice('payment:'.length);
  return norm((payments ?? []).find(p => String(p.id) === id)?.method);
}

function paymentMethodOfBooking(bookings: any[], sourceId: string): string {
  const id = sourceId.slice('booking:'.length);
  return norm(bookings.find(b => String(b.id) === id)?.payment_method);
}

export interface PaymentDrift { bookingId: string; expected: number; paymentsSum: number; difference: number; }

/**
 * Client-side twin of the SQL view vw_booking_payment_drift: bookings whose collected
 * amount (amount_paid rule) differs from the sum of their payments. A non-empty list means
 * one of the two writes (payment, then amount_paid) did not complete.
 */
export function paymentDrift(bookings: any[], payments: any[]): PaymentDrift[] {
  const sums = new Map<string, number>();
  for (const p of payments) {
    const key = String(p?.booking_id);
    sums.set(key, (sums.get(key) ?? 0) + cents(Number(p?.amount) || 0));
  }
  const out: PaymentDrift[] = [];
  for (const b of bookings) {
    if (isCancelled(b)) continue;
    const expected = cents(bookingCollected(b));
    const sum = sums.get(String(b.id)) ?? 0;
    if (expected !== sum) out.push({ bookingId: String(b.id), expected: expected / 100, paymentsSum: sum / 100, difference: (sum - expected) / 100 });
  }
  return out;
}
