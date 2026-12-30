import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from 'core-auth';
import { CheckinFormComponent } from '@features/booking/components/checkin-form/checkin-form.component';
import { CheckoutFormComponent } from '@features/booking/components/checkout-form/checkout-form.component';
import { RoomDetailModalComponent } from '@features/booking/components/room-detail-modal/room-detail-modal.component';
import { ReservationManagerComponent } from '@features/booking/components/reservation-manager/reservation-manager.component';
import { SkeletonComponent } from '@shared/ui/loader/skeleton/skeleton.component';
import { GuestFormModalComponent } from '@features/admin/components/guest-form-modal/guest-form-modal.component';
import { GuestListComponent } from '@features/admin/components/guest-list/guest-list.component';
import { RoomChecklistModalComponent } from '@features/booking/components/room-checklist-modal/room-checklist-modal.component';
import { ExpenseFormModalComponent } from '@features/finance/components/expense-form-modal/expense-form-modal.component';
import { MaintenanceTicketModalComponent } from '@features/dashboard/components/maintenance-ticket-modal/maintenance-ticket-modal.component';
import { PaymentModalComponent } from '@features/booking/components/payment-modal/payment-modal.component';
import { MissingDaysBannerComponent } from '@features/booking/components/missing-days-banner/missing-days-banner.component';
import { ExtraChargeModalComponent } from '@features/booking/components/extra-charge-modal/extra-charge-modal.component';
import { DashboardComponent } from '@features/dashboard/components/dashboard/dashboard.component';
import { DateUtilsService } from '@shared/services/data-utils.service';
import { HIconComponent, HIconName } from '../../shared/ui/h-icon/h-icon.component';
import { KpiCardComponent } from '../ui/kpi-card.component';
import { RoomCardCompactComponent } from '../ui/room-card-compact.component';
import { RackLayout, RoomFilterBarComponent } from '../ui/room-filter-bar.component';
import { AgendaPanelComponent, AgendaSummary } from '../ui/agenda-panel.component';
import { PageRefresh, ShellStateService } from '../shell/shell-state.service';
import { RackFilter, RackSection, RoomView, filterCounts, rackSections, toRoomViews } from '../logic/room-view';
import { computeKpis, kpiText, occupiedCardHint } from '../logic/kpis';
import { CardCounts, INITIAL_ORDER_STATE, OrderState, advanceOrder, unlockOrder } from '../logic/card-order';
import { balanceByRoom, formatMoney, receivableHint, withBalances } from '../logic/balance-due';
import { formatDayMonth, oldestRead } from '../logic/es-mx';
import { DEFAULT_FILTER, loadFilter, loadFolded, saveFilter, saveFolded } from '../logic/filter-memory';
import { RoomAction, quickAction } from '../logic/room-actions';
import { can, DENIED_CLEANING_TEXT } from '../logic/permissions';
import { onlyTenant } from '@features/booking/logic/tenant-rows';
import { tomorrowSummary } from '@features/booking/logic/reservation-list';
import { webRequestSummary } from '@features/booking/logic/web-request';
import { checkoutTimeLabel } from '@features/booking/logic/stay-account';
import { departuresTomorrow, roomGuests, todayAgenda, validReservations } from '../logic/today';

/**
 * `next` home ("Panel de operación"). Extends the classic page so every flow (check-in, check-out,
 * walk-in, extend stay, report failure, round, expense) keeps using the same handlers; only the
 * presentation of the rack is new. KPIs derive from signals the page already loads.
 */
@Component({
  selector: 'app-home-next',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, CheckinFormComponent, CheckoutFormComponent, RoomDetailModalComponent,
    GuestFormModalComponent, GuestListComponent, SkeletonComponent,
    ReservationManagerComponent, RoomChecklistModalComponent, ExpenseFormModalComponent, MaintenanceTicketModalComponent,
    HIconComponent, KpiCardComponent, RoomCardCompactComponent, RoomFilterBarComponent,
    AgendaPanelComponent, PaymentModalComponent, ExtraChargeModalComponent, MissingDaysBannerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home-next.component.html'
})
export class HomeNextComponent extends DashboardComponent {
  private readonly shellState = inject(ShellStateService);
  private readonly dates = inject(DateUtilsService);
  // Own names: the parent keeps its router and auth service private.
  private readonly nextRouter = inject(Router);
  private readonly nextAuth = inject(AuthService);

  /** Active card filter; 'all' means none (pressing the active card again clears it). */
  readonly rackFilter = signal<RackFilter>(DEFAULT_FILTER);
  readonly rackQuery = signal('');
  /** List by default on small screens, where a dense grid is hard to tap. */
  private readonly smallScreen = typeof matchMedia === 'function' && matchMedia('(max-width: 767.98px)').matches;
  readonly rackLayout = signal<RackLayout>(this.smallScreen ? 'list' : 'grid');
  /** On phones "Para hoy" shows the most urgent rows first and the rest behind "Ver más". */
  readonly agendaLimit = this.smallScreen ? 4 : Number.POSITIVE_INFINITY;
  /** On phones "Para hoy" starts collapsed to one line. */
  readonly agendaCollapsible = this.smallScreen;
  private readonly collapsed = signal<ReadonlySet<string>>(new Set());
  private filterRestored = false;

  /** Fail-closed: rows that do not carry the active company are never shown (the gateway already scopes by the token). */
  private readonly reservationRows = computed(() => onlyTenant(validReservations(this.adminService.reservations()), this.tenantService.activeTenantId()));
  /** Requests of the public site nobody has attended; hidden when there are none or reservations are unknown. */
  readonly webRequests = computed(() => {
    const s = webRequestSummary(this.reservationRows(), this.dates.todayStr);
    if (!s) return null;
    const title = s.count === 1 ? '1 solicitud web por atender' : `${s.count} solicitudes web por atender`;
    return { title, hint: s.nextArrival ? `${s.count === 1 ? 'Llega' : 'La más próxima llega'} el ${formatDayMonth(s.nextArrival)}` : '' };
  });
  /** Guests who arrive tomorrow, to send them a reminder; hidden when there are none. */
  readonly tomorrow = computed(() => {
    const s = tomorrowSummary(this.reservationRows());
    if (!s) return null;
    return { title: s.count === 1 ? '1 llegada mañana' : `${s.count} llegadas mañana`, hint: s.owed > 0 ? `Faltan ${formatMoney(s.owed)} por cobrar` : 'Todo pagado' };
  });
  /** Debts of guests who left owing money (ADMIN-authorised check-out) stay in "Por cobrar" until they are paid. */
  readonly roomViews = computed(() => withBalances(
    toRoomViews(onlyTenant(this.bookingService.roomsWithStatus(), this.tenantService.activeTenantId())),
    balanceByRoom(this.reservationRows(), { includeDeparted: true })));
  readonly kpis = computed(() => computeKpis({ rooms: this.roomViews(), reservationsKnown: this.reservationRows().length > 0 }));

  readonly availableValue = computed(() => kpiText(this.kpis().availableRooms));
  readonly occupiedValue = computed(() => kpiText(this.kpis().occupiedRooms));
  readonly occupiedNote = computed(() => occupiedCardHint(this.kpis()));
  readonly arrivalsValue = computed(() => kpiText(this.kpis().arrivalsToday));
  readonly departuresValue = computed(() => kpiText(this.kpis().departuresToday));
  readonly toCleanValue = computed(() => kpiText(this.kpis().roomsToClean));
  readonly receivableValue = computed(() => kpiText(this.kpis().roomsReceivable));
  readonly receivableNote = computed(() => { const t = this.kpis().receivableTotal; return t === null ? '' : receivableHint(t); });
  readonly ticketsValue = computed(() => kpiText(this.kpis().roomsWithOpenTicket));

  /** Display order: frozen once loaded, recomputed only when the data first loads or the user presses "Actualizar". */
  private readonly orderState = signal<OrderState>(INITIAL_ORDER_STATE);
  private readonly cardCounts = computed<CardCounts>(() => {
    const k = this.kpis();
    return { available: k.availableRooms, departures: k.departuresToday, arrivals: k.arrivalsToday, cleaning: k.roomsToClean,
      occupied: k.occupiedRooms, maintenance: k.roomsWithOpenTicket, receivable: k.roomsReceivable };
  });
  readonly summaryCards = computed(() => {
    const meta: Record<RackFilter, { label: string; icon: HIconName; value: string; hint: string }> = {
      all: { label: 'Todas', icon: 'grid', value: '', hint: '' },
      available: { label: 'Disponibles', icon: 'bed', value: this.availableValue(), hint: 'Listas' },
      departures: { label: 'Salen hoy', icon: 'logout', value: this.departuresValue(), hint: 'Por liberar' },
      arrivals: { label: 'Llegan hoy', icon: 'login', value: this.arrivalsValue(), hint: 'Con reserva' },
      cleaning: { label: 'Por limpiar', icon: 'brush', value: this.toCleanValue(), hint: 'Sucias' },
      occupied: { label: 'Ocupadas', icon: 'users', value: this.occupiedValue(), hint: this.occupiedNote() },
      maintenance: { label: 'Mantenimiento', icon: 'tool', value: this.ticketsValue(), hint: 'Con reporte' },
      receivable: { label: 'Por cobrar', icon: 'wallet', value: this.receivableValue(), hint: this.receivableNote() }
    };
    return this.orderState().order.map(key => ({ key, ...meta[key] }));
  });

  readonly rackGroups = computed(() => rackSections(this.roomViews(), this.rackFilter(), this.rackQuery()));
  private readonly searching = computed(() => this.rackQuery().trim() !== '');
  /** The number of rooms listed, only when "N libres de M" does not already say it. */
  readonly showListed = computed(() => this.searching() || !['all', 'available'].includes(this.rackFilter()));
  readonly filterTotals = computed(() => filterCounts(this.roomViews()));

  private readonly guests = computed(() => roomGuests(this.roomViews(), this.reservationRows(), this.dates.todayStr));
  guestOf(roomId: number): string { return this.guests().get(roomId) ?? ''; }

  /** Check-out time of each occupied room: the real time when stored, otherwise the hotel check-out time. */
  private readonly departureTimes = computed(() => {
    const out = new Map<number, string>();
    for (const r of this.reservationRows()) {
      const row = r as { room_id?: unknown; status?: unknown; check_out?: unknown };
      if (String(row.status ?? '').toLowerCase().trim() !== 'checked_in') continue;
      const id = Number(row.room_id);
      if (id > 0 && !out.has(id)) out.set(id, checkoutTimeLabel(row.check_out));
    }
    return out;
  });
  departureOf(roomId: number): string { return this.departureTimes().get(roomId) ?? ''; }
  actionOf(room: RoomView): RoomAction | null { return quickAction(room, this.nextAuth.currentUser()?.role); }

  /** `null` while reservations are unknown, so the panel says "Sin datos" instead of an empty day. */
  readonly agendaItems = computed(() => this.kpis().departuresToday === null ? null
    : todayAgenda(this.roomViews(), this.reservationRows(), this.dates.todayStr));

  /** Figures for the "Para hoy" panel when nothing is pending; reservations unknown (empty list) shows "—" for the count. */
  readonly agendaSummary = computed<AgendaSummary>(() => ({
    receivableTotal: this.kpis().receivableTotal,
    departuresTomorrow: this.kpis().departuresToday === null ? null : departuresTomorrow(this.reservationRows(), this.dates.todayStr)
  }));

  constructor() {
    super();
    // The shell's expense buttons only raise a flag; this page owns the modal.
    effect(() => {
      if (this.shellState.expensePending()) {
        this.shellState.expensePending.set(false);
        this.isExpenseModalOpen.set(true);
      }
    });
    // The reload button is in the top bar. Offered only while the rooms are on screen, as when it sat above them.
    const refresh: PageRefresh = {
      run: () => this.onUserRefresh(),
      busy: this.bookingService.loadingRooms,
      updatedAt: computed(() => oldestRead(this.bookingService.roomsLoadedAt(), this.adminService.reservationsLoadedAt()))
    };
    effect(() => {
      const roomsVisible = ['details', 'checkin', 'checkout_validation'].includes(this.viewMode());
      if (roomsVisible) this.shellState.offerRefresh(refresh);
      else this.shellState.withdrawRefresh(refresh);
    });
    inject(DestroyRef).onDestroy(() => this.shellState.withdrawRefresh(refresh));
    effect(() => {
      const input = {
        counts: this.cardCounts(),
        loading: this.bookingService.loadingRooms() || this.adminService.loadingReservations(),
        ready: this.roomViews().length > 0
      };
      const current = untracked(() => this.orderState());
      const next = advanceOrder(current, input);
      if (next !== current) this.orderState.set(next);
    });
    // Restore the last filter and folded room types once, only when both the user and the company are known (fail-closed, see filter-memory).
    effect(() => {
      const user = this.nextAuth.currentUser();
      const company = this.tenantService.activeTenantId();
      if (this.filterRestored || !user || !company) return;
      this.filterRestored = true;
      this.rackFilter.set(loadFilter(this.storage(), user.id, company));
      this.collapsed.set(loadFolded(this.storage(), user.id, company));
    });
  }

  private storage(): Storage | null {
    try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
  }

  /** The "Actualizar" button: reload, and let the cards reorder once the new data arrives. */
  onUserRefresh(): void {
    this.orderState.update(unlockOrder);
    this.refresh();
  }

  /** Card press: selects the filter, or clears it when it is already active. The choice is remembered per user and company. */
  onCardToggle(filter: RackFilter): void {
    const next: RackFilter = this.rackFilter() === filter ? 'all' : filter;
    this.rackFilter.set(next);
    saveFilter(this.storage(), this.nextAuth.currentUser()?.id, this.tenantService.activeTenantId(), next);
  }

  /**
   * Direct actions reuse the existing flows: the room is selected as when its detail opens, then the same
   * check-in form, check-out validation (payment rule included) or role-gated cleaning write runs.
   */
  async onRackAction(ev: { roomId: number; action: RoomAction }): Promise<void> {
    const room = this.bookingService.roomsWithStatus().find(r => Number(r.id) === ev.roomId);
    if (!room) return;
    if (ev.action === 'clean') {
      this.hotelService.selectRoom(room);
      await this.markRoomAsClean();
      return;
    }
    await this.onSelectRoom(room);
    if (ev.action === 'checkin') this.viewMode.set('checkin');
    else await this.startCheckoutProcess();
  }

  /** A search always shows what it finds, even inside a folded type. */
  isCollapsed(key: string): boolean { return !this.searching() && this.collapsed().has(key); }
  /** Nothing to fold: the type has no rooms listed, or a search keeps it open. */
  isFixed(group: RackSection): boolean { return this.searching() || group.rooms.length === 0; }

  toggleRackGroup(key: string): void {
    const next = new Set(this.collapsed());
    if (!next.delete(key)) next.add(key);
    this.collapsed.set(next);
    saveFolded(this.storage(), this.nextAuth.currentUser()?.id, this.tenantService.activeTenantId(), next);
  }

  clearRackFilters(): void {
    this.onCardToggle(this.rackFilter());
    this.rackQuery.set('');
  }

  async onRackSelect(roomId: number): Promise<void> {
    const room = this.bookingService.roomsWithStatus().find(r => Number(r.id) === roomId);
    if (room) await this.onSelectRoom(room);
  }

  onRackReport(roomId: number): void {
    const room = this.bookingService.roomsWithStatus().find(r => Number(r.id) === roomId);
    if (room) this.openMaintenanceReport(room);
  }

  /**
   * Operating rules: faults are resolved only from the `next` maintenance board, where the role is checked and a
   * room is freed only after its last fault. The classic monitor modal (no role check, frees the room after any
   * resolution) is not opened from here.
   */
  onMaintenanceSelect(_roomId: number): void {
    void this.nextRouter.navigate(['/dashboard/mantenimiento']);
  }

  /** Classic "Finalizar mantenimiento" button of the room detail: it would free the room without the rules. Sends the user to the board. */
  override async handleFinishMaintenance(): Promise<void> {
    this.hotelService.clearSelection();
    await this.nextRouter.navigate(['/dashboard/mantenimiento']);
  }

  /** Classic "Finalizar limpieza" button of the room detail: same write, but only for the roles that may clean. */
  override async markRoomAsClean(): Promise<void> {
    if (!can(this.nextAuth.currentUser()?.role, 'finishCleaning')) {
      alert(DENIED_CLEANING_TEXT);
      return;
    }
    await super.markRoomAsClean();
  }
}
