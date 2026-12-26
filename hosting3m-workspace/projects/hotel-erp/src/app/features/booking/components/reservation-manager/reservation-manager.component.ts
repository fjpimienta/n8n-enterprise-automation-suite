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
import { BRAND } from '../../../../brand/brand';
import { pdfFooterFields } from '../../../../brand/payment-footer';
import { friendlyError } from '@features/finance/logic/gateway-error';

/** Covers the retries of `loadReservations()` (5 waits of 4 s) plus slow answers. */
const LOAD_TIMEOUT_MS = 45000;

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
  readonly groupPay = signal<{ name: string; count: number; total: number; paid: number; balance: number } | null>(null);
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
        const checkOutStr = String(r.check_out).split(/[ T]/)[0];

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

  // Verifica si un huésped se pasó de su fecha de salida
  isOverstay(res: any): boolean {
    if (res.status !== 'checked_in' || !res.check_out) return false;
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const outStr = String(res.check_out).split(/[ T]/)[0];
    return outStr < todayStr;
  }

  paginatedReservations = computed(() => {
    const startIndex = (this.visiblePage() - 1) * this.itemsPerPage;
    return this.filteredReservations().slice(startIndex, startIndex + this.itemsPerPage);
  });

  totalPages = computed(() => Math.ceil(this.filteredReservations().length / this.itemsPerPage));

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
    void this.reload();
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

    // 💡 LÓGICA DE ESTADO (Soft-Booking vs Hard-Booking)
    // Si alguna de las reservas seleccionadas está 'pending', es una Cotización.
    const isPending = rawReservations.some((r: any) => r.status === 'pending');
    const requiresInvoice = rawReservations.some((r: any) => r.is_invoiced === true);

    const foliosStr = Array.from(ids).join(', ');

    // Construimos el Título Dinámico
    let documentTitle = isPending ? 'PRESUPUESTO DE HOSPEDAJE' : 'COMPROBANTE DE RESERVA';
    if (requiresInvoice) {
      documentTitle += ' (INCLUYE IMPUESTOS)';
    }

    // Construimos el prefijo del archivo
    const filePrefix = isPending ? 'Cotizacion' : 'Reserva';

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

      ...pdfFooterFields()
    };

    this.pdfService.generate(pdfConfig);
  }

  async bulkPayment() {
    const ids = this.selectedIds();
    if (ids.size === 0) return;

    // 🛠️ FIX 1: Filtrar registros fantasmas (cancelados o expirados) ANTES de procesar pagos
    const selectedRes = this.adminService.reservations().filter((r: any) =>
      ids.has(r.id) && r.status !== 'cancelled' && r.status !== 'checked_out'
    );

    // 🛠️ FIX 2: Si por alguna razón la selección solo tenía basura, abortamos y limpiamos
    if (selectedRes.length === 0) {
      alert('Las reservas seleccionadas ya no están activas o fueron canceladas.');
      this.selectedIds.set(new Set());
      return;
    }

    const clientName = selectedRes[0]?.hotel_guests_data?.full_name || selectedRes[0]?.guest_name || 'Grupo';

    // 1. Calcular deuda total del grupo seleccionado (solo los activos)
    let totalDeuda = 0;
    let totalPagado = 0;
    selectedRes.forEach(r => {
      totalDeuda += (Number(r.total_amount) || 0);
      totalPagado += (Number(r.amount_paid) || 0);
    });

    const saldoRestante = totalDeuda - totalPagado;

    if (saldoRestante <= 0) {
      alert('Las habitaciones seleccionadas ya están liquidadas.');
      this.selectedIds.set(new Set()); // Auto-limpieza por buena práctica
      return;
    }

    // 2. Open the shared payment modal (amount + method) for the group.
    if (!hasTenant(this.tenantService.activeTenantId())) {
      alert('❌ No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
      return;
    }
    this.groupPay.set({ name: clientName, count: selectedRes.length, total: totalDeuda, paid: totalPagado, balance: saldoRestante });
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

  async submitGroupPayment(v: PaymentSubmit): Promise<void> {
    const ctx = this.groupPay();
    if (!ctx || this.groupPaySubmitting()) return;
    const check = validatePayment({ amount: v.amount, balance: ctx.balance, method: v.method, tenantId: this.tenantService.activeTenantId() });
    if (!check.ok) { this.groupPayError.set(check.error); return; }
    // Same selection as when the modal opened (cancelled/checked-out rows stay out).
    const selectedRes = this.adminService.reservations().filter((r: any) =>
      this.selectedIds().has(r.id) && r.status !== 'cancelled' && r.status !== 'checked_out');
    if (!selectedRes.length) { this.groupPayError.set('Las reservas seleccionadas ya no están activas.'); return; }

    this.groupPaySubmitting.set(true);
    this.groupPayError.set('');
    let remainingAbono = check.value.amount;

    try {
      // 3. 🧠 Distribución Financiera en Cascada (Waterfall) - Solo procesa reservas válidas
      for (const res of selectedRes) {
        const currentTotal = Number(res.total_amount) || 0;
        const currentPaid = Number(res.amount_paid) || 0;
        const debt = currentTotal - currentPaid;

        let paymentForThisRoom = 0;
        if (remainingAbono > 0 && debt > 0) {
          paymentForThisRoom = Math.min(remainingAbono, debt);
          remainingAbono -= paymentForThisRoom;
        }

        // 4. Procesar pago en el servicio (forceConfirm = true para activar todo el grupo)
        await this.bookingService.registerPayment(res, paymentForThisRoom, true, check.value.method);
      }

      this.groupPaySuccess.set(`Pago de $${check.value.amount.toFixed(2)} (${methodLabel(check.value.method)}) distribuido y habitaciones confirmadas.`);
      this.adminService.loadReservations();
      this.hotelService.clearSelection();

    } catch (e) {
      console.error(e);
      this.groupPayError.set(friendlyError(e, 'Ocurrió un error al procesar el pago grupal.'));
    } finally {
      this.groupPaySubmitting.set(false);
    }
  }

  private mapToPdfItems(reservations: any[]): any[] {
    const groups: any = {};

    reservations.forEach(res => {
      const room = this.bookingService.rooms().find((r: any) => r.id === res.room_id);
      const type = room?.type ? room.type.toLowerCase() : 'estándar';
      const formattedType = type.charAt(0).toUpperCase() + type.slice(1);
      const roomNumber = room?.room_number || 'S/N';

      const inDateStr = String(res.check_in).split(/[ T+]/)[0];
      const outDateStr = String(res.check_out).split(/[ T+]/)[0];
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
    const guestName = reservation.hotel_guests_data?.full_name || reservation.guest_name || 'este huésped';

    const confirm = window.confirm(
      `🔔 ATENCIÓN: Aprobación de Reserva Web\n\n` +
      `Huésped: ${guestName}\n` +
      `Estancia: ${new Date(reservation.check_in).toLocaleDateString()} al ${new Date(reservation.check_out).toLocaleDateString()}\n\n` +
      `⚠️ IMPORTANTE: ¿Ya validaste la recepción del anticipo o pago total?\n\n` +
      `Al presionar 'Aceptar', la habitación quedará OFICIALMENTE CONFIRMADA y bloqueada en el inventario. No confirmes si el pago sigue pendiente.`
    );

    if (!confirm) return;

    try {
      await this.bookingService.confirmPendingReservation(reservation.id);
      alert('✅ Reserva web confirmada exitosamente en el calendario.');
      this.adminService.loadReservations();
      this.bookingService.loadRooms();
    } catch (error) {
      alert('❌ Error al confirmar la reserva.');
    }
  }
}