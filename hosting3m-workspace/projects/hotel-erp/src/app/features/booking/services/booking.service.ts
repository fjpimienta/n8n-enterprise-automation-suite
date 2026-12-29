import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { lastValueFrom } from 'rxjs';
import { ApiResponse } from '@core/interfaces/api-response.interface';
import { AdminService } from '@features/admin/services/admin.service';
import { ReportService } from '@features/finance/services/report.service';
import { PaymentLedgerService } from '@features/finance/services/payment-ledger.service';
import { environment } from '@env/environment';
import { Guest, Room, RoomGroup } from '@core/models/hotel.types';
import { AuthService, TenantService } from 'core-auth';
import { hasTenant, validatePayment } from '../logic/payment-form';
import { inTenant } from '../logic/tenant-rows';
import { fetchAllPages } from '../../admin/logic/paged-fetch';
import { hasMergeNote, planMerge } from '../../admin/logic/guest-directory';
import { StayRow, findConflicts } from '../logic/overlap';
import { canModifyReservation, previousDayOf, validateReservationDates } from '../logic/reservation-rules';
import { assertWritten, readRows, throwIfGatewayError } from '../../finance/logic/gateway-error';
import { statusForPayment } from '../logic/reservation-stage';
import { keepWebNote } from '../logic/web-request';
import { bookingDay, collectedBefore, explicitCollected, todayInMexico } from '../../finance/logic/cash-ledger';
import { checkBackdate, dayOfInput } from '../logic/backdate';
import { CompletedStayValue, noShowClose, paymentStatusOf } from '../logic/backfill';
import { toStoredTimestamp } from '../logic/stay-capture';
import { validateMove } from '../logic/move-rules';
import { can } from '../../../next/logic/permissions';
import { PeriodCloseService } from '../../period-close/services/period-close.service';
import { currentClosedThrough } from '../../period-close/logic/period-close';
import { pickActiveStay, pickReleasableStay } from '../logic/active-booking';
import { balanceOf } from '../../../next/logic/balance-due';
import { CollectionMethod } from '../../finance/services/payment-ledger.service';
import { ExtraChargeValue, appendChargeNote, isChargeable, newTotalAfter, paymentStatusFor } from '../logic/extra-charge';

/** What the check-out did with the money, for the success screen. */
export interface CheckoutResult { collected: number; balanceLeft: number; alreadyOut: boolean }

export interface CheckoutOptions {
  /** Collect the whole pending balance now (same screen). */
  collect?: { method: CollectionMethod };
  /**
   * Real departure, `YYYY-MM-DDTHH:mm` (CDMX). Empty means "now". A day before today needs the `backdateCapture` role (ADMIN);
   * a collection made in this check-out is dated on that day.
   */
  checkOutAt?: string;
  /** Past stay captured after the fact (ADMIN): the room is NOT touched, because someone else may be in it now. */
  backfill?: boolean;
  /** Let the guest leave owing the balance. Only honoured when `allowDebt` is true (the caller checked the ADMIN role). */
  leaveWithDebt?: boolean;
  allowDebt?: boolean;
}

@Injectable({ providedIn: 'root' })
export class BookingService {
  /** Check-outs being written, by booking id: a second click or a retry while one is running is refused. */
  private readonly checkoutsInFlight = new Set<string>();
  private http = inject(HttpClient);
  private tenantService = inject(TenantService);
  /** Optional so the service still builds where no session exists; without a user every role check fails closed. */
  private auth = inject(AuthService, { optional: true });
  private injector = inject(Injector);
  private apiUrl_crud = environment.apiUrl_crud;
  public adminService = inject(AdminService);
  public reportService = inject(ReportService);
  private paymentLedger = inject(PaymentLedgerService);
  public loadingRooms = signal<boolean>(false);
  /** When the rooms on screen were read; `null` before the first load and after a failed one. */
  public roomsLoadedAt = signal<Date | null>(null);
  public rooms = signal<Room[]>([]);
  public roomGroup = signal<RoomGroup[]>([]);
  public isProcessing = signal<boolean>(false);
  public searchQuery = signal<string>('');
  public filter = signal<'all' | 'available' | 'occupied' | 'dirty' | 'maintenance' | 'reserved' | 'checkout_today'>('available');
  public translatedFilter = computed(() => this.translations[this.filter()]);

  readonly translations: Record<'all' | 'available' | 'occupied' | 'dirty' | 'maintenance' | 'reserved' | 'checkout_today', string> = {
    all: 'ninguno',
    available: 'disponible',
    occupied: 'ocupada',
    dirty: 'por limpiar',
    maintenance: 'mantenimiento',
    reserved: 'reservada',
    checkout_today: 'salidas hoy'
  };

  private readonly roomTypeConfig = [
    { key: 'SENCILLA', label: '💑 Sencilla', order: 1 },
    { key: 'KING', label: '👑 King Size', order: 2 },
    { key: 'DOBLE', label: '👯 Doble', order: 3 },
    { key: 'TRIPLE', label: '👨‍👩‍👧 Triple', order: 4 },
    { key: 'INDIVIDUAL', label: '👤 Individual', order: 5 }
  ];

  public filteredRooms = computed(() => {
    let rooms = this.roomsWithStatus();
    const query = this.searchQuery().trim().toLowerCase();
    if (query.length > 0) {
      rooms = rooms.filter(r => r.room_number.toLowerCase().includes(query));
    }
    const currentFilter = this.filter();

    switch (currentFilter) {
      case 'available':
        return rooms.filter(r =>
          r.status === 'available' &&
          (r.cleaning_status === 'clean' || r.cleaning_status === 'inspected') &&
          !r.hasIncomingToday
        );
      case 'reserved':
        return rooms.filter(r => r.hasIncomingToday && r.status === 'available');
      case 'checkout_today':
        return rooms.filter(r => r.isCheckoutDate === true && r.status === 'occupied');
      case 'occupied':
        return rooms.filter(r => r.status === 'occupied');
      case 'dirty':
        return rooms.filter(r => r.cleaning_status === 'dirty');
      case 'maintenance':
        return rooms.filter((r: any) => r.status === 'maintenance' || r.hasPendingTicket);
      default:
        return rooms;
    }
  });

  public groupedRooms = computed(() => {
    const currentRooms = this.filteredRooms();
    const groupsMap = new Map<string, Room[]>();

    currentRooms.forEach(room => {
      let typeKey = (room.type || 'OTHER').toUpperCase().trim();

      if (typeKey.includes('KING')) typeKey = 'KING';
      else if (typeKey.includes('SENCILLA')) typeKey = 'SENCILLA';
      else if (typeKey.includes('DOBLE')) typeKey = 'DOBLE';
      else if (typeKey.includes('TRIPLE')) typeKey = 'TRIPLE';

      if (!groupsMap.has(typeKey)) {
        groupsMap.set(typeKey, []);
      }
      groupsMap.get(typeKey)!.push(room);
    });

    const resultGroups: RoomGroup[] = [];

    this.roomTypeConfig.forEach(config => {
      const rooms = groupsMap.get(config.key);
      if (rooms && rooms.length > 0) {
        rooms.sort((a, b) => a.room_number.localeCompare(b.room_number, undefined, { numeric: true }));
        resultGroups.push({
          key: config.key,
          label: config.label,
          order: config.order,
          rooms: rooms
        });
        groupsMap.delete(config.key);
      }
    });

    groupsMap.forEach((rooms, key) => {
      if (rooms.length > 0) {
        rooms.sort((a, b) => a.room_number.localeCompare(b.room_number, undefined, { numeric: true }));
        resultGroups.push({
          key: key,
          label: `🛏️ ${key}`,
          order: 99,
          rooms: rooms
        });
      }
    });

    return resultGroups;
  });

  public roomsWithStatus = computed(() => {
    const allRooms = this.rooms();
    const allReservations = this.adminService.reservations();

    // 🚨 FECHA MANUAL BLINDADA PARA LINUX/UBUNTU
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const todayStr = `${year}-${month}-${day}`;

    return allRooms.map(room => {
      const currentStay = allReservations.find(res =>
        Number(res.room_id) === Number(room.id) &&
        res.status?.toLowerCase().trim() === 'checked_in'
      ) || allReservations.find(res =>
        Number(res.room_id) === Number(room.id) &&
        ['confirmed', 'pending'].includes(res.status?.toLowerCase().trim()) &&
        bookingDay(res.check_in) <= todayStr &&
        bookingDay(res.check_out) > todayStr
      );

      const futureReservations = allReservations
        .filter(res =>
          Number(res.room_id) === Number(room.id) &&
          ['confirmed', 'pending'].includes(res.status?.toLowerCase().trim()) &&
          bookingDay(res.check_in) >= todayStr &&
          res.id !== currentStay?.id
        )
        .sort((a, b) => a.check_in.localeCompare(b.check_in));

      const nextRes = futureReservations[0];
      const nextCheckIn = nextRes ? bookingDay(nextRes.check_in) : null;
      const currentCheckOut = currentStay ? bookingDay(currentStay.check_out) : null;

      const hasIncomingToday = allReservations.some(res =>
        Number(res.room_id) === Number(room.id) &&
        ['confirmed', 'pending'].includes(res.status?.toLowerCase().trim()) &&
        bookingDay(res.check_in) === todayStr
      );

      return {
        ...room,
        status: room.status,
        displayDate: room.status === 'occupied' ? currentCheckOut : nextCheckIn,
        isCheckoutDate: room.status === 'occupied' && currentCheckOut === todayStr,
        hasIncomingReservation: nextCheckIn !== null,
        hasIncomingToday,
        hasPendingTicket: (room as any).hasPendingTicket
      };
    });
  });

  public loadRooms() {
    this.loadingRooms.set(true);
    const token = localStorage.getItem('authToken');
    if (!token) return;

    const payloadRoom = {
      entity: 'hotel_rooms',
      table_name: 'hotel_rooms',
      operation: 'getall',
      action: 'list',
      filters: {}
    };

    this.http.post<ApiResponse<Room>>(`${this.apiUrl_crud}/${payloadRoom.table_name}`, payloadRoom, {
      headers: this.adminService.getAuthHeaders()
    })
      .subscribe({
        next: async (res) => { // Agregamos async aquí
          if (res && !res.error && res.data) {
            let data = Array.isArray(res.data) ? res.data : [];

            // 📡 RADAR DE TICKETS MASIVO: Buscamos todos los tickets pendientes
            try {
              const ticketsRes: any = await lastValueFrom(
                this.http.post(`${this.apiUrl_crud}/hotel_maintenance_tickets`, {
                  operation: 'getall',
                  fields: { status: 'PENDING' }
                }, { headers: this.adminService.getAuthHeaders() })
              );

              const pendingTickets = Array.isArray(ticketsRes.data) ? ticketsRes.data : [];

              // Le inyectamos la bandera "hasPendingTicket" a cada habitación
              data = data.map(room => {
                const roomHasTicket = pendingTickets.some((t: any) => t.room_id === room.id);
                return { ...room, hasPendingTicket: roomHasTicket };
              });
            } catch (error) {
              console.warn('No se pudo cargar el radar de tickets globales', error);
            }

            const sortedRooms = [...data].sort((a, b) =>
              String(a.room_number).localeCompare(String(b.room_number), undefined, { numeric: true })
            );
            this.rooms.set(sortedRooms);
            this.roomsLoadedAt.set(new Date());
          } else {
            this.rooms.set([]);
            this.roomsLoadedAt.set(null);
          }
          this.loadingRooms.set(false);
        },
        error: () => {
          this.rooms.set([]);
          this.roomsLoadedAt.set(null);
          this.loadingRooms.set(false);
        }
      });
  }

  /**
   * The current stay (`checked_in`) of a room, or null. It never falls back to another row: a retry could otherwise
   * act on a future reservation or a past stay. Rows of another company are ignored (fail-closed).
   */
  public async getActiveBooking(roomId: number): Promise<any> {
    const tenant = this.tenantService.activeTenantId();
    if (!hasTenant(tenant)) return null;
    const res = await lastValueFrom(
      this.http.post<ApiResponse<any>>(`${this.apiUrl_crud}/hotel_bookings`, { operation: 'getall', fields: { room_id: roomId } }, {
        headers: this.adminService.getAuthHeaders()
      })
    );
    return pickActiveStay(res?.data, tenant);
  }

  /** A stay already marked `checked_out` today in a room that is still `occupied` (a check-out that failed halfway). */
  public async getReleasableStay(roomId: number): Promise<any> {
    const tenant = this.tenantService.activeTenantId();
    if (!hasTenant(tenant)) return null;
    const res = await lastValueFrom(
      this.http.post<ApiResponse<any>>(`${this.apiUrl_crud}/hotel_bookings`, { operation: 'getall', fields: { room_id: roomId } }, {
        headers: this.adminService.getAuthHeaders()
      })
    );
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return pickReleasableStay(res?.data, tenant, today);
  }

  /** Busca una reserva activa o una confirmada/pendiente válida para hoy */
  public async findActiveOrTodayReservation(room: Room): Promise<any | null> {
    if (room.status === 'occupied') {
      return await this.getActiveBooking(room.id);
    }

    // 🚨 FECHA MANUAL BLINDADA PARA LINUX/UBUNTU
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const todayStr = `${year}-${month}-${day}`;

    const allReservations = this.adminService.reservations();

    // 🛠️ FIX: Filtramos estrictamente reservas que APLICAN PARA HOY
    const validReservations = allReservations.filter(r => {
      if (!r.check_in || !r.check_out) return false;

      const checkInStr = bookingDay(r.check_in);
      const checkOutStr = bookingDay(r.check_out);
      const status = String(r.status || '').toLowerCase().trim();

      return Number(r.room_id) === Number(room.id) &&
        ['confirmed', 'pending'].includes(status) &&
        checkInStr <= todayStr && // 🚀 PREVIENE EL BUG: Ignora reservas del futuro (deben empezar hoy o antes)
        checkOutStr > todayStr;   // Y obviamente no deben haber caducado
    }).sort((a, b) => String(a.check_in).localeCompare(String(b.check_in)));

    const reservation = validReservations[0];

    if (reservation) {
      const guestList = this.adminService.guests ? this.adminService.guests() : [];
      const guest = guestList.find(g => Number(g.id) === Number(reservation.guest_id));

      return {
        ...reservation,
        hotel_guests_data: guest || reservation.hotel_guests_data,
        guest_name: guest?.full_name || reservation.guest_name,
        guest_doc_id: guest?.doc_id || reservation.guest_doc_id,
        guest_phone: guest?.phone || reservation.guest_phone,
        guest_email: guest?.email || reservation.guest_email
      };
    }

    return null;
  }

  /**
   * Day an event is dated. Empty means today. A day before today is refused unless the session role may backdate
   * (fail-closed: no session, no role, no company means refused). Throws before anything is written.
   */
  private resolveEventDay(value: unknown): string {
    const check = checkBackdate({
      value, today: todayInMexico(),
      canBackdate: can(this.auth?.currentUser()?.role, 'backdateCapture'),
      tenantId: this.tenantService.activeTenantId()
    });
    if (!check.ok) throw new Error(check.error);
    return check.day;
  }

  /**
   * Records a stay that already ended (ADMIN, "Captura atrasada"): one booking row already `checked_out`, with its
   * collection dated on the arrival day. The room is NOT touched (someone else may be in it now). Re-reads the room
   * conflicts for the real interval first and writes nothing when the room was taken in that period.
   * With `guestId` the stay goes to that registered guest; without it a new one is registered (its id is left in `v.guestId`).
   * Returns the new booking id. The company comes from the token; the row also carries the active `id_company`.
   */
  public async captureCompletedStay(v: CompletedStayValue): Promise<number> {
    const tenant = this.tenantService.activeTenantId();
    if (!hasTenant(tenant)) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
    if (!can(this.auth?.currentUser()?.role, 'backdateCapture')) throw new Error('Solo un administrador puede registrar estancias pasadas.');
    // Fail-closed on the day too: the collection day must be a valid past or current day.
    const eventDay = this.resolveEventDay(v.paidAt);
    const crudUrl = this.apiUrl_crud;
    this.isProcessing.set(true);
    try {
      if (!(await this.isRoomFree(v.roomId, v.checkIn, v.checkOut, { total: v.total }))) {
        throw new Error('La habitación ya tiene otra estancia o reserva que choca con ese horario. Revise las fechas o la habitación.');
      }
      if (v.guestId) {
        // Registered guest: must still exist in the active company. Its record is not changed.
        await this.fetchGuest(v.guestId);
      } else {
        const guestRes: any = await lastValueFrom(this.http.post(`${crudUrl}/hotel_guests`, {
          operation: 'insert',
          fields: {
            full_name: v.guestName, phone: '', doc_id: '', id_company: tenant, email: null,
            country: 'México', state: '', city: '', notes: 'Captura atrasada', vip_status: false, requires_invoice: false
          }
        }, { headers: this.adminService.getAuthHeaders() }));
        assertWritten(guestRes, 'El servidor no confirmó el huésped. Actualice la lista antes de intentar de nuevo.');
        const newId = guestRes?.data?.[0]?.id || guestRes?.id || guestRes?.data?.id;
        if (!newId) throw new Error('No se pudo obtener el ID del huésped');
        // Kept on the value so that a retry after a failed booking reuses this guest instead of adding another one.
        v.guestId = Number(newId);
      }

      const insertRes: any = await lastValueFrom(this.http.post(`${crudUrl}/hotel_bookings`, {
        operation: 'insert',
        fields: {
          room_id: v.roomId, guest_id: v.guestId, check_in: v.checkIn, check_out: v.checkOut,
          total_amount: v.total, amount_paid: v.paid, status: 'checked_out',
          payment_status: paymentStatusOf(v.total, v.paid), payment_method: v.method,
          notes: 'Captura atrasada', is_invoiced: false, id_company: tenant
        }
      }, { headers: this.adminService.getAuthHeaders() }));
      assertWritten(insertRes, 'El servidor no confirmó la reserva. Actualice la lista antes de intentar de nuevo.');
      const row = Array.isArray(insertRes?.data) ? insertRes.data[0] : insertRes?.data;
      const id = Number(row?.id ?? insertRes?.id);
      await this.recordInitialPayment(insertRes, v.paid, v.method, eventDay);
      return id;
    } finally {
      this.isProcessing.set(false);
    }
  }

  /** Procesa el check-in: puede ser walk-in o reserva previa */
  public async processCheckin(formData: any, room: Room, existingBookingId?: number): Promise<void> {
    const crudUrl = this.apiUrl_crud;
    // Fail-closed: no active company, no write (the gateway also scopes by the token).
    if (!hasTenant(this.tenantService.activeTenantId())) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
    // Real arrival chosen in the form (CDMX, explicit offset); falls back to "now" for callers that do not send it.
    const arrivalAt: string = formData.arrival_at || new Date().toISOString();
    this.isProcessing.set(true);

    try {
      // A past arrival (ADMIN only) dates its collection on the arrival day, so the cash ledger shows the real day.
      const eventDay = this.resolveEventDay(formData.arrival_at ? bookingDay(arrivalAt) : '');
      const backfill = formData.backfill === true;
      if (backfill && !can(this.auth?.currentUser()?.role, 'backdateCapture')) throw new Error('Solo un administrador puede registrar estancias pasadas.');
      const totalAmount = Number(formData.total_amount) || 0;
      let amountPaid = Number(formData.amount_paid) || 0;
      let paymentStatus = 'pending';

      if (amountPaid >= totalAmount && totalAmount > 0) paymentStatus = 'paid';
      else if (amountPaid > 0) paymentStatus = 'partial';

      // --- ESCENARIO A: TRANSICIÓN DE RESERVA ---
      if (existingBookingId) {
        // Cash ledger: record only what is collected NOW (the new amount_paid minus what the
        // booking already had), BEFORE the booking is updated. Same method as the form.
        const current = await this.fetchBooking(existingBookingId);
        const currentStatus = String(current.status ?? '').toLowerCase().trim();
        // Retry after a partial failure: the reservation is already checked in, so its payment and update are done.
        const alreadyIn = currentStatus === 'checked_in';
        if (!alreadyIn && !['pending', 'confirmed'].includes(currentStatus)) throw new Error(`La reserva no se puede registrar: su estado es «${currentStatus || 'desconocido'}».`);
        // A reservation already marked paid stays paid (legacy rows can carry amount_paid < total_amount).
        if (String(current.payment_status ?? '').toLowerCase().trim() === 'paid') paymentStatus = 'paid';
        const paidBefore = collectedBefore(current);
        // Legacy row marked paid without an amount: what it collected is made explicit, never refunded.
        if (paidBefore > 0 && !(Number(current.amount_paid) > 0)) amountPaid = Math.max(amountPaid, paidBefore);
        const delta = alreadyIn ? 0 : Math.round((amountPaid - paidBefore) * 100) / 100;
        const recorded = delta !== 0
          && (await this.paymentLedger.recordPayment({ bookingId: existingBookingId, amount: delta, method: formData.payment_method, paidAt: eventDay })) === 'recorded';
        const reverseTransition = () => recorded ? this.reversePayment(existingBookingId, delta, formData.payment_method, eventDay) : Promise.resolve();
        if (!alreadyIn) await this.withReversal(reverseTransition, async () => {
        const resUpd: any = await lastValueFrom(
          this.http.post(`${crudUrl}/hotel_bookings`, {
            operation: 'update',
            id: existingBookingId,
            fields: {
              status: 'checked_in',
              check_in: arrivalAt,
              total_amount: totalAmount,
              amount_paid: amountPaid,
              payment_status: paymentStatus,
              payment_method: formData.payment_method || null,
              is_invoiced: formData.is_invoiced || false
            }
          }, { headers: this.adminService.getAuthHeaders() })
        );
        // 🛑 ESCUDO ANTI-ERRORES SILENCIOSOS
        assertWritten(resUpd, 'No se pudo actualizar la reserva.');
        });
      }
      // --- ESCENARIO B: WALK-IN ---
      else {
        // 🚨 PREVENCIÓN DE OVERLAPPING: Validar que el walk-in no choque con reservas futuras confirmadas
        const isFree = await this.isRoomFree(room.id, arrivalAt, formData.check_out, { total: totalAmount });
        if (!isFree) {
          throw new Error(`La habitación ya tiene una reserva confirmada que choca con la fecha de salida seleccionada (${formData.check_out}). Por favor acorte la estancia o asigne otra habitación.`);
        }

        let guestId = formData.guest_id;

        if (!guestId) {
          const guestRes: any = await lastValueFrom(
            this.http.post(`${crudUrl}/hotel_guests`, {
              operation: 'insert',
              fields: {
                full_name: formData.full_name,
                phone: formData.phone,
                doc_id: formData.doc_id,
                id_company: this.tenantService.activeTenantId(),
                email: formData.email || null,
                country: formData.country || 'México',
                state: formData.state || '',
                city: formData.city || '',
                notes: formData.notes || '',
                vip_status: formData.vip_status || false,
                requires_invoice: formData.requires_invoice || false
              }
            }, { headers: this.adminService.getAuthHeaders() })
          );
          assertWritten(guestRes, 'El servidor no confirmó el huésped. Actualice la lista antes de intentar de nuevo.');
          guestId = guestRes?.data?.[0]?.id || guestRes?.id || guestRes?.data?.id;
        }

        if (!guestId) throw new Error("No se pudo obtener el ID del huésped");

        const insertRes: any = await lastValueFrom(
          this.http.post(`${crudUrl}/hotel_bookings`, {
            operation: 'insert',
            fields: {
              room_id: room.id,
              guest_id: guestId,
              check_in: arrivalAt,
              check_out: formData.check_out,
              total_amount: totalAmount,
              amount_paid: amountPaid,
              status: 'checked_in',
              payment_status: paymentStatus,
              payment_method: formData.payment_method || null,
              is_invoiced: formData.is_invoiced || false,
              ...(formData.guest_id && formData.notes ? { notes: formData.notes } : {}),
              id_company: this.tenantService.activeTenantId()
            }
          }, { headers: this.adminService.getAuthHeaders() })
        );
        assertWritten(insertRes, 'El servidor no confirmó la reserva. Actualice la lista antes de intentar de nuevo.');
        // Cash ledger: the walk-in's collection (the booking row exists now, so it can be referenced).
        await this.recordInitialPayment(insertRes, amountPaid, formData.payment_method, eventDay);
      }

      // --- PASO COMÚN FINAL: OCUPAR LA HABITACIÓN ---
      // A past stay captured after the fact must not touch the room: it may be occupied by someone else now.
      if (backfill) { this.loadRooms(); return; }
      const roomRes: any = await lastValueFrom(
        this.http.post(`${crudUrl}/hotel_rooms`, {
          operation: 'update',
          id: room.id,
          fields: {
            status: 'occupied',
            cleaning_status: 'clean'
          }
        }, { headers: this.adminService.getAuthHeaders() })
      );
      assertWritten(roomRes, 'El servidor no confirmó la ocupación de la habitación. Actualice la lista antes de intentar de nuevo.');
      await this.completeGuest(formData.guest_id, formData.guest_patch);

      this.loadRooms();

    } catch (error) {
      console.error('❌ Error en Check-in:', error);
      throw error; // Propaga el error para que el Dashboard lance la alerta roja
    } finally {
      this.isProcessing.set(false);
    }
  }

  /**
   * Check-out in one step: re-reads the booking, optionally collects the whole balance (same payment flow and ledger as
   * `registerPayment`), marks the booking `checked_out` and leaves the room "Por limpiar" (`dirty`).
   *
   * Safe to retry: every step reads the current state first and skips what is already done (a booking already
   * `checked_out` only finishes the room; a balance already collected is not collected twice). A second call for the
   * same booking while one is running is refused. Leaving with a balance needs `leaveWithDebt` AND `allowDebt`
   * (the caller checked the ADMIN role); otherwise nothing is written.
   */
  public async processCheckout(room: Room, bookingId: any, inventoryReport: string, checks: any, options: CheckoutOptions = {}): Promise<CheckoutResult> {
    const crudUrl = this.apiUrl_crud;
    if (!hasTenant(this.tenantService.activeTenantId())) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');

    // Sanitise the id: the caller may send the whole object by mistake.
    const validId = typeof bookingId === 'object' ? bookingId?.id : bookingId;
    if (!validId) throw new Error('No se detectó un ID de reserva válido para hacer el Check-out.');

    const key = String(validId);
    if (this.checkoutsInFlight.has(key)) throw new Error('El check-out de esta reserva ya se está procesando.');
    this.checkoutsInFlight.add(key);
    try {
      const safeChecks = checks || { tvRemote: true, acRemote: true, keys: true };

      // 1. Current state of the booking (never trust the screen's copy).
      const row = await this.fetchBooking(validId);
      if (Number(row.room_id) !== Number(room.id)) throw new Error('La reserva no corresponde a esta habitación.');
      const status = String(row.status ?? '').toLowerCase().trim();
      const alreadyOut = status === 'checked_out';
      // Real departure (ADMIN only when it is before today); a collection of this check-out is dated on that day.
      const eventDay = this.resolveEventDay(options.checkOutAt ? dayOfInput(options.checkOutAt) || 'invalid' : '');
      const checkOutStored = options.checkOutAt ? toStoredTimestamp(options.checkOutAt) : new Date().toISOString();
      if (options.checkOutAt && Date.parse(checkOutStored) < Date.parse(String(row.check_in))) throw new Error('La salida no puede ser anterior a la llegada.');
      if (options.backfill && !can(this.auth?.currentUser()?.role, 'backdateCapture')) throw new Error('Solo un administrador puede registrar estancias pasadas.');
      if (!alreadyOut && status !== 'checked_in') throw new Error(`La reserva no está en estancia (estado: «${status || 'desconocido'}»).`);

      // 2. Money: collect the balance now, or leave it pending (ADMIN only), or refuse.
      let collected = 0;
      let balance = balanceOf(row); // a paid reservation is never asked to pay again
      if (!alreadyOut && balance > 0) {
        if (options.collect) {
          const check = validatePayment({ amount: balance, balance, method: options.collect.method, tenantId: this.tenantService.activeTenantId() });
          if (!check.ok) throw new Error(check.error);
          await this.registerPayment(row, check.value.amount, check.value.method, eventDay);
          collected = check.value.amount;
          balance = 0;
        } else if (!(options.leaveWithDebt && options.allowDebt)) {
          throw new Error(`Hay un saldo pendiente de $${balance.toFixed(2)}: cóbrelo o, si es administrador, autorice la salida con adeudo.`);
        }
      }

      // 3. Booking -> checked_out (skipped when a previous attempt already did it).
      if (!alreadyOut) {
        const resOut: any = await lastValueFrom(
          this.http.post(`${crudUrl}/hotel_bookings`, {
            operation: 'update',
            id: validId,
            fields: {
              status: 'checked_out',
              check_out: checkOutStored,
              notes: inventoryReport || '',
              inventory_tv_ok: safeChecks.tvRemote,
              inventory_ac_ok: safeChecks.acRemote,
              inventory_keys_ok: safeChecks.keys
            }
          }, { headers: this.adminService.getAuthHeaders() })
        );
        // 🛑 ESCUDO ANTI-ERRORES SILENCIOSOS (Detiene todo si PostgreSQL falla)
        assertWritten(resOut, 'El servidor no confirmó la salida. Actualice la lista antes de intentar de nuevo.');
      }

      if (options.backfill) { this.loadRooms(); return { collected, balanceLeft: balance, alreadyOut }; }

      // 4. Maintenance radar, then the room: "Por limpiar" (dirty), or maintenance when a fault is pending.
      let hasPendingTickets = false;
      try {
        const ticketsRes: any = await lastValueFrom(
          this.http.post(`${crudUrl}/hotel_maintenance_tickets`, {
            operation: 'getall',
            filters: { room_id: room.id, status: 'PENDING' }
          }, { headers: this.adminService.getAuthHeaders() })
        );
        const pendingTickets = Array.isArray(ticketsRes?.data) ? ticketsRes.data : (Array.isArray(ticketsRes) ? ticketsRes : []);
        hasPendingTickets = pendingTickets.some((t: any) => Number(t.room_id) === Number(room.id) && t.status === 'PENDING');
      } catch (error) {
        console.warn('Advertencia: No se pudo verificar el estado de mantenimiento.', error);
      }

      const resRoom: any = await lastValueFrom(
        this.http.post(`${crudUrl}/hotel_rooms`, {
          operation: 'update',
          id: room.id,
          fields: { status: hasPendingTickets ? 'maintenance' : 'available', cleaning_status: 'dirty' }
        }, { headers: this.adminService.getAuthHeaders() })
      );
      assertWritten(resRoom, 'La salida quedó registrada, pero el servidor no confirmó el estado de la habitación. Actualice la lista.');

      this.loadRooms();
      return { collected, balanceLeft: balance, alreadyOut };
    } finally {
      this.checkoutsInFlight.delete(key);
    }
  }

  public async updateCleaningStatus(roomId: number, status: 'dirty' | 'clean' | 'inspected'): Promise<void> {
    const crudUrl = environment.apiUrl_crud;

    const res: any = await lastValueFrom(
      this.http.post(`${crudUrl}/hotel_rooms`, {
        operation: 'update',
        id: roomId,
        fields: {
          cleaning_status: status
        }
      }, { headers: this.adminService.getAuthHeaders() })
    );
    // 🛑 ESCUDO ANTI-ERRORES SILENCIOSOS
    assertWritten(res, 'El servidor no confirmó el estado de limpieza. Actualice la lista antes de intentar de nuevo.');

    this.loadRooms();
  }

  /**
   * Rooms of `allRooms` free between two dates, by the shared overlap rule (`overlap.ts`). Reads every booking of the
   * active company page by page (the gateway caps one answer) and ignores rows of another company.
   */
  public async checkAvailability(
    checkIn: string,
    checkOut: string,
    allRooms: Room[],
    excludeId?: number
  ): Promise<Room[]> {
    this.reportService.loadingReports.set(true);

    try {
      const dates = validateReservationDates(checkIn, checkOut);
      if (!dates.ok) return [];
      // Stays that ended before the entry day cannot clash. One day of margin: the gateway compares UTC days, and a
      // same-day stay counts as one night.
      const bookings = await this.fetchBookings({ check_out: { _gte: previousDayOf(dates.checkInDay) } });
      const candidate = { check_in: checkIn, check_out: checkOut };
      return allRooms.filter(room => findConflicts({ ...candidate, room_id: room.id }, bookings, { ignoreId: excludeId }).length === 0);
    } finally {
      this.reportService.loadingReports.set(false);
    }
  }

  public async createFutureReservation(formData: any, roomId: number): Promise<boolean> {
    this.isProcessing.set(true);
    let guestIdToUse: number | null = null;

    try {
      if (!hasTenant(this.tenantService.activeTenantId())) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
      const dates = validateReservationDates(formData.check_in, formData.check_out);
      if (!dates.ok) throw new Error(dates.error);

      const isFree = await this.isRoomFree(roomId, formData.check_in, formData.check_out, { total: formData.total_amount });

      if (!isFree) {
        alert('⚠️ ¡ALERTA! La habitación ya fue ocupada o reservada mientras confirmabas.\n\nEl sistema evitó crear un duplicado.');
        this.isProcessing.set(false);
        return false;
      }

      // A guest picked from the directory is used as is; otherwise look for the same name before creating a new record.
      if (Number(formData.guest_id) > 0) guestIdToUse = Number(formData.guest_id);
      const duplicates: any = guestIdToUse ? { data: [] } : await lastValueFrom(
        this.adminService.checkPossibleDuplicate(formData.full_name)
      );

      const realDuplicates = (duplicates?.data || []).filter((d: any) => d.id && d.id > 0 && !hasMergeNote(d));

      if (realDuplicates.length > 0) {
        const existingGuest = realDuplicates[0];
        const useExisting = window.confirm(
          `🔍 El huésped "${existingGuest.full_name}" ya existe.\n¿Usar sus datos existentes?`
        );
        if (useExisting) guestIdToUse = existingGuest.id;
      }

      if (!guestIdToUse) {
        let finalDocId = formData.doc_id || this.adminService.generateInternalId();
        let finalEmail = formData.email || this.adminService.generateDummyEmail();

        const guestRes: any = await lastValueFrom(
          this.http.post(`${this.apiUrl_crud}/hotel_guests`, {
            operation: 'insert',
            fields: {
              full_name: formData.full_name,
              phone: formData.phone,
              email: finalEmail,
              doc_id: finalDocId,
              notes: formData.notes,
              id_company: this.tenantService.activeTenantId()
            }
          }, { headers: this.adminService.getAuthHeaders() })
        );

        assertWritten(guestRes, 'El servidor no confirmó el huésped. Actualice la lista antes de intentar de nuevo.');
        // 🛡️ PATCH: Detección inteligente de la estructura de la respuesta
        if (guestRes && !guestRes.error && guestRes.data) {
          guestIdToUse = Array.isArray(guestRes.data) ? guestRes.data[0]?.id : guestRes.data?.id;
        } else {
          guestIdToUse = guestRes?.id; // Fallback extremo
        }
      }

      if (!guestIdToUse) throw new Error("No se pudo obtener un ID de huésped válido.");
      // A reservation of several rooms reuses this guest for the next room instead of asking or creating it again.
      formData.guest_id = guestIdToUse;

      const bookingRes: any = await lastValueFrom(
        this.http.post(`${this.apiUrl_crud}/hotel_bookings`, {
          operation: 'insert',
          fields: {
            room_id: roomId,
            guest_id: guestIdToUse,
            check_in: formData.check_in,
            check_out: formData.check_out,
            total_amount: formData.total_amount || 0,
            status: formData.status || 'confirmed', // 🛠️ DINÁMICO: 'pending' o 'confirmed'
            payment_status: formData.payment_status || 'pending',
            amount_paid: formData.amount_paid || 0,
            notes: formData.notes || (formData.status === 'pending' ? 'Cotización (Bloqueo Temporal)' : 'Reserva Futura'),
            is_invoiced: formData.is_invoiced || false,
            id_company: this.tenantService.activeTenantId()
          }
        }, { headers: this.adminService.getAuthHeaders() })
      );
      // 🛑 ESCUDO ANTI-ERRORES SILENCIOSOS
      assertWritten(bookingRes, 'El servidor no confirmó la reserva. Actualice la lista antes de intentar de nuevo.');
      await this.recordInitialPayment(bookingRes, Number(formData.amount_paid) || 0, formData.payment_method);
      await this.completeGuest(guestIdToUse, formData.guest_patch);

      return true;

    } catch (error) {
      console.error(error);
      if (error instanceof Error) alert('Error: ' + error.message);
      throw error;
    } finally {
      this.isProcessing.set(false);
    }
  }

  /**
   * Edits, moves or extends a reservation. Before writing it re-reads the booking (company check), checks the role
   * (non-ADMIN cannot touch a reservation whose check-out is before today, nor move it into the past), that the
   * check-out is after the check-in and that the room is free for the new dates (the reservation itself and cancelled
   * or closed stays do not count). Nothing is written when a check fails.
   */
  public async updateReservation(formData: any): Promise<void> {
    this.isProcessing.set(true);
    try {
      if (!hasTenant(this.tenantService.activeTenantId())) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
      const current = await this.fetchBooking(formData.id);

      const allowed = canModifyReservation(this.auth?.currentUser()?.role, current.check_out, undefined, formData.check_out);
      if (!allowed.ok) throw new Error(allowed.error);

      const dates = validateReservationDates(formData.check_in, formData.check_out);
      if (!dates.ok) throw new Error(dates.error);

      // A day that did not change keeps its stored value: the form only knows days, and a stay in the house has a real time.
      const checkIn = bookingDay(current.check_in) === formData.check_in ? current.check_in : formData.check_in;
      const checkOut = bookingDay(current.check_out) === formData.check_out ? current.check_out : formData.check_out;

      const roomId = Number(formData.room_id ?? current.room_id);
      const occupies = !['cancelled', 'checked_out', 'no_show'].includes(String(current.status ?? '').toLowerCase().trim());
      if (occupies) {
        const conflicts = await this.findRoomConflicts(roomId, checkIn, checkOut, { excludeId: formData.id, total: formData.total_amount });
        if (conflicts.length) {
          const c = conflicts[0];
          throw new Error(`La habitación ya tiene la reserva #${c.id} del ${bookingDay(c.check_in)} al ${bookingDay(c.check_out)}, que choca con estas fechas.`);
        }
      }

      // 🧠 LÓGICA DE EVOLUCIÓN FINANCIERA PARA EXTENSIONES
      // The money already collected comes from the row just read, never from the screen's copy: a payment made meanwhile counts.
      const currentPaid = collectedBefore(current);
      const newTotal = Number(formData.total_amount) || 0;
      let newPaymentStatus = formData.payment_status || 'pending';

      // Si el total subió, evaluamos si la cuenta debe pasar de 'paid' a 'partial'
      if (currentPaid >= newTotal && newTotal > 0) {
        newPaymentStatus = 'paid';
      } else if (currentPaid > 0) {
        newPaymentStatus = 'partial';
      } else {
        newPaymentStatus = 'pending';
      }

      const res: any = await lastValueFrom(
        this.http.post(`${this.apiUrl_crud}/hotel_bookings`, {
          operation: 'update',
          id: formData.id, // 🛠️ ESTRICTAMENTE EN LA RAÍZ
          fields: {
            room_id: formData.room_id,
            check_in: checkIn,
            check_out: checkOut,
            total_amount: newTotal,
            ...explicitCollected(current),
            payment_status: newPaymentStatus, // 🛠️ INYECTAMOS EL NUEVO ESTADO FINANCIERO
            status: statusForPayment(current.status, currentPaid),
            notes: keepWebNote(current.notes, formData.notes),
            is_invoiced: formData.is_invoiced || false
          }
        }, { headers: this.adminService.getAuthHeaders() })
      );
      // 🛑 ESCUDO ANTI-ERRORES SILENCIOSOS
      assertWritten(res, 'El servidor no confirmó el cambio de la reserva. Actualice la lista antes de intentar de nuevo.');
    } catch (error) {
      console.error("Error al actualizar reserva:", error);
      throw error;
    } finally {
      this.isProcessing.set(false);
    }
  }

  /**
   * Moves a pending or confirmed reservation to another room and/or date. It re-reads the booking (company check),
   * re-runs the move rules on the fresh row (status, role and past-date gate, valid dates, closed periods) and the shared
   * overlap rule against the target room, and then writes ONLY room_id, check_in and check_out: amounts, payment status
   * and notes are never touched. For an ADMIN the service itself reads the last closed day (`PeriodCloseService`); if it
   * cannot be read the move is refused. Nothing is written when a check fails.
   */
  /** Last closed day (ADMIN only). `undefined` when it could not be read: the move rules then refuse (fail-closed). */
  private async readClosedThrough(): Promise<string | null | undefined> {
    try {
      const r = await this.injector.get(PeriodCloseService).load();
      return r.status === 'ok' ? currentClosedThrough(r.entries) : undefined;
    } catch { return undefined; }
  }

  public async moveReservation(
    bookingId: number | string,
    target: { room_id: number; check_in: string; check_out: string }
  ): Promise<void> {
    this.isProcessing.set(true);
    try {
      if (!hasTenant(this.tenantService.activeTenantId())) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
      const current = await this.fetchBooking(bookingId);

      const role = this.auth?.currentUser()?.role;
      const error = validateMove({
        booking: current, role, today: todayInMexico(),
        newRoomId: Number(target.room_id), newCheckIn: target.check_in, newCheckOut: target.check_out,
        closedThrough: can(role, 'editPastReservation') ? await this.readClosedThrough() : null
      });
      if (error) throw new Error(error);

      const conflicts = await this.findRoomConflicts(Number(target.room_id), target.check_in, target.check_out, { excludeId: bookingId, total: current.total_amount });
      if (conflicts.length) {
        const c = conflicts[0];
        throw new Error(`La habitación ya tiene la reserva #${c.id} del ${bookingDay(c.check_in)} al ${bookingDay(c.check_out)}, que choca con estas fechas.`);
      }

      const res: any = await lastValueFrom(
        this.http.post(`${this.apiUrl_crud}/hotel_bookings`, {
          operation: 'update',
          id: bookingId, // PK at the root of the payload
          fields: { room_id: Number(target.room_id), check_in: target.check_in, check_out: target.check_out }
        }, { headers: this.adminService.getAuthHeaders() })
      );
      // 🛑 ESCUDO ANTI-ERRORES SILENCIOSOS
      assertWritten(res, 'El servidor no confirmó el movimiento de la reserva. Actualice la lista antes de intentar de nuevo.');
    } catch (error) {
      console.error('Error al mover reserva:', error);
      throw error;
    } finally {
      this.isProcessing.set(false);
    }
  }

  /**
   * Adds an extra charge: re-reads the booking (so a stale screen never overwrites a newer total), raises
   * `total_amount`, recomputes `payment_status` and appends the reason to the notes. It collects nothing: the money
   * goes through `registerPayment`, so the payment modal cap (amount <= balance) is never bypassed.
   * `total_amount` changes are recorded by the audit trigger with the verified actor (H013).
   */
  public async addExtraCharge(bookingId: number | string, charge: ExtraChargeValue): Promise<{ id: number; total_amount: number; amount_paid: number; payment_status: string; notes: string }> {
    if (!hasTenant(this.tenantService.activeTenantId())) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
    this.isProcessing.set(true);
    try {
      const got: any = await lastValueFrom(
        this.http.post(`${this.apiUrl_crud}/hotel_bookings`, { operation: 'getone', id: bookingId }, { headers: this.adminService.getAuthHeaders() })
      );
      if (got?.error) throw new Error(got.message || 'Fallo DB: Leer Reserva');
      const row = Array.isArray(got?.data) ? got.data[0] : got?.data;
      // Empty collections arrive as [{}]: no id means no booking (also refuses a row of another booking).
      if (!row || row.id === undefined || String(row.id) !== String(bookingId)) throw new Error('No se encontró la reserva.');
      if (!isChargeable(row.status)) throw new Error('La reserva ya está cerrada o cancelada: no admite cargos.');

      const paid = collectedBefore(row);
      const newTotal = newTotalAfter(row.total_amount, charge.amount);
      const payment_status = paymentStatusFor(newTotal, paid);
      const notes = appendChargeNote(row.notes, charge);

      const res: any = await lastValueFrom(
        this.http.post(`${this.apiUrl_crud}/hotel_bookings`, {
          operation: 'update',
          id: row.id, // PK at the root of the payload
          fields: { total_amount: newTotal, ...explicitCollected(row), payment_status, notes }
        }, { headers: this.adminService.getAuthHeaders() })
      );
      // 🛑 ESCUDO ANTI-ERRORES SILENCIOSOS
      assertWritten(res, 'El servidor no confirmó el cargo extra. Actualice la lista antes de intentar de nuevo.');
      return { id: Number(row.id), total_amount: newTotal, amount_paid: paid, payment_status, notes };
    } catch (error) {
      console.error('Error al agregar cargo extra:', error);
      throw error;
    } finally {
      this.isProcessing.set(false);
    }
  }

  /** Registrar pago parcial o total de una reserva */
  /** A `pending` booking is stored as `confirmed` with its first payment, which holds the room; the screens show it as a pre-reservation until paid in full. */
  public async registerPayment(booking: any, amountToAdd: number, method?: string, paidAt?: string): Promise<void> {
    this.isProcessing.set(true);
    try {
      // A collection dated before today needs the `backdateCapture` role (ADMIN); checked before anything is written.
      const paidDay = this.resolveEventDay(paidAt ? dayOfInput(paidAt) || 'invalid' : '');
      const currentPaid = Number(booking.amount_paid) || 0;
      const totalAmount = Number(booking.total_amount) || 0;
      const newPaid = Math.round((currentPaid + amountToAdd) * 100) / 100;

      let newPaymentStatus = booking.payment_status;
      if (newPaid >= totalAmount) {
        newPaymentStatus = 'paid';
      } else if (newPaid > 0) {
        newPaymentStatus = 'partial';
      }

      const newBookingStatus = statusForPayment(booking.status, newPaid);

      // Cash ledger: the payment row is written FIRST; if the update below fails, the drift
      // warning (vw_booking_payment_drift) shows the difference instead of losing the money.
      const recorded = (await this.paymentLedger.recordPayment({ bookingId: booking.id, amount: amountToAdd, method: method ?? booking.payment_method, paidAt: paidDay })) === 'recorded';

      await this.withReversal(() => recorded ? this.reversePayment(booking.id, amountToAdd, method ?? booking.payment_method, paidDay) : Promise.resolve(), async () => {
      const res: any = await lastValueFrom(
        this.http.post(`${this.apiUrl_crud}/hotel_bookings`, {
          operation: 'update',
          id: booking.id,
          fields: {
            status: newBookingStatus,
            payment_status: newPaymentStatus,
            amount_paid: newPaid
          }
        }, { headers: this.adminService.getAuthHeaders() })
      );
      // 🛑 ESCUDO ANTI-ERRORES SILENCIOSOS
      assertWritten(res, 'No se pudo registrar el abono.');
      });
    } catch (error) {
      console.error("Error al registrar abono:", error);
      throw error;
    } finally {
      this.isProcessing.set(false);
    }
  }

  /** Current row of a booking. Refuses an empty answer, another booking and a row of another company (fail-closed). */
  private async fetchBooking(bookingId: number | string): Promise<any> {
    const res: any = await lastValueFrom(
      this.http.post(`${this.apiUrl_crud}/hotel_bookings`, { operation: 'getone', id: bookingId }, { headers: this.adminService.getAuthHeaders() })
    );
    if (res?.error) throw new Error(res.message || 'Fallo DB: Leer Reserva');
    const row = Array.isArray(res?.data) ? res.data[0] : res?.data;
    // Empty collections arrive as [{}]: no id means no booking.
    if (!row || row.id === undefined || String(row.id) !== String(bookingId)) throw new Error('No se encontró la reserva.');
    if (!inTenant(row, this.tenantService.activeTenantId())) throw new Error('La reserva no pertenece a la empresa activa.');
    return row;
  }

  /** The booking (re-read, company and role checked) with a guest that can be corrected. */
  private async bookingWithGuest(bookingId: number): Promise<any> {
    const current = await this.fetchBooking(bookingId);
    const allowed = canModifyReservation(this.auth?.currentUser()?.role, current.check_out);
    if (!allowed.ok) throw new Error(allowed.error);
    if (!(Number(current.guest_id) > 0)) throw new Error('La reserva no tiene un huésped asociado.');
    return current;
  }

  /** How many other bookings (not cancelled, past ones included) share the guest of this one. */
  public async countOtherBookingsOfGuest(bookingId: number): Promise<number> {
    const current = await this.bookingWithGuest(bookingId);
    const rows = await this.fetchBookings({ guest_id: current.guest_id });
    return rows.filter(r => Number(r.guest_id) === Number(current.guest_id) && String(r.id) !== String(bookingId) && r.status !== 'cancelled').length;
  }

  /**
   * Corrects the name and phone of the guest of a booking. It writes ONLY the guest, so dates, amounts and status of the
   * booking are never touched. The guest record is shared: every booking of that guest shows the new data.
   */
  public async correctGuest(bookingId: number, guest: { full_name: string; phone: string }): Promise<void> {
    const fullName = guest.full_name.trim().replace(/\s+/g, ' ');
    if (!fullName) throw new Error('Ingrese el nombre del huésped.');
    this.isProcessing.set(true);
    try {
      const current = await this.bookingWithGuest(bookingId);
      const res: any = await lastValueFrom(
        this.http.post(`${this.apiUrl_crud}/hotel_guests`, {
          operation: 'update',
          id: current.guest_id,
          fields: { full_name: fullName, phone: guest.phone.trim() }
        }, { headers: this.adminService.getAuthHeaders() })
      );
      throwIfGatewayError(res, 'No se pudo corregir el huésped.');
      // No row back (empty answer or [{}]) means that nothing was written.
      const row = Array.isArray(res?.data) ? res.data[0] : res?.data;
      if (String(row?.id ?? '') !== String(current.guest_id)) throw new Error('El servidor no guardó el cambio. Intente de nuevo.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  /**
   * Adds to a registered guest the contact data that was missing (`guest_patch`, see `missingGuestData`). The stay is already
   * saved, so a failure only warns: throwing would make the user repeat the operation.
   */
  private async completeGuest(guestId: unknown, patch: Record<string, unknown> | null | undefined): Promise<void> {
    if (!(Number(guestId) > 0) || !patch || !Object.keys(patch).length) return;
    try {
      await this.writeRow('hotel_guests', Number(guestId), patch, 'No se pudieron guardar los datos del huésped.');
    } catch (error) {
      console.error('Datos nuevos del huésped no guardados:', error);
      alert('⚠️ La estancia se guardó, pero no los datos nuevos del huésped. Complételos en la pantalla Huéspedes; no repita la operación.');
    }
  }

  /** Updates one row and checks that the server returned it: an empty answer or `[{}]` means that nothing was written. */
  private async writeRow(table: string, id: number, fields: object, fallback: string): Promise<any> {
    const res: any = await lastValueFrom(
      this.http.post(`${this.apiUrl_crud}/${table}`, { operation: 'update', id, fields }, { headers: this.adminService.getAuthHeaders() })
    );
    throwIfGatewayError(res, fallback);
    const row = Array.isArray(res?.data) ? res.data[0] : res?.data;
    if (Number(row?.id) !== id) throw new Error(fallback);
    return row;
  }

  private async fetchGuest(id: number): Promise<Guest> {
    const res: any = await lastValueFrom(
      this.http.post(`${this.apiUrl_crud}/hotel_guests`, { operation: 'getone', id }, { headers: this.adminService.getAuthHeaders() })
    );
    throwIfGatewayError(res, 'No se pudo leer el huésped.');
    const row = Array.isArray(res?.data) ? res.data[0] : res?.data;
    if (Number(row?.id) !== id || !inTenant(row, this.tenantService.activeTenantId())) throw new Error('No se encontró el huésped.');
    return row;
  }

  /**
   * Merges a repeated guest record into the one to keep (ADMIN): moves its bookings and fills in the data the kept record
   * lacks. Nothing is deleted: the retired record keeps a note with the bookings that were moved, written BEFORE moving them,
   * and the directory hides it once it has none. Money, dates and statuses are not touched. Safe to repeat after a failure.
   */
  public async mergeGuests(keepId: number, duplicateId: number): Promise<number> {
    if (!can(this.auth?.currentUser()?.role, 'mergeGuests')) throw new Error('Solo un administrador puede unificar huéspedes.');
    if (!(keepId > 0) || !(duplicateId > 0) || keepId === duplicateId) throw new Error('Elija dos registros distintos.');
    this.isProcessing.set(true);
    try {
      const [keep, duplicate] = [await this.fetchGuest(keepId), await this.fetchGuest(duplicateId)];
      if (hasMergeNote(keep)) throw new Error('El registro que quiere conservar ya se unificó con otro. Conserve el otro.');
      const bookings = (await this.fetchBookings({ guest_id: duplicateId })).filter(b => Number(b.guest_id) === duplicateId);
      const plan = planMerge(keep, duplicate, bookings.map(b => Number(b.id)));

      await this.writeRow('hotel_guests', duplicateId, { notes: plan.note }, 'No se pudo unificar. No se movió ninguna reserva.');
      for (const b of bookings) {
        const row = await this.writeRow('hotel_bookings', Number(b.id), { guest_id: keepId }, `No se pudo mover la reserva #${b.id}. Repita la unificación para terminar.`);
        if (Number(row.guest_id) !== keepId) throw new Error(`El servidor no movió la reserva #${b.id}.`);
      }
      // E-mail and document are unique per company: the retired record releases them before the kept one takes them.
      if (plan.releases.length) {
        await this.writeRow('hotel_guests', duplicateId, {
          ...(plan.releases.includes('email') ? { email: this.adminService.generateDummyEmail() } : {}),
          ...(plan.releases.includes('doc_id') ? { doc_id: this.adminService.generateInternalId() } : {})
        }, 'Las reservas se movieron, pero faltó pasar el correo o el documento. Están en las notas del registro repetido.');
      }
      if (Object.keys(plan.keep).length) {
        await this.writeRow('hotel_guests', keepId, plan.keep, 'Las reservas se movieron, pero faltó completar los datos del huésped. Revíselos y edítelos.');
      }
      return bookings.length;
    } finally {
      this.isProcessing.set(false);
    }
  }

  /** Current rows of several bookings, straight from the server (same checks as `fetchBooking`); rejects if any fails. */
  public readBookings(ids: readonly (number | string)[]): Promise<any[]> {
    return Promise.all(ids.map(id => this.fetchBooking(id)));
  }

  /**
   * Runs the booking write that follows a payment row. If it fails, the payment is compensated with
   * a negative row (rows are immutable), so a retry by the user cannot count the money twice.
   * If the compensation fails too, the drift warning shows the booking.
   */
  private async withReversal(reverse: () => Promise<void>, write: () => Promise<void>): Promise<void> {
    try {
      await write();
    } catch (error) {
      try { await reverse(); } catch (e) { console.error('No se pudo compensar el cobro en caja (aparecerá en la alerta de desfase):', e); }
      throw error;
    }
  }

  private async reversePayment(bookingId: number | string, amount: number, method: unknown, paidAt?: string): Promise<void> {
    await this.paymentLedger.recordPayment({ bookingId, amount: -amount, method, paidAt });
  }

  /**
   * Records the first collection of a booking that was just inserted. It NEVER throws: the booking
   * already exists, so failing here would make the user retry and duplicate the booking. A failure is
   * reported and the booking shows in the drift warning (amount_paid without payment rows).
   */
  private async recordInitialPayment(insertRes: any, amountPaid: number, method: unknown, paidAt?: string): Promise<void> {
    if (!(amountPaid > 0)) return;
    try {
      const row = Array.isArray(insertRes?.data) ? insertRes.data[0] : insertRes?.data;
      const id = row?.id ?? insertRes?.id;
      if (!id) throw new Error('sin ID de reserva');
      await this.paymentLedger.recordPayment({ bookingId: id, amount: amountPaid, method, paidAt });
    } catch (error) {
      console.error('Cobro inicial no registrado en caja:', error);
      alert('⚠️ La reserva se guardó, pero su cobro inicial no se registró en caja. No repita la operación: aparecerá en la alerta de desfase de Caja y gastos para corregirlo.');
    }
  }

  /** Bookings of the active company (one page after another, stable order by id); rows of another company are dropped. */
  private async fetchBookings(filters: Record<string, unknown>): Promise<any[]> {
    const tenant = this.tenantService.activeTenantId();
    if (!hasTenant(tenant)) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
    const { rows } = await fetchAllPages<any>(async (offset, limit) => {
      const res: any = await lastValueFrom(
        this.http.post<ApiResponse<any>>(`${this.apiUrl_crud}/hotel_bookings`, {
          operation: 'getall', table_name: 'hotel_bookings', filters: { ...filters, id_company: tenant }, limit, offset, sort_by: 'id'
        }, { headers: this.adminService.getAuthHeaders() })
      );
      if (res?.error === true) throw new Error(res.message || 'Fallo DB: Leer Reservas');
      // A failed n8n run answers 200 with an empty body. Reading it as "no bookings" would show every room as free.
      if (!Array.isArray(res?.data)) throw new Error('El servidor no devolvió las reservas. Intente de nuevo.');
      return res.data;
    }, { accept: r => Number(r?.id) > 0 && inTenant(r, tenant) });
    return rows;
  }

  /** Bookings of `roomId` that collide with the given stay (shared overlap rule; `excludeId` is the one being edited). */
  public async findRoomConflicts(roomId: number, checkIn: string, checkOut: string, options: { excludeId?: unknown; total?: unknown } = {}): Promise<any[]> {
    const bookings = await this.fetchBookings({ room_id: roomId });
    const candidate: StayRow = { room_id: roomId, check_in: checkIn, check_out: checkOut, total_amount: options.total };
    return findConflicts(candidate, bookings, { ignoreId: options.excludeId });
  }

  private async isRoomFree(roomId: number, checkIn: string, checkOut: string, options: { excludeId?: unknown; total?: unknown } = {}): Promise<boolean> {
    return (await this.findRoomConflicts(roomId, checkIn, checkOut, options)).length === 0;
  }

  /**
   * Cancels a reservation. Re-reads it first (company check) and applies the same role gate as edit/move/extend:
   * a non-ADMIN cannot cancel a reservation whose check-out is before today. Nothing is written when the check fails.
   */
  public async cancelReservation(bookingId: number): Promise<void> {
    this.isProcessing.set(true);
    try {
      if (!hasTenant(this.tenantService.activeTenantId())) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
      const current = await this.fetchBooking(bookingId);
      const allowed = canModifyReservation(this.auth?.currentUser()?.role, current.check_out);
      if (!allowed.ok) throw new Error(allowed.error);

      const res: any = await lastValueFrom(
        this.http.post(`${this.apiUrl_crud}/hotel_bookings`, {
          operation: 'update',
          id: bookingId,
          fields: {
            status: 'cancelled'
          }
        }, { headers: this.adminService.getAuthHeaders() })
      );
      // 🛑 ESCUDO ANTI-ERRORES SILENCIOSOS
      assertWritten(res, 'El servidor no confirmó la cancelación. Actualice la lista antes de intentar de nuevo.');
    } catch (error) {
      console.error("Error al cancelar reserva:", error);
      throw error;
    } finally {
      this.isProcessing.set(false);
    }
  }

  /**
   * Closes a reservation whose guest never arrived (ADMIN), see `noShowClose`. The booking and its ledger rows are read again first, and
   * nothing is written when the payment is not `shown` (the amount on screen), the arrival day has not passed or a read fails.
   */
  public async closeNoShow(bookingId: number, shown: number): Promise<void> {
    if (!hasTenant(this.tenantService.activeTenantId())) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
    if (!can(this.auth?.currentUser()?.role, 'backdateCapture')) throw new Error('Solo un administrador puede cerrar reservas pasadas.');
    const headers = { headers: this.adminService.getAuthHeaders() };
    const current = await this.fetchBooking(bookingId);
    const payments = readRows<any>(await lastValueFrom(this.http.post<any>(`${this.apiUrl_crud}/hotel_booking_payments`, {
      operation: 'getall', filters: { booking_id: bookingId }, sort_by: 'id'
    }, headers)), 'No se pudieron leer los cobros de la reserva. Intente de nuevo.');
    if (payments.some(p => Number(p.booking_id) !== Number(bookingId))) throw new Error('No se pudieron leer los cobros de la reserva. Intente de nuevo.');
    const close = noShowClose(current, payments, shown, todayInMexico());
    if (!close.ok) throw new Error(close.error);
    const res: any = await lastValueFrom(this.http.post(`${this.apiUrl_crud}/hotel_bookings`, {
      operation: 'update', id: bookingId, fields: close.fields
    }, headers));
    assertWritten(res, 'No se pudo cerrar la reserva.');
  }

  /**
   * Confirms a `pending` reservation (web lead or quote). Re-reads it first, so a row cancelled meanwhile is not revived,
   * and refuses when the room already has a confirmed or in-house stay on those nights.
   */
  public async confirmPendingReservation(bookingId: number): Promise<void> {
    this.isProcessing.set(true);
    try {
      if (!hasTenant(this.tenantService.activeTenantId())) throw new Error('No hay una empresa activa. Cierre sesión e ingrese de nuevo.');
      const current = await this.fetchBooking(bookingId);
      const allowed = canModifyReservation(this.auth?.currentUser()?.role, current.check_out);
      if (!allowed.ok) throw new Error(allowed.error);
      if (current.status !== 'pending') throw new Error('La reserva ya no está pendiente. Actualice la lista.');
      const owed = balanceOf(current);
      if (owed > 0) throw new Error(`Faltan $${owed.toFixed(2)} por pagar. La reserva se confirma sola al cubrir el total.`);
      if (!(Number(current.room_id) > 0)) throw new Error('La reserva no tiene habitación asignada. Edítela antes de confirmar.');
      const clash = (await this.findRoomConflicts(Number(current.room_id), current.check_in, current.check_out, { excludeId: bookingId, total: current.total_amount }))
        .find(b => b.status !== 'pending');
      if (clash) throw new Error(`La habitación ya está ocupada en esas fechas por la reserva #${clash.id}. Cambie la habitación antes de confirmar.`);

      const res: any = await lastValueFrom(
        this.http.post(`${this.apiUrl_crud}/hotel_bookings`, {
          operation: 'update',
          id: bookingId,
          fields: {
            status: 'confirmed'
          }
        }, { headers: this.adminService.getAuthHeaders() })
      );
      // 🛑 ESCUDO ANTI-ERRORES SILENCIOSOS
      throwIfGatewayError(res, 'No se pudo confirmar la reserva.');
    } catch (error) {
      console.error("Error al confirmar reserva:", error);
      throw error;
    } finally {
      this.isProcessing.set(false);
    }
  }
}