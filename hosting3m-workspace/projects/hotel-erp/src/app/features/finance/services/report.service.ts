import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { environment } from '@env/environment';
import { AdminService } from '@features/admin/services/admin.service';
import { TenantService } from 'core-auth';
import { lastValueFrom } from 'rxjs';
import { gatewayErrorCode, isModelUnavailable } from './payment-ledger.service';
import { CHECK_OUT_HOUR } from '@features/booking/logic/overlap';
import { withEffectiveExpenseMethods } from '../logic/expense-method';
import {
  isCancelled, bookingCollected, bookingDay, bookingPending, DateRange, inRange,
  isCapexExpense, isTandaExpense, LedgerSource, plainDay, PeriodFilter, PeriodOptions,
  periodRange, todayInMexico
} from '../logic/cash-ledger';

/** Gateway page size. The v5 gateway caps `limit` at 2000 and defaults to 1500. */
export const REPORT_PAGE_SIZE = 1500;
/** Safety net against a gateway that ignores `offset` (would loop forever). */
const MAX_PAGES = 100;

export interface IncomeFilters {
  billing: string;
  room: string;
  status: string;
  payment: string;
}

export interface ExpenseFilters {
  payment: string;
  concept: string;
  category: string;
}

const ALL_INCOME_FILTERS: IncomeFilters = { billing: 'Todos', room: 'Todos', status: 'Todos', payment: 'Todos' };
const ALL_EXPENSE_FILTERS: ExpenseFilters = { payment: 'Todos', concept: '', category: 'Todas' };

/** Hotel check-out time (Mexico City) as the UTC time part of a stored timestamp: `T17:00:00.000Z` for 11:00. */
const DATE_ONLY_CHECK_OUT_TIME = new Date(`2000-01-01T${CHECK_OUT_HOUR}:00-06:00`).toISOString().slice(10);

@Injectable({
  providedIn: 'root',
})
export class ReportService {
  private http = inject(HttpClient);
  private apiUrl_crud = environment.apiUrl_crud;
  private tenantService = inject(TenantService);

  public loadingReports = signal<boolean>(false);
  public adminService = inject(AdminService);

  /**
   * Report for an explicit date range. List filters (room, status, ...) only
   * shape the tables and the period cards; balances never use them (see
   * `summarize` in cash-ledger.ts).
   *
   * - paid_in: collected amounts (amount_paid rules), not total_amount. It includes
   *   collected advances of bookings dated after `today`; future_advances_* only reports
   *   how much of paid_in they are.
   *   With the cash ledger (`payments` given) paid_in is the sum of payments received inside the
   *   range (each collection counted once, on the day it was received), not a booking-by-check-in sum.
   * - pending: partial = total - amount_paid, pending in full.
   * - operating_expenses: OPEX only. CAPEX and tanda payments are excluded.
   * - balance (Utilidad Operativa) = paid_in - operating_expenses.
   */
  calculateReportForRange(
    bookings: any[],
    expenses: any[],
    range: DateRange | null,
    income: IncomeFilters = ALL_INCOME_FILTERS,
    expense: ExpenseFilters = ALL_EXPENSE_FILTERS,
    periodLabel = 'Periodo',
    today: string = todayInMexico(),
    payments: any[] | null = null
  ) {
    const filteredBookings = bookings.filter((b: any) => {
      if (!inRange(bookingDay(b.check_in), range)) return false;

      if (income.billing === 'Facturado' && !b.is_invoiced) return false;
      if (income.billing === 'No Facturado' && b.is_invoiced) return false;

      if (income.room !== 'Todos' && String(b.room_id) !== income.room) return false;
      if (income.payment !== 'Todos' && b.payment_method !== income.payment) return false;

      const isCancelled = b.status === 'cancelled';
      const isPaid = String(b.payment_status || '').trim().toLowerCase() === 'paid';

      if (income.status === 'Pagado' && (!isPaid || isCancelled)) return false;
      if (income.status === 'Pendiente' && (isPaid || isCancelled)) return false;
      if (income.status === 'Cancelado' && !isCancelled) return false;

      return true;
    });

    const filteredExpenses = expenses.filter((e: any) => {
      if (String(e.status ?? '').trim().toUpperCase() !== 'APPROVED') return false;
      if (!inRange(plainDay(e.expense_date), range)) return false;

      if (expense.payment !== 'Todos' && e.payment_method !== expense.payment) return false;
      if (expense.category !== 'Todas' && e.category !== expense.category) return false;

      if (expense.concept.trim() !== '') {
        const query = expense.concept.toLowerCase().trim();
        if (!String(e.description || '').toLowerCase().includes(query)) return false;
      }
      return true;
    });

    const stats = {
      total_sales: 0,
      paid_in: 0,
      pending: 0,
      total_expenses: 0,        // every approved expense (operating + CAPEX + tanda)
      operating_expenses: 0,    // OPEX only
      capex_expenses: 0,        // investments, shown apart
      financing_expenses: 0,    // tanda payments (non-operating)
      balance: 0,               // Utilidad Operativa = paid_in - operating_expenses
      future_advances_amount: 0, // part of paid_in collected for bookings dated after today (informational)
      future_advances_count: 0,
      transactions: filteredBookings,
      expenseTransactions: filteredExpenses,
      periodLabel
    };

    let paidInCents = 0, pendingCents = 0, totalCents = 0, opCents = 0, capexCents = 0, tandaCents = 0;
    let advanceCents = 0, advanceCount = 0;
    const toCents = (n: number) => Math.round(n * 100);

    filteredBookings.forEach((b: any) => {
      if (b.status === 'cancelled') return; // cancellations never count
      b.payment_status = String(b.payment_status || '').trim().toLowerCase();
      const collected = toCents(bookingCollected(b));
      paidInCents += collected;
      if (collected > 0 && bookingDay(b.check_in) > today) { advanceCents += collected; advanceCount++; }
      pendingCents += toCents(bookingPending(b));
    });

    filteredExpenses.forEach((e: any) => {
      const c = toCents(Number(e.amount) || 0);
      totalCents += c;
      if (isTandaExpense(e)) tandaCents += c;
      else if (isCapexExpense(e)) capexCents += c;
      else opCents += c;
    });

    if (payments) {
      // Cash ledger: income = payments received inside the range. The list filters of the income
      // side (room, billing, method, status) apply through the booking of each payment.
      const byId = new Map<string, any>(bookings.map((b: any) => [String(b.id), b]));
      paidInCents = 0; advanceCents = 0; advanceCount = 0;
      for (const p of payments) {
        const b = byId.get(String(p.booking_id));
        if (b && isCancelled(b)) continue;
        if (!inRange(plainDay(p.paid_at), range)) continue;
        if (b) {
          if (income.billing === 'Facturado' && !b.is_invoiced) continue;
          if (income.billing === 'No Facturado' && b.is_invoiced) continue;
          if (income.room !== 'Todos' && String(b.room_id) !== income.room) continue;
          const paid = String(b.payment_status || '').trim().toLowerCase() === 'paid';
          if (income.status === 'Pagado' && !paid) continue;
          if (income.status === 'Pendiente' && paid) continue;
          if (income.status === 'Cancelado') continue;
        }
        if (income.payment !== 'Todos' && p.method !== income.payment) continue;
        const c = toCents(Number(p.amount) || 0);
        paidInCents += c;
        if (c > 0 && b && bookingDay(b.check_in) > today) { advanceCents += c; advanceCount++; }
      }
    }

    stats.paid_in = paidInCents / 100;
    stats.pending = pendingCents / 100;
    stats.total_expenses = totalCents / 100;
    stats.operating_expenses = opCents / 100;
    stats.capex_expenses = capexCents / 100;
    stats.financing_expenses = tandaCents / 100;
    stats.balance = (paidInCents - opCents) / 100;
    stats.future_advances_amount = advanceCents / 100;
    stats.future_advances_count = advanceCount;
    return stats;
  }

  /** Backwards-compatible entry point used by the dashboard (day/week/month/year). */
  calculateDailyReport(
    bookings: any[],
    expenses: any[],
    filter: PeriodFilter,
    customStart?: string,
    customEnd?: string,
    incomeBillingFilter: string = 'Todos',
    expensePaymentFilter: string = 'Todos',
    incomeRoomFilter: string = 'Todos',
    incomeStatusFilter: string = 'Todos',
    incomePaymentFilter: string = 'Todos',
    expenseConceptFilter: string = '',
    expenseCategoryFilter: string = 'Todas'
  ) {
    const range = periodRange(filter, todayInMexico(), { customStart, customEnd });
    return this.calculateReportForRange(
      bookings, expenses, range,
      { billing: incomeBillingFilter, room: incomeRoomFilter, status: incomeStatusFilter, payment: incomePaymentFilter },
      { payment: expensePaymentFilter, concept: expenseConceptFilter, category: expenseCategoryFilter },
      this.getPeriodLabel(filter)
    );
  }

  // Midnight UTC is how date-only bookings are stored; show them at 15:00Z so the
  // day does not slip back in Mexico City time. A date-only check-out takes the hotel check-out time.
  async getRawBookingsForReport(_start?: string, _end?: string): Promise<any[]> {
    const data = await this.fetchAllPages('hotel_bookings');

    return data.map(b => {
      const ci = b.check_in ? String(b.check_in) : '';
      const co = b.check_out ? String(b.check_out) : '';

      if (ci.includes('T00:00:00') || ci.includes(' 00:00:00')) {
        b.check_in = ci.replace(/T00:00:00(\.000Z)?| 00:00:00(\+00)?/g, 'T15:00:00.000Z');
      }
      if (co.includes('T00:00:00') || co.includes(' 00:00:00')) {
        b.check_out = co.replace(/T00:00:00(\.000Z)?| 00:00:00(\+00)?/g, DATE_ONLY_CHECK_OUT_TIME);
      }
      return b;
    });
  }

  /**
   * Expenses with their EFFECTIVE payment method (H016): the newest correction of the method wins and the original stays in
   * `original_payment_method`. When the corrections model is not served yet the expenses come back unchanged. Every screen that
   * reads expenses through here (ledger, daily report, reconciliation) therefore agrees on the method.
   */
  async getRawExpensesForReport(_start?: string, _end?: string): Promise<any[]> {
    const [expenses, corrections] = await Promise.all([this.fetchAllPages('hotel_expenses'), this.fetchOptionalPages('hotel_expense_method_corrections')]);
    return withEffectiveExpenseMethods(expenses, corrections);
  }

  /**
   * Whole history (bookings, expenses, capital) for the active tenant, paginated.
   * Throws when any page fails: a partial history would give a silently wrong balance.
   */
  async loadLedgerSource(): Promise<LedgerSource> {
    const [bookings, expenses, capital, payments, cashMovements] = await Promise.all([
      this.getRawBookingsForReport(),
      this.getRawExpensesForReport(),
      this.fetchAllPages('hotel_capital'),
      this.fetchOptionalPages('hotel_booking_payments'),
      this.fetchOptionalPages('hotel_cash_movements')
    ]);
    // The cash ledger is usable only when BOTH tables are served; otherwise phase 1 rules apply.
    const ledger = payments !== null && cashMovements !== null;
    return { bookings, expenses, capital, payments: ledger ? payments : null, cashMovements: ledger ? cashMovements : null };
  }

  /**
   * Like fetchAllPages, but a model the gateway does not serve yet (H010 / allowlist not applied)
   * resolves to null so the app falls back to phase 1. Any other failure still throws.
   */
  async fetchOptionalPages(table: string): Promise<any[] | null> {
    try {
      return await this.fetchAllPages(table);
    } catch (error) {
      if (isModelUnavailable(error)) return null;
      throw error;
    }
  }

  /** Same shape the dashboard used before; delegates to the shared period logic. */
  public getPeriodDates(filter: string, customStart?: string, customEnd?: string, opts: PeriodOptions = {}): { start: string, end: string } {
    const today = todayInMexico();
    return periodRange(filter as PeriodFilter, today, { ...opts, customStart, customEnd }) ?? { start: today, end: today };
  }

  private getPeriodLabel(filter: string): string {
    const labels: any = { 'day': 'Hoy', 'week': 'Esta Semana', 'month': 'Este Mes', 'quarter': 'Este Trimestre', 'year': 'Este Año' };
    return labels[filter] || 'Periodo';
  }

  /**
   * Reads every row of a model, page by page (limit/offset at the body root, stable
   * order by id). The gateway ignores `date_range`, so no date filter is sent; the
   * period is applied on the client. Tenant scope is enforced by the gateway from the
   * token; `id_company` here is only informative.
   */
  async fetchAllPages(table: string): Promise<any[]> {
    const rows: any[] = [];
    const seen = new Set<string>();

    for (let page = 0; page < MAX_PAGES; page++) {
      const payload = {
        operation: 'getall',
        table_name: table,
        fields: { id_company: this.tenantService.activeTenantId() },
        limit: REPORT_PAGE_SIZE,
        offset: page * REPORT_PAGE_SIZE,
        sort_by: 'id'
      };
      const res: any = await lastValueFrom(
        this.http.post(`${this.apiUrl_crud}/${table}`, payload, { headers: this.adminService.getAuthHeaders() })
      );
      if (res?.error === true) {
        if (gatewayErrorCode(res) === 'MODEL_NOT_ALLOWED') throw Object.assign(new Error(`Modelo no disponible: ${table}`), { code: 'MODEL_NOT_ALLOWED' });
        throw new Error(`Error cargando ${table}: ${res?.message ?? 'respuesta con error'}`);
      }
      const batch: any[] = Array.isArray(res?.data) ? res.data : [];
      // Meta-CRUD returns [{}] for an empty collection: keep only rows with an id.
      const valid = batch.filter((r: any) => r && r.id != null);

      let added = 0;
      for (const r of valid) {
        const key = String(r.id);
        if (!seen.has(key)) { seen.add(key); rows.push(r); added++; }
      }
      if (valid.length < REPORT_PAGE_SIZE || added === 0) return rows;
    }
    throw new Error(`Error cargando ${table}: demasiadas páginas`);
  }
}
