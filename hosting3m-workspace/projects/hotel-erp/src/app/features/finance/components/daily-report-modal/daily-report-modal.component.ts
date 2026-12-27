import { Component, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BookingService } from '@features/booking/services/booking.service';
import { ReportService } from '@features/finance/services/report.service';
import { PdfExportConfig, PdfExportService } from 'ui-pdf-export';
import { BRAND } from '../../../../brand/brand';
import { PaymentLedgerService, TransferType } from '@features/finance/services/payment-ledger.service';
import {
  ACCOUNTING_START, bookingDay, buildMovements, buildPeriodReport, CashSummary, LedgerEntry, ledgerEntryText, LedgerSource, Movement, PaymentDrift,
  paymentDrift, PeriodFilter, periodRange, plainDay, quarterOf, summarize, todayInMexico
} from '../../logic/cash-ledger';
import { formatDay } from '../../logic/gateway-error';
import { correctionsServed } from '../../logic/payment-correction';
import { PaymentCorrectionModalComponent } from '../payment-correction-modal/payment-correction-modal.component';
import { AuthService } from 'core-auth';
import { can } from '../../../../next/logic/permissions';

@Component({
  selector: 'app-daily-report-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, PaymentCorrectionModalComponent],
  templateUrl: './daily-report-modal.component.html',
  styleUrl: './daily-report-modal.component.css',
})
export class DailyReportModalComponent implements OnInit {
  public reportService = inject(ReportService);
  public bookingService = inject(BookingService);
  private pdfService = inject(PdfExportService);
  private paymentLedger = inject(PaymentLedgerService);

  isLoading = signal(true);

  readonly rawBookings = signal<any[]>([]);
  private rawExpenses = signal<any[]>([]);

  currentFilter = signal<PeriodFilter>('day');
  quarterYear = signal<number>(Number(todayInMexico().slice(0, 4)));
  quarterNumber = signal<number>(quarterOf(todayInMexico()));
  /** Years offered by the quarter selector: from the accounting start to the current year. */
  readonly quarterYears: number[] = (() => {
    const first = Number(ACCOUNTING_START.slice(0, 4));
    const last = Math.max(first, Number(todayInMexico().slice(0, 4)));
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  })();
  readonly quarters = [
    { n: 1, label: 'T1 (Ene–Mar)' }, { n: 2, label: 'T2 (Abr–Jun)' },
    { n: 3, label: 'T3 (Jul–Sep)' }, { n: 4, label: 'T4 (Oct–Dic)' }
  ];
  loadError = signal<string>('');
  customStartDate = signal<string>('');
  customEndDate = signal<string>('');
  activeTab = signal<'ingresos' | 'gastos' | 'por-habitacion'>('ingresos');

  // FILTROS AVANZADOS
  incomeBillingFilter = signal<'Todos' | 'Facturado' | 'No Facturado'>('Todos');
  incomeRoomFilter = signal<string>('Todos');
  incomeStatusFilter = signal<string>('Todos');
  incomePaymentFilter = signal<string>('Todos');

  expensePaymentFilter = signal<'Todos' | 'Efectivo' | 'Transferencia' | 'Tarjeta Corp'>('Todos');
  expenseConceptFilter = signal<string>('');
  expenseCategoryFilter = signal<string>('Todas');

  // ESTADOS DE AGRUPACIÓN
  incomeGroup = signal<'none' | 'room' | 'status' | 'billing' | 'payment'>('none');
  expenseGroup = signal<'none' | 'category' | 'payment'>('none');

  // 🧠 MEMORIA DE GRUPOS EXPANDIDOS (Acordeones)
  expandedIncomeGroups = signal<Set<string>>(new Set());
  expandedExpenseGroups = signal<Set<string>>(new Set());

  // Whole history, loaded once. Balances are cumulative, so every period view is a pure
  // function of these rows and changing the period never hits the network again.
  private ledgerSource = signal<LedgerSource>({ bookings: [], expenses: [], capital: [] });
  private movements = computed<Movement[]>(() => buildMovements(this.ledgerSource()));

  /** True when payments AND movements are served (H010 + n8n allowlist applied). */
  paymentsLedgerActive = computed(() => Array.isArray(this.ledgerSource().payments) && Array.isArray(this.ledgerSource().cashMovements));

  /** Bookings whose amount_paid differs from the sum of their payments (twin of vw_booking_payment_drift). */
  driftRows = computed<PaymentDrift[]>(() => {
    const src = this.ledgerSource();
    return Array.isArray(src.payments) ? paymentDrift(src.bookings, src.payments) : [];
  });

  // Payment correction (H018): ADMIN only, and offered only when the server answers with its column.
  private auth = inject(AuthService, { optional: true });
  readonly canCorrect = computed(() => can(this.auth?.currentUser()?.role, 'correctPayment') && correctionsServed(this.ledgerSource().payments));
  correctionOpen = signal(false);
  correctionBookingId = signal<number | null>(null);
  readonly roomNumberOf = (id: unknown): string => this.getRoomNumber(id);

  openCorrection(bookingId: number | null) {
    this.correctionBookingId.set(bookingId);
    this.correctionOpen.set(true);
  }

  // Deposit / withdrawal form
  readonly accountingStart = ACCOUNTING_START;
  readonly todayStr = todayInMexico();
  movementFormOpen = signal(false);
  movementType = signal<TransferType>('TRANSFER_CASH_TO_BANK');
  movementDate = signal<string>(todayInMexico());
  movementAmount = signal<number | null>(null);
  movementNote = signal<string>('');
  movementSaving = signal(false);
  movementError = signal('');

  /** Selected period as an inclusive date range (null while a custom range is incomplete). */
  periodRange = computed(() => periodRange(this.currentFilter(), todayInMexico(), {
    customStart: this.customStartDate(),
    customEnd: this.customEndDate(),
    year: this.quarterYear(),
    quarter: this.quarterNumber()
  }));

  /** Cumulative total balance + per-account flows. Ignores the list filters on purpose. */
  cashSummary = computed<CashSummary | null>(() => {
    const range = this.periodRange();
    return range ? summarize(this.movements(), range, todayInMexico()) : null;
  });

  // --- INTERCEPTORES DE FILTROS ---
  onIncomeRoomFilterChange(val: string) {
    this.incomeRoomFilter.set(val);
    if (val !== 'Todos' && this.incomeGroup() === 'room') this.onIncomeGroupChange('none');
  }
  onIncomeStatusFilterChange(val: string) {
    this.incomeStatusFilter.set(val);
    if (val !== 'Todos' && this.incomeGroup() === 'status') this.onIncomeGroupChange('none');
  }
  onIncomeBillingFilterChange(val: 'Todos' | 'Facturado' | 'No Facturado' | any) {
    this.incomeBillingFilter.set(val);
    if (val !== 'Todos' && this.incomeGroup() === 'billing') this.onIncomeGroupChange('none');
  }
  onIncomePaymentFilterChange(val: string) {
    this.incomePaymentFilter.set(val);
    if (val !== 'Todos' && this.incomeGroup() === 'payment') this.onIncomeGroupChange('none');
  }
  onExpenseCategoryFilterChange(val: string) {
    this.expenseCategoryFilter.set(val);
    if (val !== 'Todas' && this.expenseGroup() === 'category') this.onExpenseGroupChange('none');
  }
  onExpensePaymentFilterChange(val: 'Todos' | 'Efectivo' | 'Transferencia' | 'Tarjeta Corp' | any) {
    this.expensePaymentFilter.set(val);
    if (val !== 'Todos' && this.expenseGroup() === 'payment') this.onExpenseGroupChange('none');
  }

  // --- INTERCEPTORES DE AGRUPACIÓN (Limpian los acordeones al cambiar) ---
  onIncomeGroupChange(val: any) {
    this.incomeGroup.set(val);
    this.expandedIncomeGroups.set(new Set()); // Inicia todo colapsado
  }

  onExpenseGroupChange(val: any) {
    this.expenseGroup.set(val);
    this.expandedExpenseGroups.set(new Set()); // Inicia todo colapsado
  }

  // --- TOGGLES PARA EL HTML ---
  toggleIncomeGroup(key: string) {
    const current = new Set(this.expandedIncomeGroups());
    if (current.has(key)) current.delete(key);
    else current.add(key);
    this.expandedIncomeGroups.set(current);
  }

  toggleExpenseGroup(key: string) {
    const current = new Set(this.expandedExpenseGroups());
    if (current.has(key)) current.delete(key);
    else current.add(key);
    this.expandedExpenseGroups.set(current);
  }

  roomNumberMap = computed(() => {
    const map = new Map<number, string>();
    this.bookingService.rooms().forEach(r => map.set(Number(r.id), r.room_number));
    return map;
  });

  roomStatusMap = computed(() => {
    const map = new Map<number, { text: string, badge: string }>();
    this.bookingService.rooms().forEach(r => {
      if (r.status === 'maintenance') {
        map.set(Number(r.id), { text: 'MANTENIMIENTO', badge: 'bg-blue-lt' });
      } else if (r.status === 'occupied') {
        map.set(Number(r.id), { text: 'OCUPADA', badge: 'bg-red-lt' });
      } else if (r.cleaning_status === 'dirty') {
        map.set(Number(r.id), { text: 'SUCIA', badge: 'bg-orange-lt' });
      } else {
        map.set(Number(r.id), { text: 'DISPONIBLE', badge: 'bg-green-lt' });
      }
    });
    return map;
  });

  expenseCategories = computed(() => {
    const cats = new Set(this.rawExpenses().map(e => e.category || 'Operativo'));
    return ['Todas', ...Array.from(cats)];
  });

  getRoomStatus(id: any) {
    return this.roomStatusMap().get(Number(id)) ?? { text: 'N/A', badge: 'bg-secondary-lt' };
  }

  getRoomNumber(id: any): string {
    return this.roomNumberMap().get(Number(id)) ?? 'N/A';
  }

  reportData = computed(() => {
    return this.reportService.calculateReportForRange(
      this.rawBookings(),
      this.rawExpenses(),
      this.periodRange(),
      {
        billing: this.incomeBillingFilter(),
        room: this.incomeRoomFilter(),
        status: this.incomeStatusFilter(),
        payment: this.incomePaymentFilter()
      },
      {
        payment: this.expensePaymentFilter(),
        concept: this.expenseConceptFilter(),
        category: this.expenseCategoryFilter()
      },
      this.getPeriodLabel(),
      todayInMexico(),
      this.ledgerSource().payments ?? null
    );
  });

  groupedIncome = computed(() => {
    const groupType = this.incomeGroup();
    const transactions = this.reportData().transactions;
    if (groupType === 'none') return [];

    const groupsMap = new Map<string, { label: string, items: any[] }>();

    transactions.forEach(t => {
      let key = 'Otros', label = 'Otros';

      if (groupType === 'room') {
        key = String(t.room_id);
        label = `Habitación ${this.getRoomNumber(t.room_id)}`;
      } else if (groupType === 'status') {
        key = t.status === 'cancelled' ? 'Cancelado' : (t.payment_status === 'paid' ? 'Pagado' : 'Pendiente');
        label = `Estado: ${key}`;
      } else if (groupType === 'billing') {
        key = t.is_invoiced ? 'Facturado' : 'No Facturado';
        label = `Facturación: ${key}`;
      } else if (groupType === 'payment') {
        const paymentLabels: Record<string, string> = {
          cash: 'Efectivo',
          credit_card: 'Tarjeta de Crédito',
          transfer: 'Transferencia'
        };
        key = t.payment_method || 'pending';
        label = `Método: ${paymentLabels[key] ?? 'Pago Pendiente'}`;
      }

      if (!groupsMap.has(key)) groupsMap.set(key, { label, items: [] });
      groupsMap.get(key)!.items.push(t);
    });

    return Array.from(groupsMap.entries()).map(([key, group]) => ({
      key,
      label: group.label,
      items: group.items,
      total: group.items.reduce((sum, i) => sum + (i.status !== 'cancelled' ? (Number(i.total_amount) || 0) : 0), 0)
    })).sort((a, b) => a.label.localeCompare(b.label));
  });

  roomCostSummary = computed(() => {
    const expenses = this.rawExpenses().filter(e => e.room_id != null);
    const map = new Map<number, { roomNumber: string; total: number; count: number }>();

    expenses.forEach(e => {
      const roomId = Number(e.room_id);
      const roomNumber = this.getRoomNumber(roomId);
      if (!map.has(roomId)) map.set(roomId, { roomNumber, total: 0, count: 0 });
      const entry = map.get(roomId)!;
      entry.total += Number(e.amount) || 0;
      entry.count += 1;
    });

    return Array.from(map.entries())
      .map(([roomId, data]) => ({ roomId, ...data }))
      .sort((a, b) => b.total - a.total);
  });

  readonly totalRoomCosts = computed(() =>
    this.roomCostSummary().reduce((sum, r) => sum + r.total, 0)
  );

  groupedExpenses = computed(() => {
    const groupType = this.expenseGroup();
    const transactions = this.reportData().expenseTransactions;
    if (groupType === 'none') return [];

    const groupsMap = new Map<string, { label: string, items: any[] }>();

    transactions.forEach(ex => {
      let key = 'Otros', label = 'Otros';

      if (groupType === 'category') {
        key = ex.category || 'Operativo';
        label = `Categoría: ${key}`;
      } else if (groupType === 'payment') {
        key = ex.payment_method || 'N/A';
        label = `Método de Pago: ${key}`;
      }

      if (!groupsMap.has(key)) groupsMap.set(key, { label, items: [] });
      groupsMap.get(key)!.items.push(ex);
    });

    return Array.from(groupsMap.entries()).map(([key, group]) => ({
      key,
      label: group.label,
      items: group.items,
      total: group.items.reduce((sum, i) => sum + (Number(i.amount) || 0), 0)
    })).sort((a, b) => b.total - a.total);
  });

  ngOnInit() {
    if (this.bookingService.rooms().length === 0) this.bookingService.loadRooms();
    this.loadData();
  }

  /** Loads the whole history once (paginated). A failure shows an error instead of a wrong balance. */
  async loadData() {
    this.isLoading.set(true);
    this.loadError.set('');
    try {
      const source = await this.reportService.loadLedgerSource();
      this.ledgerSource.set(source);
      this.rawBookings.set(source.bookings);
      this.rawExpenses.set(source.expenses);
    } catch (error) {
      console.error('Error cargando datos financieros:', error);
      this.loadError.set('No se pudo cargar el historial financiero completo. Los saldos no se muestran para evitar cifras incorrectas.');
      this.ledgerSource.set({ bookings: [], expenses: [], capital: [] });
      this.rawBookings.set([]);
      this.rawExpenses.set([]);
    } finally {
      this.isLoading.set(false);
    }
  }

  async submitMovement() {
    this.movementError.set('');
    const amount = Number(this.movementAmount());
    if (!(amount > 0)) { this.movementError.set('Ingrese un monto mayor a $0.'); return; }
    this.movementSaving.set(true);
    try {
      await this.paymentLedger.registerCashMovement({
        type: this.movementType(), date: this.movementDate(), amount, note: this.movementNote()
      });
      this.movementAmount.set(null);
      this.movementNote.set('');
      this.movementFormOpen.set(false);
      await this.loadData();
    } catch (error) {
      console.error('Error registrando movimiento de caja:', error);
      this.movementError.set(error instanceof Error ? error.message : 'No se pudo registrar el movimiento.');
    } finally {
      this.movementSaving.set(false);
    }
  }

  setFilter(f: PeriodFilter) {
    this.currentFilter.set(f);
    if (f !== 'custom') {
      this.customStartDate.set('');
      this.customEndDate.set('');
    }
  }

  getNights(checkIn: string, checkOut: string): number {
    if (!checkIn || !checkOut) return 1;
    const start = new Date(checkIn);
    const end = new Date(checkOut);
    const diffDays = Math.ceil(Math.abs(end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays === 0 ? 1 : diffDays;
  }

  private getPeriodLabel(): string {
    const labels: Record<string, string> = { 'day': 'Día Actual', 'week': 'Semana Actual', 'month': 'Mes Actual', 'year': 'Año Actual' };
    if (this.currentFilter() === 'custom') {
      return `${this.customStartDate() || '?'} AL ${this.customEndDate() || '?'}`;
    }
    if (this.currentFilter() === 'quarter') return `T${this.quarterNumber()} ${this.quarterYear()}`;
    return labels[this.currentFilter()] || 'Periodo';
  }

  /** Cash section of the PDF: balances per account, income by method, expenses by category, CAPEX, tanda and transfers. */
  private cashPdfLines(): string[] {
    const range = this.periodRange();
    if (!range) return [];
    const money = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`;
    const r = buildPeriodReport(this.ledgerSource(), range, todayInMexico());
    const cs = r.summary;
    const L: string[] = ['', '=== CAJA Y BANCO ==='];
    if (cs.hasLedgerEntries) {
      for (const [label, key] of [['EFECTIVO', 'CASH'], ['BANCO', 'BANK']] as const) {
        const b = cs.balances[key];
        L.push(`${label}: inicial ${money(b.opening)} | entradas ${money(cs.flows[key].inflow)} | salidas ${money(-cs.flows[key].outflow)} | traspasos ${money(b.transfers)}${b.adjustments ? ` | ajuste de conciliación ${money(b.adjustments)}` : ''} | final ${money(b.closing)}`);
      }
    }
    L.push(`SALDO TOTAL: inicial ${money(cs.opening)} | movimientos ${money(cs.movements)} | final ${money(cs.closing)}`);
    L.push(`Ingresos cobrados por método: Efectivo ${money(r.incomeByMethod.cash)} | Transferencia ${money(r.incomeByMethod.transfer)} | Tarjeta ${money(r.incomeByMethod.credit_card)}`);
    if (r.opexByCategory.length) L.push('Gastos operativos por categoría: ' + r.opexByCategory.map(c => `${c.category} ${money(c.total)}`).join(' | '));
    if (r.capexItems.length) L.push(`Inversión (CAPEX, fuera de la utilidad operativa): ${money(cs.capex)}`);
    if (r.tandaPeriod.cobrado || r.tandaPeriod.pagado) L.push(`Tanda (fuera de la utilidad): cobrado ${money(r.tandaPeriod.cobrado)} | pagado ${money(r.tandaPeriod.pagado)}`);
    if (cs.otherCapital) L.push(`Otras aportaciones de capital: ${money(cs.otherCapital)}`);
    for (const e of cs.ledgerEntries) {
      const kind = e.kind === 'TRANSFER_CASH_TO_BANK' ? 'Depósito efectivo→banco' : e.kind === 'TRANSFER_BANK_TO_CASH' ? 'Retiro banco→efectivo'
        : e.kind === 'ADJUSTMENT' ? `AJUSTE DE CONCILIACIÓN (${e.account === 'BANK' ? 'Banco' : 'Efectivo'})` : `Apertura (${e.account === 'BANK' ? 'Banco' : 'Efectivo'})`;
      L.push(`${e.date} ${kind}${e.derived ? ' [derivado]' : ''}: ${money(e.amount)}`);
    }
    return L;
  }

  /** Spanish description of a ledger row (derived H012 rows are translated at display time). */
  entryText(e: LedgerEntry) {
    const t = ledgerEntryText(e);
    return t.text ? t : null;
  }

  /** An expense is saved as a plain day: converting its midnight to local time would show the previous day. */
  readonly expenseDay = plainDay;

  printReport() {
    const stats = this.reportData();
    const period = this.getPeriodLabel();
    let reportItems: any[] = [];

    if (this.incomeGroup() === 'none') {
      stats.transactions.forEach((t: any) => {
        let state = t.payment_status === 'paid' ? 'PAGADO' : 'PENDIENTE';
        if (t.status === 'cancelled') state = 'CANCELADO';
        if (t.status === 'no_show') state = 'NO LLEGÓ, PAGO CONSERVADO';
        reportItems.push({
          concept: `[INGRESO] Hab. ${this.getRoomNumber(t.room_id)}`,
          description: `Ingreso: ${formatDay(bookingDay(t.check_in))} | Estado: ${state}`,
          quantity: 1, unitPrice: Number(t.total_amount) || 0, total: Number(t.total_amount) || 0
        });
      });
    } else {
      this.groupedIncome().forEach(g => {
        reportItems.push({ concept: `📁 [GRUPO] ${g.label.toUpperCase()}`, description: `--- SUBTOTAL DEL GRUPO ---`, quantity: '', unitPrice: '', total: g.total });
        g.items.forEach((t: any) => {
          let state = t.payment_status === 'paid' ? 'PAGADO' : 'PENDIENTE';
          if (t.status === 'cancelled') state = 'CANCELADO';
        if (t.status === 'no_show') state = 'NO LLEGÓ, PAGO CONSERVADO';
          reportItems.push({
            concept: `   ↳ Hab. ${this.getRoomNumber(t.room_id)}`,
            description: `Ingreso: ${formatDay(bookingDay(t.check_in))} | Estado: ${state}`,
            quantity: 1, unitPrice: Number(t.total_amount) || 0, total: Number(t.total_amount) || 0
          });
        });
      });
    }

    if (this.expenseGroup() === 'none') {
      stats.expenseTransactions.forEach((ex: any) => {
        reportItems.push({
          concept: `[GASTO] ${ex.category || 'Operativo'}`,
          description: `${ex.description} | Método: ${ex.payment_method} | Resp: ${ex.registered_by_name}`,
          quantity: 1, unitPrice: -(Number(ex.amount) || 0), total: -(Number(ex.amount) || 0)
        });
      });
    } else {
      this.groupedExpenses().forEach(g => {
        reportItems.push({ concept: `📁 [GRUPO] ${g.label.toUpperCase()}`, description: `--- SUBTOTAL DEL GRUPO ---`, quantity: '', unitPrice: '', total: -(g.total) });
        g.items.forEach((ex: any) => {
          reportItems.push({
            concept: `   ↳ ${ex.category || 'Operativo'}`,
            description: `${ex.description} | Método: ${ex.payment_method}`,
            quantity: 1, unitPrice: -(Number(ex.amount) || 0), total: -(Number(ex.amount) || 0)
          });
        });
      });
    }

    if (reportItems.length === 0) return alert('No hay información en este periodo con los filtros actuales.');

    const pdfConfig: PdfExportConfig = {
      fileName: `Corte_Caja_${period.replace(/ /g, '_')}`,
      title: `CORTE DE CAJA UNIFICADO - ${period.toUpperCase()}`,
      companyName: BRAND.hotelName,
      companyAddress: BRAND.address,
      clientName: 'Reporte Financiero',
      clientSubtitle: `Filtros Inc: Hab:${this.incomeRoomFilter()} / Est:${this.incomeStatusFilter()} / Método:${this.incomePaymentFilter()} | Filtros Gasto: Cat:${this.expenseCategoryFilter()} / Pago:${this.expensePaymentFilter()}`,
      items: reportItems, showTaxes: false, showTotals: false, showValidity: false,
      footerTitle: 'Resumen Global',
      footerText: [
        `Ingresos Cobrados: $${stats.paid_in.toFixed(2)}`,
        `Ingresos Pendientes: $${stats.pending.toFixed(2)}`,
        ...(stats.future_advances_amount > 0
          ? [`Incluye anticipos de reservas futuras: $${stats.future_advances_amount.toFixed(2)} (${stats.future_advances_count})`]
          : []),
        `Gastos Operativos: $${stats.operating_expenses.toFixed(2)}`,
        `Amortización Tanda (financiamiento): $${stats.financing_expenses.toFixed(2)}`,
        `==================================`,
        `UTILIDAD OPERATIVA: $${stats.balance.toFixed(2)}`,
        ...this.cashPdfLines()
      ]
    };
    this.pdfService.generate(pdfConfig);
  }
}