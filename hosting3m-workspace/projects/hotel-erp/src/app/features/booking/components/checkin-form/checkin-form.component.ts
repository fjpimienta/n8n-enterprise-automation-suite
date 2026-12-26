import { Component, Output, EventEmitter, input, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { FormGroup, FormControl, Validators, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { Guest, Room } from '@core/models/hotel.types';
import { AdminService } from '@features/admin/services/admin.service';
import { toLocalDateString } from '@shared/services/data-utils.service';
import { TenantService } from 'core-auth';
import { missingGuestData, realDoc, realEmail } from '@features/admin/logic/guest-directory';
import { GuestPickerComponent } from '../guest-picker/guest-picker.component';
import { checkinSummary } from '../../logic/stay-account';
import { formatMoney } from '../../../../next/logic/balance-due';
import {
  DEFAULT_HOURLY_HOURS, HOURLY_PRESETS, HOURLY_SUGGESTED_PRICE, MAX_HOURLY_HOURS, StayMode, StayReport, defaultCheckOut,
  defaultGuestName, dayOf, localToMs, normalizeHours, nowInMexico, stayTimestamps, validateStay, HOURLY_GUEST_NAME
} from '../../logic/stay-capture';
import { checkBackdate } from '../../logic/backdate';
import { bookingDay, todayInMexico } from '../../../finance/logic/cash-ledger';

@Component({
  selector: 'app-checkin-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, GuestPickerComponent],
  templateUrl: './checkin-form.component.html',
  styleUrl: './checkin-form.component.css'
})
export class CheckinFormComponent implements OnInit {
  private adminService = inject(AdminService);
  private cdr = inject(ChangeDetectorRef);
  private tenantService = inject(TenantService);

  room = input.required<Room | null>();
  reservation = input<any | null>(null);
  /** Driven by the parent while the check-in is being written (its alert used to be the only feedback). */
  submitting = input(false);
  errorMessage = input('');
  /** ADMIN only: an arrival before today is refused for everyone else. */
  canBackdate = input(false);

  @Output() saved = new EventEmitter<any>();
  @Output() onClose = new EventEmitter<void>();

  activeRes: any = null;
  /** Registered guest of this stay: the one picked for a walk-in, or the guest of the reservation. */
  linkedGuest: Partial<Guest> | null = null;
  standardPrice: number = 0;
  discountAmount: number = 0;
  daysCount: number = 1;

  // Hourly rentals / late capture (pure rules in logic/stay-capture.ts)
  readonly presets = HOURLY_PRESETS;
  readonly maxHours = MAX_HOURLY_HOURS;
  /** CDMX "now" taken when the form opens and refreshed on submit; it is also the `max` of the arrival field. */
  nowLocal = nowInMexico();
  stayMode: StayMode = 'night';
  hours = DEFAULT_HOURLY_HOURS;
  /** Hourly check-out (`YYYY-MM-DDTHH:mm`), derived from the arrival and the hours. */
  hourlyCheckOut = '';

  checkinForm = new FormGroup({
    full_name: new FormControl('', [Validators.required]),
    phone: new FormControl(''),
    email: new FormControl('', [Validators.email]),
    doc_id: new FormControl(''),
    city: new FormControl(''),
    state: new FormControl(''),
    country: new FormControl('México'),
    arrival_at: new FormControl(nowInMexico(), [Validators.required]),
    check_out: new FormControl('', [Validators.required]),
    total_amount: new FormControl(0, [Validators.required, Validators.min(0)]),
    initial_payment_type: new FormControl('pending'),
    amount_paid: new FormControl<number | null>(0, [Validators.min(0)]),
    payment_method: new FormControl('cash'),
    vip_status: new FormControl(false),
    requires_invoice: new FormControl(false),
    is_invoiced: new FormControl(false),
    notes: new FormControl('')
  });

  ngOnInit() {
    this.checkinForm.patchValue({ arrival_at: this.nowLocal }, { emitEvent: false });
    this.checkinForm.get('check_out')?.valueChanges.subscribe(() => {
      this.calculateStandardPrice();
      this.cdr.detectChanges();
    });

    this.checkinForm.get('arrival_at')?.valueChanges.subscribe(() => {
      this.syncStay();
      this.cdr.detectChanges();
    });

    this.checkinForm.get('total_amount')?.valueChanges.subscribe((val) => {
      this.calculateDiscount(val || 0);
      // Si está en modo "Cobrado Total", actualizamos el abono automáticamente
      if (this.checkinForm.get('initial_payment_type')?.value === 'full') {
        this.checkinForm.patchValue({ amount_paid: val || 0 }, { emitEvent: false });
      }
      this.cdr.detectChanges();
    });

    // Payment mode state machine: controls amount_paid and payment_method fields
    this.checkinForm.get('initial_payment_type')?.valueChanges.subscribe(mode => {
      const total = this.checkinForm.get('total_amount')?.value || 0;
      const paymentMethodCtrl = this.checkinForm.get('payment_method');

      if (mode === 'full') {
        this.checkinForm.patchValue({ amount_paid: total }, { emitEvent: false });
        paymentMethodCtrl?.setValidators([Validators.required]);
      } else if (mode === 'pending') {
        this.checkinForm.patchValue({ amount_paid: 0 }, { emitEvent: false });
        paymentMethodCtrl?.clearValidators();
      } else if (mode === 'partial') {
        const currentPaid = this.checkinForm.get('amount_paid')?.value;
        if (currentPaid === total || currentPaid === 0) {
          this.checkinForm.patchValue({ amount_paid: null }, { emitEvent: false });
        }
        paymentMethodCtrl?.setValidators([Validators.required]);
      }

      paymentMethodCtrl?.updateValueAndValidity({ emitEvent: false });
      this.cdr.detectChanges();
    });

    this.checkinForm.get('is_invoiced')?.valueChanges.subscribe(() => {
      this.calculateStandardPrice();
      this.cdr.detectChanges();
    });

    let passedRes = this.reservation();
    const currentRoom = this.room();

    // 🚨 FIX: Blindaje para no auto-llenar el formulario con reservas del futuro
    if (passedRes && passedRes.id) {
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const inStr = bookingDay(passedRes.check_in);

      if (inStr <= todayStr) {
        this.activeRes = passedRes;
      } else {
        this.activeRes = null; // Ignorar la reserva futura para el formulario Walk-in
      }
    } else if (currentRoom) {
      const allRes = this.adminService.reservations();
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      this.activeRes = allRes.find(r => {
        if (Number(r.room_id) !== Number(currentRoom.id)) return false;

        const status = String(r.status || '').toLowerCase().trim();
        if (!['confirmed', 'pending'].includes(status)) return false;

        const inStr = bookingDay(r.check_in);
        const outStr = bookingDay(r.check_out);

        return inStr <= todayStr && outStr >= todayStr;
      });
    }

    if (this.activeRes) {
      this.fillWithReservationData(this.activeRes);
    } else {
      this.initDefaultValues();
      this.calculateStandardPrice();
    }

    this.cdr.detectChanges();
  }

  calculateStandardPrice() {
    if (this.stayMode === 'hourly') return; // hourly price is a suggestion, handled by setStayMode/syncStay
    const roomData = this.room();
    const checkOutDate = this.checkinForm.get('check_out')?.value;

    if (roomData && checkOutDate) {
      let startDateStr = toLocalDateString();
      const res = this.activeRes;

      if (res && res.check_in) {
        startDateStr = bookingDay(res.check_in);
      }

      const start = new Date(startDateStr + 'T00:00:00');
      const end = new Date(checkOutDate + 'T00:00:00');

      const diffTime = end.getTime() - start.getTime();
      this.daysCount = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));

      const basePrice = this.daysCount * (roomData.price_night || 0);
      const wantsInvoice = this.checkinForm.get('is_invoiced')?.value;

      this.standardPrice = basePrice;

      const currentTotal = this.checkinForm.get('total_amount')?.value;
      if (!res || currentTotal === 0 || currentTotal === null) {
        this.checkinForm.patchValue({ total_amount: this.standardPrice }, { emitEvent: false });
        this.calculateDiscount(this.standardPrice);
      } else {
        this.calculateDiscount(currentTotal || 0);
      }
    }
  }

  calculateDiscount(amountCharged: number) {
    if (this.stayMode === 'hourly') amountCharged = this.standardPrice; // no discount concept for hourly rentals
    this.discountAmount = Math.max(0, this.standardPrice - amountCharged);
    const notesControl = this.checkinForm.get('notes');
    if (this.discountAmount > 0) {
      notesControl?.addValidators(Validators.required);
    } else {
      notesControl?.removeValidators(Validators.required);
    }
    notesControl?.updateValueAndValidity({ emitEvent: false });
  }

  /** The registered guest already has this value: it is not edited here, because the check-in would not save the change. */
  locked(field: 'full_name' | 'phone' | 'email' | 'doc_id' | 'city' | 'state' | 'country'): boolean {
    const value = this.linkedGuest?.[field];
    return !!(field === 'email' ? realEmail(value) : field === 'doc_id' ? realDoc(value) : String(value ?? '').trim());
  }

  pickGuest(g: Guest) {
    this.linkedGuest = g;
    this.checkinForm.patchValue({
      full_name: g.full_name?.trim(), phone: g.phone || this.checkinForm.value.phone || '',
      email: realEmail(g.email) || this.checkinForm.value.email || '', doc_id: realDoc(g.doc_id) || this.checkinForm.value.doc_id || '',
      city: g.city || this.checkinForm.value.city || '', state: g.state || this.checkinForm.value.state || '',
      country: g.country || this.checkinForm.value.country || 'México',
      vip_status: g.vip_status === true, requires_invoice: g.requires_invoice === true
    });
  }

  clearGuest() {
    this.linkedGuest = null;
    this.checkinForm.patchValue({
      full_name: '', phone: '', email: '', doc_id: '', city: '', state: '', country: 'México', vip_status: false, requires_invoice: false
    });
  }

  readonly money = formatMoney;

  /** Total, what will be paid once confirmed, balance left and what this step collects (only the increase). */
  get summary() {
    const f = this.checkinForm.getRawValue();
    const type = f.initial_payment_type;
    const paidAfter = type === 'full' ? f.total_amount : type === 'pending' ? 0 : f.amount_paid;
    return checkinSummary(f.total_amount, paidAfter, this.activeRes?.amount_paid, this.alreadyPaid);
  }

  /** The reservation is already marked paid: nothing is collected at check-in (legacy rows may have amount_paid < total). */
  get alreadyPaid(): boolean { return !!this.activeRes && String(this.activeRes.payment_status ?? '').toLowerCase().trim() === 'paid'; }
  get isHourly(): boolean { return this.stayMode === 'hourly'; }
  /** The mode switch only exists for walk-ins: a reservation keeps its own nights. */
  get canChooseMode(): boolean { return !this.activeRes; }

  setStayMode(mode: StayMode) {
    if (this.stayMode === mode || !this.canChooseMode) return;
    const prevSuggested = this.standardPrice;
    this.stayMode = mode;
    const total = Number(this.checkinForm.get('total_amount')?.value) || 0;
    const name = this.checkinForm.get('full_name')?.value;
    if (mode === 'hourly') {
      this.checkinForm.patchValue({ full_name: defaultGuestName('hourly', name) }, { emitEvent: false });
      this.standardPrice = HOURLY_SUGGESTED_PRICE;
      this.discountAmount = 0;
      this.daysCount = 0;
      if (total === 0 || total === prevSuggested) this.checkinForm.patchValue({ total_amount: HOURLY_SUGGESTED_PRICE });
      this.syncStay();
    } else {
      if (String(name ?? '').trim() === HOURLY_GUEST_NAME) this.checkinForm.patchValue({ full_name: '' }, { emitEvent: false });
      this.checkinForm.patchValue({ check_out: defaultCheckOut('night', this.arrival) }, { emitEvent: false });
      this.calculateStandardPrice();
      if (total === 0 || total === prevSuggested) this.checkinForm.patchValue({ total_amount: this.standardPrice });
    }
    this.cdr.detectChanges();
  }

  setHours(hours: unknown) {
    this.hours = normalizeHours(hours);
    this.syncStay();
    this.cdr.detectChanges();
  }

  /** Arrival chosen in the form (CDMX wall clock). */
  get arrival(): string { return String(this.checkinForm.get('arrival_at')?.value ?? ''); }

  /** Keeps the hourly check-out in step with the arrival and the hours. */
  private syncStay() {
    if (this.stayMode !== 'hourly') return;
    this.hourlyCheckOut = defaultCheckOut('hourly', this.arrival, this.hours);
    // The date control must stay filled (it is required); the stored value is built from hourlyCheckOut.
    this.checkinForm.patchValue({ check_out: dayOf(this.hourlyCheckOut) }, { emitEvent: false });
  }

  /** Live validation report (errors block the button, warnings only inform). */
  get report(): StayReport {
    const f = this.checkinForm.getRawValue();
    const base = this.stayReport(f);
    const when = checkBackdate({ value: this.arrival, today: todayInMexico(), canBackdate: this.canBackdate() });
    if (when.ok || base.errors.some(e => e.code === 'bad_arrival' || e.code === 'future_arrival')) return base;
    return { ...base, errors: [{ code: 'bad_arrival', message: when.error }, ...base.errors], canSubmit: false };
  }

  private stayReport(f: any): StayReport {
    return validateStay({
      mode: this.stayMode,
      arrival: this.arrival,
      checkOut: this.isHourly ? this.hourlyCheckOut : String(f.check_out ?? ''),
      hours: this.hours,
      total: f.total_amount,
      now: this.nowLocal,
      checkOutEditable: !this.activeRes,
      tenantId: this.tenantService.activeTenantId()
    });
  }

  get arrivalIsLate(): boolean {
    const a = localToMs(this.arrival), n = localToMs(this.nowLocal);
    return !Number.isNaN(a) && !Number.isNaN(n) && n - a >= 30 * 60_000;
  }

  useHourlyMode() { this.setStayMode('hourly'); }

  private initDefaultValues() {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);

    // 🚨 FECHA BLINDADA: Evita que a las 18:00 hrs salte 2 días al futuro
    const year = tomorrow.getFullYear();
    const month = String(tomorrow.getMonth() + 1).padStart(2, '0');
    const day = String(tomorrow.getDate()).padStart(2, '0');
    const dateString = `${year}-${month}-${day}`;

    this.checkinForm.patchValue({
      arrival_at: this.nowLocal,
      check_out: dateString,
      full_name: '',
      phone: '',
      email: '',
      doc_id: '',
      city: '',
      state: '',
      country: 'México',
      total_amount: 0,
      initial_payment_type: 'pending',
      amount_paid: 0,
      vip_status: false,
      requires_invoice: false,
      is_invoiced: false,
      payment_method: 'cash',
      notes: ''
    }, { emitEvent: false });
  }

  private fillWithReservationData(res: any) {
    if (!res) return;

    const guestData = res.hotel_guests_data || res.guest || {};
    if (Number(res.guest_id) > 0 && String(guestData.full_name ?? '').trim()) this.linkedGuest = guestData;

    let docId = guestData.doc_id || res.guest_doc_id || '';
    if (docId.startsWith('INT-')) docId = '';

    let email = guestData.email || res.guest_email || '';
    if (email.startsWith('no-email-')) email = '';

    let checkOutStr = '';
    if (res.check_out) {
      checkOutStr = bookingDay(res.check_out);
    }

    // Calcular estado inicial basado en abonos previos
    const total = res.total_amount || 0;
    const paid = res.amount_paid || 0;
    let paymentType = 'pending';

    if ((paid >= total && total > 0) || String(res.payment_status ?? '').toLowerCase().trim() === 'paid') paymentType = 'full';
    else if (paid > 0) paymentType = 'partial';

    this.checkinForm.patchValue({
      full_name: guestData.full_name || res.guest_name || '',
      phone: guestData.phone || res.guest_phone || '',
      email: email,
      doc_id: docId,
      city: guestData.city || '',
      state: guestData.state || '',
      country: guestData.country || 'México',
      check_out: checkOutStr,
      total_amount: total,
      initial_payment_type: paymentType,
      amount_paid: paid,
      vip_status: guestData.vip_status || false,
      requires_invoice: res.is_invoiced || false,
      is_invoiced: res.is_invoiced || false,
      payment_method: res.payment_method || 'cash',
      notes: res.notes || ''
    });

    setTimeout(() => {
      this.calculateStandardPrice();
      if (res.total_amount !== undefined) {
        this.checkinForm.patchValue({ total_amount: res.total_amount });
      }
    });
  }

  confirmCheckin() {
    if (this.submitting()) return;
    // Fresh clock + full stay validation (arrival not in the future, check-out after arrival, tenant present).
    this.nowLocal = nowInMexico();
    const report = this.report;
    if (!report.canSubmit) {
      this.checkinForm.markAllAsTouched();
      return;
    }

    const formVal = this.checkinForm.getRawValue(); // Obtenemos valores incluso si están bloqueados

    if (!formVal.doc_id || formVal.doc_id.trim() === '') {
      this.checkinForm.patchValue({ doc_id: this.adminService.generateInternalId() });
    }

    if (!formVal.email || formVal.email.trim() === '') {
      this.checkinForm.patchValue({ email: this.adminService.generateDummyEmail() });
    }

    const finalVal = this.checkinForm.getRawValue();

    // 🛑 BLINDAJE MATEMÁTICO ANTES DE ENVIAR
    if (finalVal.initial_payment_type === 'partial') {
      const paid = Number(finalVal.amount_paid) || 0;
      const total = Number(finalVal.total_amount) || 0;

      if (paid <= 0) {
        alert('❌ El anticipo debe ser mayor a $0.');
        return;
      }
      if (paid >= total) {
        alert('❌ El anticipo no puede ser igual o mayor al total. Si desea liquidar la cuenta completa, seleccione la opción "Liquida Ahora".');
        return;
      }
    }

    if (this.checkinForm.valid) {
      const stay = stayTimestamps(this.stayMode, this.arrival, this.isHourly ? this.hourlyCheckOut : String(finalVal.check_out));
      // Inyectamos el cálculo matemático forzado para que nunca viaje un 0 accidental
      const payload = {
        ...finalVal,
        stay_mode: this.stayMode,
        arrival_at: stay.check_in,
        check_out: stay.check_out,
        amount_paid: this.alreadyPaid ? (Number(this.activeRes.amount_paid) || 0)
          : finalVal.initial_payment_type === 'full' ? finalVal.total_amount :
          finalVal.initial_payment_type === 'pending' ? 0 : finalVal.amount_paid,
        payment_method: finalVal.initial_payment_type === 'pending' ? null : finalVal.payment_method,
        guest_id: this.activeRes?.guest_id || (this.activeRes ? null : this.linkedGuest?.id) || null,
        // Data captured now that the registered guest did not have (e.g. the document or phone asked at the desk).
        guest_patch: this.linkedGuest ? missingGuestData(this.linkedGuest, finalVal as any) : null,
        discount_amount: this.discountAmount
      };

      this.saved.emit(payload);
    } else {
      this.checkinForm.markAllAsTouched();
    }
  }

  closeCheckinModal() {
    this.onClose.emit();
  }
}