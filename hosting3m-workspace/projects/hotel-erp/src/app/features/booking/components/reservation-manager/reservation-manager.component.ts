import { Component, inject, signal, computed, OnInit, OnDestroy, effect, untracked, EventEmitter, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { ReservationFormComponent } from '../reservation-form/reservation-form.component';
import { AdminService } from '@features/admin/services/admin.service';
import { HotelService } from '@features/dashboard/services/hotel.service';
import { BookingService } from '@features/booking/services/booking.service';
import { PdfExportService } from 'ui-pdf-export';
import { AuthService, TenantService } from 'core-auth';
import { canModifyReservation } from '../../logic/reservation-rules';
import { PaymentModalComponent, PaymentSubmit } from '../payment-modal/payment-modal.component';
import { hasTenant, methodLabel, validatePayment } from '../../logic/payment-form';
import { ReservationStage, reservationStage } from '../../logic/reservation-stage';
import { balanceOf } from '../../../../next/logic/balance-due';
import { GroupTotals, distributePayment, groupTotals, payable } from '../../logic/group-payment';
import { EMPTY_FILTER, ListFilter, STATUS_FILTER_OPTIONS, StatusFilter, filterReservations, isFiltering, isOverstay, statusLabel } from '../../logic/reservation-list';
import { WebRequestInfo, isWebRequest, webRequestInfo } from '../../logic/web-request';
import { reservationMessage, whatsappUrl } from '../../logic/whatsapp-message';
import { CollectionMethod } from '@features/finance/services/payment-ledger.service';
import { bookingDay } from '@features/finance/logic/cash-ledger';
import { BRAND } from '../../../../brand/brand';
import { pdfFooterFields } from '../../../../brand/payment-footer';
import { formatDay, friendlyError } from '@features/finance/logic/gateway-error';

/** Covers the retries of `loadReservations()` (5 waits of 4 s) plus slow answers. */
const LOAD_TIMEOUT_MS = 45000;

/** Reservations of an open group payment and their balance as last read. */
interface GroupTarget extends GroupTotals {
  ids: number[];
  name: string;
  rooms: string;
  /** Amount to prefill; `null` = the whole balance. */
  suggested: number | null;
}

@Component({
  selector: 'app-reservation-manager',
  standalone: true,
  imports: [CommonModule, ReservationFormComponent, PaymentModalComponent],
  templateUrl: './reservation-manager.component.html'
})
export class ReservationManagerComponent implements OnInit, OnDestroy {
  public adminService = inject(AdminService);
  public hotelService = inject(HotelService);
  private bookingService = inject(BookingService);
  private pdfService = inject(PdfExportService);
  public tenantService = inject(TenantService);
  private auth = inject(AuthService, { optional: true });
  private route = inject(ActivatedRoute, { optional: true });
  /** `?res=<id>` (from the calendar): the reservation to open once the list is loaded. */
  private pendingOpenId = Number(this.route?.snapshot.queryParamMap.get('res')) || 0;

  @Output() onSaved = new EventEmitter<void>();
  @Output() onClose = new EventEmitter<void>();

  selectedIds = signal<Set<number>>(new Set());
  selectedReservation = signal<any | null>(null);

  // Group payment (shared payment modal)
  readonly groupPay = signal<GroupTarget | null>(null);
  readonly groupPaySubmitting = signal(false);
  readonly groupPayError = signal('');
  readonly groupPaySuccess = signal('');

  // Estados de interfaz
  isLoading = signal(true);
  private readonly timedOut = signal(false);
  /** The list could not be read: an error with a retry is shown instead of "no reservations" or old rows. */
  readonly loadFailed = computed(() => this.timedOut() || this.adminService.reservationsError());
  private loadTimer?: ReturnType<typeof setTimeout>;

  currentPage = signal(1);
  itemsPerPage = 8;

  filteredReservations = computed(() => {
    const all = this.adminService.reservations();
    const selectedRoom = this.hotelService.selectedRoom();

    // 🚨 FECHA BLINDADA (Hora local) para limpieza automática
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const todayStr = `${year}-${month}-${day}`;

    const currentRes = all.filter((r: any) => {
      // 1. Filtrar por habitación si hay una seleccionada
      if (selectedRoom && r.room_id !== selectedRoom.id) return false;

      // 2. 🛠️ REGLA DE NEGOCIO: Mostrar pending, confirmed, y AHORA TAMBIÉN checked_in
      if (r.status !== 'confirmed' && r.status !== 'pending' && r.status !== 'checked_in') {
        return false;
      }

      // 3. 🧹 LIMPIEZA DE PIPELINE Y PREVENCIÓN DE LIMBO
      if (r.check_out) {
        const checkOutStr = bookingDay(r.check_out);

        if (r.status === 'checked_in') {
          // 🚨 RESCATE DEL LIMBO: Si el huésped está físicamente adentro, NUNCA lo ocultamos.
          // Esto nos permite ver los "Overstays" (Salidas demoradas) y poder ampliar su fecha.
          return true;
        } else {
          // Es pending o confirmed. Si la fecha de salida ya pasó y nunca llegó, es un fantasma real.
          if (checkOutStr < todayStr) return false;
        }
      }

      return true;
    });

    // 4. Ordenar cronológicamente (las más próximas primero)
    const sorted = currentRes.sort((a: any, b: any) => {
      return new Date(a.check_in).getTime() - new Date(b.check_in).getTime();
    });

    return sorted;
  });

  /** `?estado=web` (from the panel) opens the list with that filter. */
  readonly filter = signal<ListFilter>({ ...EMPTY_FILTER, status: this.asStatus(this.route?.snapshot.queryParamMap.get('estado') ?? '') });
  readonly filtering = computed(() => isFiltering(this.filter()));
  readonly statusOptions = STATUS_FILTER_OPTIONS;
  readonly isOverstay = (res: any): boolean => isOverstay(res);
  readonly statusLabel = (res: any): string => statusLabel(res);
  readonly stage = (res: any): ReservationStage => reservationStage(res);
  readonly web = (res: any): WebRequestInfo | null => webRequestInfo(res);
  readonly balance = (res: any): number => balanceOf(res);
  /** Hotel calendar day of a stored date, the same one the filters use. */
  readonly day = (value: unknown): string => bookingDay(value);

  /** What the list shows: the active reservations that match the search and filters. */
  readonly visibleReservations = computed(() =>
    filterReservations<any>(this.filteredReservations(), this.filter(), r => this.getRoomNumber(r.room_id)));

  setFilter(change: Partial<ListFilter>) {
    this.filter.update(f => ({ ...f, ...change }));
    this.currentPage.set(1);
  }

  asStatus(value: string): StatusFilter { return STATUS_FILTER_OPTIONS.find(o => o.value === value)?.value ?? 'all'; }

  clearListFilter() { this.setFilter(EMPTY_FILTER); }

  paginatedReservations = computed(() => {
    const startIndex = (this.visiblePage() - 1) * this.itemsPerPage;
    return this.visibleReservations().slice(startIndex, startIndex + this.itemsPerPage);
  });

  totalPages = computed(() => Math.ceil(this.visibleReservations().length / this.itemsPerPage));

  /** `currentPage` limited to the pages that exist: editing filters by room and can leave fewer pages. */
  visiblePage = computed(() => Math.min(this.currentPage(), Math.max(this.totalPages(), 1)));

  private readonly openFromLink = effect(() => {
    if (!this.pendingOpenId) return;
    const found = this.adminService.reservations().find((r: any) => Number(r.id) === this.pendingOpenId);
    if (!found) return;
    this.pendingOpenId = 0;
    untracked(() => this.editReservation(found));
  });

  ngOnInit() {
    void this.reload().then(() => {
      // On a phone the form comes first: whoever comes for a filtered list must land on the list.
      if (this.filter().status !== 'all') setTimeout(() => document.getElementById('res-list')?.scrollIntoView?.({ block: 'start' }));
    });
    if (this.bookingService.rooms().length === 0) {
      this.bookingService.loadRooms();
    }
  }

  /**
   * Reads the reservations and shows the spinner until that read ends, whatever the list held before: another screen
   * may have filled it already, and group payments must not start from out-of-date amounts.
   */
  async reload(): Promise<void> {
    this.isLoading.set(true);
    this.timedOut.set(false);
    clearTimeout(this.loadTimer);
    this.loadTimer = setTimeout(() => {
      this.timedOut.set(true);
      this.isLoading.set(false);
    }, LOAD_TIMEOUT_MS);
    try {
      await this.adminService.loadReservations();
    } finally {
      clearTimeout(this.loadTimer);
      this.timedOut.set(false);
      this.isLoading.set(false);
    }
  }

  ngOnDestroy() {
    this.clearFilters();
    clearTimeout(this.loadTimer);
  }

  getRoomNumber(id: number): string {
    const found = this.bookingService.rooms().find((r: any) => r.id === id);
    return found ? found.room_number : 'N/A';
  }

  /** The list of tomorrow's arrivals sends reminders; a web request nobody has attended still gets its first message. */
  isReminder(res: any): boolean { return this.filter().status === 'tomorrow' && !isWebRequest(res); }

  /** Reminders opened on this visit, so the same guest is not written to twice. Whether it was sent is only known in WhatsApp. */
  readonly remindersOpened = signal<ReadonlySet<number>>(new Set());
  onWhatsapp(res: any): void {
    if (this.isReminder(res)) this.remindersOpened.update(ids => new Set(ids).add(Number(res.id)));
  }
  whatsappLabel(res: any): string {
    if (!this.isReminder(res)) return 'Enviar por WhatsApp';
    return this.remindersOpened().has(Number(res.id)) ? 'Recordatorio abierto' : 'Enviar recordatorio';
  }

  /** Chat with the message already written; '' without a usable phone or when the stay already started. */
  whatsapp(res: any): string {
    const roomType = this.bookingService.rooms().find((r: any) => Number(r.id) === Number(res.room_id))?.type;
    const text = reservationMessage(res, { hotel: BRAND.hotelName, roomType, reminder: this.isReminder(res) });
    if (!text) return '';
    return whatsappUrl(webRequestInfo(res)?.phone, text) || whatsappUrl(res.hotel_guests_data?.phone || res.guest_phone, text);
  }

  nextPage() {
    if (this.visiblePage() < this.totalPages()) this.currentPage.set(this.visiblePage() + 1);
  }

  prevPage() {
    if (this.visiblePage() > 1) this.currentPage.set(this.visiblePage() - 1);
  }

  /** Role/date gate of edit, move and extend (non-ADMIN cannot touch a reservation whose check-out is before today). */
  modifyDecision(res: any) { return canModifyReservation(this.auth?.currentUser()?.role, res?.check_out); }
  canModify(res: any): boolean { return this.modifyDecision(res).ok; }
  modifyTitle(res: any): string { const d = this.modifyDecision(res); return d.ok ? 'Editar' : d.error; }

  editReservation(res: any) {
    const decision = this.modifyDecision(res);
    if (!decision.ok) { alert(decision.error); return; }
    const room = this.bookingService.rooms().find(r => r.id === res.room_id);
    if (room) {
      this.hotelService.selectRoom(room);
    }
    this.selectedReservation.set(res);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  onReservationSaved() {
    this.selectedReservation.set(null);
    this.hotelService.selectRoom(null as any);
    this.adminService.loadReservations();
    this.bookingService.loadRooms();
    this.onSaved.emit();
  }

  focusNewReservation() {
    this.selectedReservation.set(null);
    this.hotelService.selectRoom(null as any);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  toggleSelection(id: number, event: any) {
    const current = new Set(this.selectedIds());
    if (event.target.checked) current.add(id);
    else current.delete(id);
    this.selectedIds.set(current);
  }

  toggleAll(event: any) {
    const current = new Set(this.selectedIds());
    const visibleItems = this.paginatedReservations();

    if (event.target.checked) {
      visibleItems.forEach(r => current.add(r.id));
    } else {
      visibleItems.forEach(r => current.delete(r.id));
    }
    this.selectedIds.set(current);
  }

  isAllSelected(): boolean {
    const visibleItems = this.paginatedReservations();
    if (visibleItems.length === 0) return false;
    return visibleItems.every(r => this.selectedIds().has(r.id));
  }

  printSelected() {
    const ids = this.selectedIds();
    if (ids.size === 0) {
      alert('Seleccione al menos una reserva para imprimir.');
      return;
    }

    const rawReservations = this.adminService.reservations().filter((r: any) =>
      ids.has(r.id) && r.status !== 'cancelled' && r.status !== 'checked_out'
    );

    if (rawReservations.length === 0) {
      alert('Las reservas seleccionadas ya no están activas o fueron canceladas.');
      this.selectedIds.set(new Set()); // Limpiamos el estado colgante
      return;
    }
    const reportItems = this.mapToPdfItems(rawReservations);
    const clientName = rawReservations[0]?.hotel_guests_data?.full_name || rawReservations[0]?.guest_name || 'Cliente Mostrador';

    // A document is a reservation receipt only when every booking in it is paid in full (or already in house).
    const stages = rawReservations.map(reservationStage);
    const totals = groupTotals(rawReservations);
    const paid = Math.round((totals.total - totals.balance) * 100) / 100; // old bookings marked paid count as covered
    const isOpen = stages.some(x => x === 'pending' || x === 'prereservation');
    const isPrereservation = isOpen && paid > 0;
    const requiresInvoice = rawReservations.some((r: any) => r.is_invoiced === true);

    const foliosStr = Array.from(ids).join(', ');

    // Construimos el Título Dinámico
    let documentTitle = isPrereservation ? 'PRERRESERVA DE HOSPEDAJE' : isOpen ? 'PRESUPUESTO DE HOSPEDAJE' : 'COMPROBANTE DE RESERVA';
    if (requiresInvoice) {
      documentTitle += ' (INCLUYE IMPUESTOS)';
    }

    // Construimos el prefijo del archivo
    const filePrefix = isPrereservation ? 'Prerreserva' : isOpen ? 'Cotizacion' : 'Reserva';

    const pdfConfig: any = {
      fileName: `${filePrefix}_${clientName.replace(/\s+/g, '_')}_Folio_${foliosStr}`,
      title: documentTitle,
      companyName: BRAND.hotelName,
      companyAddress: BRAND.address,
      clientName: clientName,
      clientSubtitle: `Folio(s) de Reserva: ${foliosStr}`,
      items: reportItems,

      // Control Fiscal de la librería ui-pdf-export
      taxRate: requiresInvoice ? 0.16 : 0,
      ishRate: requiresInvoice ? 0.02 : 0,
      showTaxes: requiresInvoice,
      showValidity: isOpen && !isPrereservation, // "Cotización válida por 15 días" is only true for a quote
      ...(totals.balance > 0 && paid > 0 ? { amountPaid: paid } : {}),

      ...pdfFooterFields()
    };

    this.pdfService.generate(pdfConfig);
  }

  async bulkPayment() {
    const ids = this.selectedIds();
    if (ids.size === 0) return;

    this.openPayment(this.adminService.reservations().filter((r: any) => ids.has(r.id)));
  }

  /** Opens the payment window for one or more reservations. */
  openPayment(rows: any[]) {
    const selectedRes = payable(rows);

    // 🛠️ FIX 2: Si por alguna razón la selección solo tenía basura, abortamos y limpiamos
    if (selectedRes.length === 0) {
      alert('Las reservas seleccionadas ya no están activas o fueron canceladas.');
      this.selectedIds.set(new Set());
      return;
    }

    const target = this.groupTarget(selectedRes);

    if (target.balance <= 0) {
      alert('Las habitaciones seleccionadas ya están liquidadas.');
      this.selectedIds.set(new Set()); // Auto-limpieza por buena práctica
      return;
    }

    // 2. Open the shared payment modal (amount + method) for the group.
    if (!hasTenant(this.tenantService.activeTenantId())) {
      alert('❌ No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
      return;
    }
    this.groupPay.set(target);
    this.groupPayError.set('');
    this.groupPaySuccess.set('');
  }

  closeGroupPayment(): void {
    if (this.groupPaySubmitting()) return;
    const done = !!this.groupPaySuccess();
    this.groupPay.set(null);
    this.groupPayError.set('');
    this.groupPaySuccess.set('');
    if (done) this.selectedIds.set(new Set());
  }

  private groupTarget(rows: any[], suggested: number | null = null): GroupTarget {
    return {
      ids: rows.map(r => Number(r.id)),
      name: rows[0]?.hotel_guests_data?.full_name || rows[0]?.guest_name || 'Grupo',
      rooms: rows.map(r => this.getRoomNumber(r.room_id)).join(', '),
      suggested,
      ...groupTotals(rows)
    };
  }

  /**
   * Distributes one payment over the selected reservations. Every attempt starts from the balances stored on the server,
   * never from the listed rows: after an attempt that stopped half way, a retry must not charge again what was recorded.
   */
  async submitGroupPayment(v: PaymentSubmit): Promise<void> {
    const ctx = this.groupPay();
    if (!ctx || this.groupPaySubmitting()) return;
    const check = validatePayment({ amount: v.amount, balance: ctx.balance, method: v.method, tenantId: this.tenantService.activeTenantId() });
    if (!check.ok) { this.groupPayError.set(check.error); return; }

    this.groupPaySubmitting.set(true);
    this.groupPayError.set('');
    try {
      let rows: any[];
      try {
        rows = payable(await this.bookingService.readBookings(ctx.ids));
      } catch (e) {
        console.error(e);
        this.groupPayError.set('No se pudo verificar el saldo actual. No se registró ningún cobro; intente de nuevo.');
        return;
      }
      if (!rows.length) { this.groupPayError.set('Las reservas seleccionadas ya no están activas.'); return; }
      const current = this.groupTarget(rows);
      if (current.balance !== ctx.balance) {
        this.groupPay.set({ ...current, suggested: Math.min(check.value.amount, current.balance) });
        this.groupPayError.set('El saldo cambió desde que abrió esta ventana. No se registró ningún cobro; revise el monto y confirme de nuevo.');
        void this.adminService.loadReservations();
        return;
      }
      await this.applyGroupPayment(rows, check.value.amount, check.value.method);
    } finally {
      this.groupPaySubmitting.set(false);
    }
  }

  private async applyGroupPayment(rows: any[], amount: number, method: CollectionMethod): Promise<void> {
    const paidRooms: string[] = [];
    const confirmed: string[] = [];
    const partial: string[] = [];
    let recorded = 0;
    let room = '';
    try {
      for (const step of distributePayment(rows, amount)) {
        room = this.getRoomNumber(step.row.room_id);
        await this.bookingService.registerPayment(step.row, step.amount, method);
        paidRooms.push(room);
        const owed = Math.round((balanceOf(step.row) - step.amount) * 100) / 100;
        if (step.row.status !== 'checked_in') (owed > 0 ? partial : confirmed).push(owed > 0 ? `Hab. ${room} (faltan $${owed.toFixed(2)})` : `Hab. ${room}`);
        recorded = Math.round((recorded + step.amount) * 100) / 100;
      }
      this.groupPaySuccess.set(`Pago de $${amount.toFixed(2)} (${methodLabel(method)}) registrado.` +
        (confirmed.length ? ` Reserva confirmada: ${confirmed.join(', ')}.` : '') +
        (partial.length ? ` Prerreserva: ${partial.join(', ')}.` : ''));
      this.hotelService.clearSelection();
    } catch (e) {
      console.error(e);
      const left = Math.round((amount - recorded) * 100) / 100;
      const reason = friendlyError(e, 'Ocurrió un error al procesar el pago.');
      // Show the balances as they are now. If this read fails too, the next attempt compares them again before charging.
      const now = await this.bookingService.readBookings(rows.map(r => r.id)).then(payable, () => null);
      if (now?.length) {
        const target = this.groupTarget(now);
        this.groupPay.set({ ...target, suggested: Math.min(left, target.balance) });
      }
      this.groupPayError.set(recorded > 0
        ? `Se registraron $${recorded.toFixed(2)} (Hab. ${paidRooms.join(', ')}). Falló la Hab. ${room}: ${reason} Faltan $${left.toFixed(2)}; lo ya registrado no se vuelve a cobrar.`
        : `Falló la Hab. ${room}: ${reason}`);
    }
    void this.adminService.loadReservations();
  }

  private mapToPdfItems(reservations: any[]): any[] {
    const groups: any = {};

    reservations.forEach(res => {
      const room = this.bookingService.rooms().find((r: any) => r.id === res.room_id);
      const type = room?.type ? room.type.toLowerCase() : 'estándar';
      const formattedType = type.charAt(0).toUpperCase() + type.slice(1);
      const roomNumber = room?.room_number || 'S/N';

      const inDateStr = bookingDay(res.check_in);
      const outDateStr = bookingDay(res.check_out);
      const checkInDate = new Date(`${inDateStr}T12:00:00`);
      const checkOutDate = new Date(`${outDateStr}T12:00:00`);

      const dateOptions: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' };
      const strIn = checkInDate.toLocaleDateString('es-MX', dateOptions);
      const strOut = checkOutDate.toLocaleDateString('es-MX', dateOptions);
      const dateRangeStr = `Del ${strIn} al ${strOut}`;

      const s = checkInDate.getTime();
      const e = checkOutDate.getTime();

      let nights = Math.round((e - s) / (1000 * 3600 * 24));
      if (nights < 1) nights = 1;

      // 🧠 EXTRACCIÓN INVERSA PARA LA LIBRERÍA DE PDF
      const finalTotalStored = Number(res.total_amount) || 0;
      const requiresInvoice = res.is_invoiced === true;

      // Si la reserva exige factura, la BD ya tiene el total inflado (+18%). 
      // Debemos darle a la librería el subtotal base para que su "auto-calculadora" cuadre.
      const baseTotalPerRoom = finalTotalStored;
      const baseDailyRate = baseTotalPerRoom / nights;

      // Llave estricta
      const key = `${type}-${baseDailyRate.toFixed(4)}-${nights}-${s}-${e}-${requiresInvoice}`;

      if (!groups[key]) {
        groups[key] = {
          concept: `Habitación ${formattedType}`,
          roomNumbers: [roomNumber],
          dateRange: dateRangeStr,
          description: `Hab: ${roomNumber}\n${dateRangeStr}`,
          dailyRate: baseDailyRate, // Enviamos NETO puro
          nights: nights,
          quantity: 1,
          unitPrice: baseTotalPerRoom, // Enviamos NETO puro
          total: baseTotalPerRoom      // Enviamos NETO puro
        };
      } else {
        groups[key].quantity += 1;
        groups[key].total += baseTotalPerRoom;
        groups[key].roomNumbers.push(roomNumber);
        groups[key].description = `Hab: ${groups[key].roomNumbers.join(', ')}\n${groups[key].dateRange}`;
      }
    });

    return Object.values(groups);
  }

  clearFilters() {
    this.selectedReservation.set(null);
    this.hotelService.selectRoom(null as any);
  }

  cancelTitle(res: any): string { const d = this.modifyDecision(res); return d.ok ? 'Cancelar Reserva' : d.error; }

  async cancelReservation(reservation: any) {
    const allowed = this.modifyDecision(reservation);
    if (!allowed.ok) { alert(allowed.error); return; }
    const confirm = window.confirm(`¿Cancelar la reserva de ${reservation.hotel_guests_data?.full_name || 'este huésped'}?`);
    if (!confirm) return;

    try {
      await this.bookingService.cancelReservation(reservation.id);
      alert('✅ Reserva cancelada.');

      // 🛠️ FIX: Eliminar del Set de selección para evitar impresión fantasma
      this.selectedIds.update(set => {
        set.delete(reservation.id);
        return new Set(set);
      });

      this.adminService.loadReservations();
    } catch (error) {
      alert('❌ ' + (error instanceof Error && error.message ? error.message : 'Error al cancelar.'));
    }
  }

  async confirmReservation(reservation: any) {
    const allowed = this.modifyDecision(reservation);
    if (!allowed.ok) { alert(allowed.error); return; }
    const guestName = reservation.hotel_guests_data?.full_name || reservation.guest_name || 'este huésped';
    const total = Number(reservation.total_amount) || 0;
    const paid = Number(reservation.amount_paid) || 0;

    const confirm = window.confirm(
      `¿Confirmar la reserva #${reservation.id}?\n\n` +
      `Huésped: ${guestName}\n` +
      `Habitación: ${this.getRoomNumber(reservation.room_id)}\n` +
      `Estancia: ${formatDay(bookingDay(reservation.check_in))} al ${formatDay(bookingDay(reservation.check_out))}\n` +
      (total > 0
        ? `Total: $${total.toFixed(2)} · Pagado: $${paid.toFixed(2)}\n\n`
        : `⚠️ No tiene precio capturado. Edítela para indicar el total.\n\n`) +
      `Confirmar no registra ningún cobro.`
    );

    if (!confirm) return;

    try {
      await this.bookingService.confirmPendingReservation(reservation.id);
      alert('✅ Reserva confirmada.');
      this.adminService.loadReservations();
      this.bookingService.loadRooms();
    } catch (error) {
      alert('❌ ' + (error instanceof Error && error.message ? error.message : 'Error al confirmar la reserva.'));
    }
  }
}