import { Component, Output, EventEmitter, input, inject, signal, OnInit, computed, SimpleChanges, OnChanges } from '@angular/core'; // 1. Agregamos OnInit aquí
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Guest, Room } from '@core/models/hotel.types';
import { AdminService } from '@features/admin/services/admin.service';
import { missingGuestData, realDoc, realEmail } from '@features/admin/logic/guest-directory';
import { GuestPickerComponent } from '../guest-picker/guest-picker.component';
import { BookingService } from '@features/booking/services/booking.service';
import { StayDraftService } from '@features/booking/services/stay-draft.service';
import { DateUtilsService } from '@shared/services/data-utils.service';
import { AuthService } from 'core-auth';
import { CHECKOUT_HINT, canModifyReservation, defaultCheckOutDay, validateReservationDates } from '../../logic/reservation-rules';
import { bookingDay } from '@features/finance/logic/cash-ledger';

@Component({
  selector: 'app-reservation-form',
  standalone: true,
  imports: [CommonModule, FormsModule, GuestPickerComponent],
  templateUrl: './reservation-form.component.html',
  styleUrl: './reservation-form.component.css',
})
export class ReservationFormComponent implements OnInit, OnChanges { // 2. Agregamos "implements OnInit"
  private bookingService = inject(BookingService);
  private adminService = inject(AdminService);
  private auth = inject(AuthService, { optional: true });
  private stayDraft = inject(StayDraftService);

  reservations = input.required<any[]>();
  reservationToEdit = input<any | null>(null);
  room = input<Room | null>(null);

  @Output() saved = new EventEmitter<any>();
  @Output() onClose = new EventEmitter<void>();

  // Estados de carga (Signals)
  isSaving = signal<boolean>(false);
  isSearching = signal<boolean>(false);
  /** Explicit error of the last save attempt (shown in the form; nothing was written). */
  errorMessage = signal<string>('');
  get checkoutHint(): string { return CHECKOUT_HINT; }

  dates = { start: '', end: '' };
  availableRooms: Room[] = [];
  guest = { name: '', doc_id: '', phone: '', email: '', notes: '' };
  /** Registered guest chosen for a NEW reservation (from the suggestions or from the Huéspedes screen). */
  linkedGuest: Guest | null = null;
  dateUtils = inject(DateUtilsService);

  /** Correction of the guest of the reservation being edited; saved on its own, apart from dates and amounts. */
  guestEdit = { name: '', phone: '' };
  readonly guestError = signal('');
  readonly isSavingGuest = signal(false);

  // 🚨 FECHA BLINDADA (Ignora UTC, toma hora local de México)
  minDate = (() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  })();

  selectedRoomForRes: Room | null = null; // Para modo simple
  selectedRooms: Room[] = [];             // Para modo múltiple (Nuevo)
  isMultiBooking: boolean = false;        // El switch

  customTotal: number = 0;
  requiresInvoice: boolean = false;       // Nuevo control para requerir factura

  /** Entry date changed: a missing or non-later check-out becomes the next day (displayed as 12:00). */
  setStart(value: string) {
    this.dates.start = value;
    if (value && (!this.dates.end || this.dates.end <= value)) this.dates.end = defaultCheckOutDay(value);
    this.availableRooms = [];
    this.selectedRoomForRes = null;
    this.errorMessage.set('');
  }

  /** Why the dates cannot be saved ('' when they can, or when they are still empty). */
  get dateError(): string {
    if (!this.dates.start || !this.dates.end) return '';
    const r = validateReservationDates(this.dates.start, this.dates.end);
    return r.ok ? '' : r.error;
  }

  /** Editing is refused by role/date (non-ADMIN on a past reservation): the text to show, or ''. */
  get modifyError(): string {
    const res = this.reservationToEdit();
    if (!res) return '';
    const d = canModifyReservation(this.auth?.currentUser()?.role, res.check_out, undefined, this.dates.end || res.check_out);
    return d.ok ? '' : d.error;
  }

  /** Dates valid and the role allowed: the save/search buttons may be enabled. */
  get canSubmitDates(): boolean { return !!this.dates.start && !!this.dates.end && !this.dateError && !this.modifyError; }

  get guestChanged(): boolean {
    return !!this.reservationToEdit() && (this.guestEdit.name.trim() !== this.guest.name.trim() || this.guestEdit.phone.trim() !== this.guest.phone.trim());
  }

  async saveGuestCorrection(): Promise<void> {
    const res = this.reservationToEdit();
    if (!res || !this.guestChanged || this.isSavingGuest()) return;
    if (!this.guestEdit.name.trim()) { this.guestError.set('Ingrese el nombre del huésped.'); return; }
    this.guestError.set('');
    this.isSavingGuest.set(true);
    try {
      const others = await this.bookingService.countOtherBookingsOfGuest(res.id);
      if (others > 0 && !window.confirm(
        `«${this.guest.name}» tiene ${others} reserva(s) más, incluidas las pasadas. El cambio se verá en todas.\n\n` +
        `¿Es la misma persona y solo quiere corregir sus datos?`
      )) return;
      await this.bookingService.correctGuest(res.id, { full_name: this.guestEdit.name, phone: this.guestEdit.phone });
      alert('✅ Datos del huésped corregidos.');
      this.saved.emit();
      this.resetForm();
      this.onClose.emit();
    } catch (e) {
      console.error(e);
      this.guestError.set(e instanceof Error && e.message ? e.message : 'No se pudo corregir el huésped.');
    } finally {
      this.isSavingGuest.set(false);
    }
  }

  recalculateTotal() {
    if (this.reservationToEdit()) return;

    const noches = this.getNights(this.dates.start, this.dates.end);
    let baseTotal = 0;
    if (this.isMultiBooking) {
      baseTotal = this.selectedRooms.reduce((acc, room) => acc + (noches * room.price_night), 0);
    } else {
      baseTotal = noches * (this.selectedRoomForRes?.price_night || 0);
    }

    // 🛠️ CÁLCULO DINÁMICO FISCAL (16% IVA + 2% ISH)
    this.customTotal = baseTotal;
  }

  toggleRoom(room: Room) {
    if (this.isMultiBooking) {
      const index = this.selectedRooms.findIndex(r => r.id === room.id);
      if (index >= 0) this.selectedRooms.splice(index, 1);
      else this.selectedRooms.push(room);
    } else {
      this.selectedRoomForRes = room;
    }
    this.recalculateTotal();
  }

  isRoomSelected(room: Room): boolean {
    if (this.isMultiBooking) {
      return this.selectedRooms.some(r => r.id === room.id);
    } else {
      return this.selectedRoomForRes?.id === room.id;
    }
  }

  /** The registered guest already has this value, so it is not edited here. */
  locked(field: 'full_name' | 'phone' | 'email' | 'doc_id'): boolean {
    const value = this.linkedGuest?.[field];
    return !!(field === 'email' ? realEmail(value) : field === 'doc_id' ? realDoc(value) : String(value ?? '').trim());
  }

  pickGuest(g: Guest) {
    this.linkedGuest = g;
    this.guest = {
      ...this.guest, name: g.full_name?.trim() ?? '', phone: g.phone || this.guest.phone,
      email: realEmail(g.email) || this.guest.email, doc_id: realDoc(g.doc_id) || this.guest.doc_id
    };
  }

  clearGuest() {
    this.linkedGuest = null;
    this.guest = { ...this.guest, name: '', phone: '', email: '', doc_id: '' };
  }

  ngOnInit() {
    const chosen = this.adminService.guestToBook();
    if (chosen && !this.reservationToEdit()) this.pickGuest(chosen);
    this.adminService.guestToBook.set(null);
    if (this.room()) {
      this.selectedRoomForRes = this.room();
    }
    const draft = this.stayDraft.dates();
    this.stayDraft.dates.set(null);
    if (draft && !this.reservationToEdit()) {
      this.dates = { ...draft };
      void this.searchRooms(); // keeps the chosen room selected and fills in the total
    }
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['reservationToEdit'] && this.reservationToEdit()) {
      const res = this.reservationToEdit();
      this.linkedGuest = null;
      this.dates.start = bookingDay(res.check_in);
      this.dates.end = bookingDay(res.check_out);
      this.guest.name = res.hotel_guests_data?.full_name || res.guest_name || '';
      let doc_id = this.guest.doc_id;
      if (doc_id && doc_id.startsWith('INT-')) {
        doc_id = ''; // Lo dejamos vacío visualmente
      }
      let email = this.guest.email;
      if (email && email.startsWith('no-email-')) {
        email = ''; // Lo dejamos vacío visualmente
      }
      this.guest.doc_id = doc_id;
      this.guest.email = email;
      this.guest.phone = res.hotel_guests_data?.phone || res.guest_phone || '';
      this.guest.notes = res.hotel_guests_data?.notes || res.guest_notes || '';

      this.guestEdit = { name: this.guest.name, phone: this.guest.phone };
      this.guestError.set('');

      this.requiresInvoice = res.is_invoiced === true;
      this.customTotal = res.total_amount || 0;

      // Ejecutamos la búsqueda para mostrar la habitación actual como seleccionada
      this.searchRooms();
    }
  }

  /* Calcula la cantidad de noches entre dos fechas */
  getNights(start: string, end: string): number {
    if (!start || !end) return 0;
    const startDate = new Date(start);
    const endDate = new Date(end);
    const diffTime = endDate.getTime() - startDate.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays > 0 ? diffDays : 0;
  }

  /* Busca habitaciones disponibles en las fechas seleccionadas */
  async searchRooms() {
    if (!this.dates.start || !this.dates.end) {
      alert('Seleccione fechas de entrada y salida');
      return;
    }
    if (this.dateError) return; // shown inline

    this.errorMessage.set('');
    this.isSearching.set(true); // 3. ENCENDEMOS EL LOADING

    try {
      const allRooms = this.bookingService.rooms();
      const excludeId = this.reservationToEdit()?.id;
      this.availableRooms = await this.bookingService.checkAvailability(
        this.dates.start,
        this.dates.end,
        allRooms,
        excludeId
      );

      if (this.room()) {
        const isStillAvailable = this.availableRooms.some(r => r.id === this.room()?.id);
        if (!isStillAvailable) {
          alert(`La Habitación ${this.room()?.room_number} ya está reservada en esas fechas. Mostrando otras.`);
          this.selectedRoomForRes = null;
        } else {
          this.selectedRoomForRes = this.room();
          this.recalculateTotal();
        }
      }

      if (this.availableRooms.length === 0) {
        alert('No hay habitaciones disponibles.');
      }
    } catch (e) {
      console.error(e);
      this.availableRooms = [];
      this.errorMessage.set('No se pudo consultar la disponibilidad. Revise la conexión e intente de nuevo.');
    } finally {
      this.isSearching.set(false); // 4. APAGAMOS EL LOADING
    }
  }

  /* Confirma y guarda la reserva */
  /* Confirma y guarda la reserva o cotización */
  async confirmReservation(intendedStatus: 'pending' | 'confirmed' = 'confirmed') {
    // Validaciones
    if (this.isMultiBooking && this.selectedRooms.length === 0) return;
    if (!this.isMultiBooking && !this.selectedRoomForRes) return;

    if (!this.guest.name) {
      alert('Ingrese el nombre del huésped');
      return;
    }
    if (this.isSaving()) return;
    if (!this.canSubmitDates) { this.errorMessage.set(this.dateError || this.modifyError || 'Indique fechas de entrada y salida válidas.'); return; }

    if (this.guestChanged) { this.errorMessage.set('Guarde primero la corrección del huésped.'); return; }

    this.errorMessage.set('');
    this.isSaving.set(true);
    const noches = this.getNights(this.dates.start, this.dates.end);

    // Preparamos datos comunes del huésped
    let doc_id = this.guest.doc_id;
    if (doc_id && doc_id.startsWith('INT-')) doc_id = '';
    let email = this.guest.email;
    if (email && email.startsWith('no-email-')) email = '';

    try {
      if (this.reservationToEdit()) {
        // Extensión de Estancia / Modificación

        // 🧠 LÓGICA DE RECALIBRACIÓN FINANCIERA
        const updatedTotal = this.customTotal;
        const currentPaid = Number(this.reservationToEdit().amount_paid) || 0;
        let newPaymentStatus = this.reservationToEdit().payment_status;

        // Si al ampliar los días el costo supera lo pagado, degradamos el estatus de pago
        if (currentPaid >= updatedTotal) {
          newPaymentStatus = 'paid';
        } else if (currentPaid > 0) {
          newPaymentStatus = 'partial';
        } else {
          newPaymentStatus = 'pending';
        }

        const updateData = {
          id: this.reservationToEdit().id,
          room_id: this.selectedRoomForRes ? this.selectedRoomForRes.id : this.reservationToEdit().room_id,
          check_in: this.dates.start,
          check_out: this.dates.end,
          total_amount: updatedTotal,
          amount_paid: currentPaid,
          payment_status: newPaymentStatus, // 🛠️ Estatus dinámico inyectado
          notes: this.guest.notes,
          is_invoiced: this.requiresInvoice
        };

        await this.bookingService.updateReservation(updateData);
        alert('✅ Estancia ampliada/actualizada correctamente.');

        this.saved.emit();
        this.resetForm();
        this.onClose.emit();
      } else {
        // --- NUEVA LÓGICA DE CREACIÓN ---
        const roomsToBook = this.isMultiBooking ? this.selectedRooms : [this.selectedRoomForRes!];
        const totalPerRoom = this.customTotal / roomsToBook.length;
        let successCount = 0;
        // Shared by every room: the first one registers the guest (when new) and the others reuse the same record.
        let guestId: number | null = this.linkedGuest?.id ?? null;
        let guestPatch = this.linkedGuest ? missingGuestData(this.linkedGuest, { phone: this.guest.phone, email, doc_id }) : null;

        for (const room of roomsToBook) {
          const reservationData = {
            room_id: room.id,
            guest_id: guestId,
            guest_patch: guestPatch,
            full_name: this.guest.name,
            doc_id: doc_id,
            email: email,
            phone: this.guest.phone,
            notes: this.guest.notes,
            check_in: this.dates.start,
            check_out: this.dates.end,
            total_amount: totalPerRoom,
            is_invoiced: this.requiresInvoice,
            // 🧠 ESTADOS DINÁMICOS BASADOS EN EL BOTÓN CLICKEADO
            status: intendedStatus,
            payment_status: intendedStatus === 'confirmed' ? 'paid' : 'pending',
            amount_paid: intendedStatus === 'confirmed' ? totalPerRoom : 0
          };

          const result = await this.bookingService.createFutureReservation(reservationData, room.id);
          if (!result) continue;
          successCount++;
          guestId = reservationData.guest_id;
          guestPatch = null;
        }

        if (successCount > 0) {
          const label = intendedStatus === 'pending' ? 'Cotización(es) bloqueada(s)' : 'Reserva(s) confirmada(s)';
          alert(`¡Éxito! ${successCount} ${label} correctamente.`);
          this.saved.emit();
          this.resetForm();
          this.onClose.emit();
        }
      }
    } catch (e) {
      console.error(e);
      this.errorMessage.set(e instanceof Error && e.message ? e.message : 'Ocurrió un error al procesar las reservas.');
    } finally {
      this.isSaving.set(false);
    }
  }

  // Modifica resetForm para asegurar que apague el switch si se cancela o cierra total
  private resetForm() {
    this.dates = { start: '', end: '' };
    this.availableRooms = [];
    this.selectedRoomForRes = null;
    this.selectedRooms = [];
    this.guest = { name: '', doc_id: '', phone: '', email: '', notes: '' };
    this.guestEdit = { name: '', phone: '' };
    this.linkedGuest = null;
    this.isMultiBooking = false;
    this.customTotal = 0;
    this.requiresInvoice = false;
  }

  cancelEdit() {
    // 1. Limpiamos el formulario local
    this.resetForm();
    // 2. Avisamos al componente padre que deje de mandarnos la reserva para editar
    this.onClose.emit();
  }


}