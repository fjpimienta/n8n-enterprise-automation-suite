import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { AuthService, TenantService } from 'core-auth';
import { AdminService } from '@features/admin/services/admin.service';
import { Guest } from '@core/models/hotel.types';
import { GuestPickerComponent } from '../guest-picker/guest-picker.component';
import { BookingService } from '../../services/booking.service';
import { addDays, bookingDay, collectedBefore, todayInMexico } from '../../../finance/logic/cash-ledger';
import { can } from '../../../../next/logic/permissions';
import { balanceOf, formatMoney } from '../../../../next/logic/balance-due';
import { atHour, isValidDay } from '../../logic/backdate';
import { BACKFILL_DEFAULT_ARRIVAL_HOUR, arrivalOf, defaultDeparture, defaultTimes, noShowRefusal, pendingBookings, validateCompletedStay } from '../../logic/backfill';
import { PAYMENT_METHOD_OPTIONS, DEFAULT_PAYMENT_METHOD } from '../../logic/payment-form';
import { localToMs, nowInMexico, toStoredTimestamp } from '../../logic/stay-capture';
import { CollectionMethod } from '../../../finance/services/payment-ledger.service';

type RowState = 'draft' | 'saving' | 'saved' | 'error';

interface StayRow {
  key: number; roomId: string; guestName: string; arrival: string; departure: string;
  total: string; paid: string; method: string; state: RowState; message: string;
  /** Registered guest picked for the stay. */
  guest: Guest | null;
  /** Guest this row already registered in a failed attempt: the retry reuses it. */
  createdGuestId: number | null;
}

interface BookingRow {
  arrival: string; departure: string; collect: boolean; method: string; state: RowState; message: string;
}

/**
 * "Captura atrasada" (ADMIN only): lets the administrator record, in one session, what happened on days nobody
 * captured: stays that already ended, stays still open in the system, and reservations whose arrival was never
 * registered. Every write goes through `BookingService`, which checks the role, the company and the closed-period rule.
 */
@Component({
  selector: 'app-backfill-capture',
  standalone: true,
  imports: [CommonModule, FormsModule, GuestPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="container-xl px-0 px-md-3 py-0 py-md-3">
    @if (!allowed) {
      <div class="alert alert-danger" role="alert">Solo un administrador puede usar esta pantalla.</div>
    } @else {
    <div class="card mb-3"><div class="card-body p-3 d-flex flex-wrap align-items-end gap-3">
      <div>
        <label class="form-label" for="bf-day">Día a capturar</label>
        <input id="bf-day" type="date" class="form-control" [max]="today" [ngModel]="day()" (ngModelChange)="setDay($event)">
      </div>
      <div class="text-secondary small">Elige el día y captura abajo; cada cobro queda con la fecha en que ocurrió. Para varios días, repite con cada uno. Un mes cerrado rechaza los cobros: reábrelo antes en Cierre de periodos.</div>
    </div></div>

    <!-- 1. Finished stays -->
    <div class="card mb-3">
      <div class="card-header px-3 py-2"><h3 class="card-title">1. Estancias que ya terminaron</h3>
        <div class="card-actions"><button type="button" class="btn btn-sm btn-outline-primary" (click)="addRow()">+ Agregar estancia</button></div></div>
      <div class="card-body p-3">
        @if (rows().length === 0) { <div class="text-secondary">Sin estancias por capturar. Usa «Agregar estancia» por cada huésped que llegó y salió.</div> }
        @for (r of rows(); track r.key; let i = $index) {
          <div class="border rounded p-2 mb-2" [class.border-success]="r.state === 'saved'" [class.border-danger]="r.state === 'error'">
            <div class="row g-2">
              <div class="col-6 col-md-2"><label class="form-label small mb-0">Habitación</label>
                <select class="form-select" [ngModel]="r.roomId" (ngModelChange)="patchRow(i, { roomId: $event })" [disabled]="locked(r)">
                  <option value="">—</option>
                  @for (room of rooms(); track room.id) { <option [value]="room.id">{{ room.room_number }}</option> }
                </select></div>
              <div class="col-6 col-md-2"><label class="form-label small mb-0">Huésped</label>
                <input class="form-control" [ngModel]="r.guestName" (ngModelChange)="patchRow(i, { guestName: $event, createdGuestId: null })" [disabled]="locked(r) || !!r.guest"></div>
              <div class="col-6 col-md-2"><label class="form-label small mb-0">Llegada</label>
                <input type="datetime-local" class="form-control" [max]="nowLocal" [ngModel]="r.arrival" (ngModelChange)="patchRow(i, { arrival: $event })" [disabled]="locked(r)"></div>
              <div class="col-6 col-md-2"><label class="form-label small mb-0">Salida</label>
                <input type="datetime-local" class="form-control" [max]="nowLocal" [ngModel]="r.departure" (ngModelChange)="patchRow(i, { departure: $event })" [disabled]="locked(r)"></div>
              <div class="col-4 col-md-1"><label class="form-label small mb-0">Total</label>
                <input class="form-control" inputmode="decimal" [ngModel]="r.total" (ngModelChange)="patchRow(i, { total: $event })" [disabled]="locked(r)"></div>
              <div class="col-4 col-md-1"><label class="form-label small mb-0">Cobrado</label>
                <input class="form-control" inputmode="decimal" [ngModel]="r.paid" (ngModelChange)="patchRow(i, { paid: $event })" [disabled]="locked(r)"></div>
              <div class="col-4 col-md-2"><label class="form-label small mb-0">Método</label>
                <select class="form-select" [ngModel]="r.method" (ngModelChange)="patchRow(i, { method: $event })" [disabled]="locked(r)">
                  @for (m of methods; track m.value) { <option [value]="m.value">{{ m.label }}</option> }
                </select></div>
            </div>
            @if (!locked(r)) {
              <app-guest-picker [name]="r.guestName" [selected]="r.guest" (picked)="pickGuest(i, $event)" (cleared)="clearGuest(i)" />
            }
            <div class="d-flex align-items-center gap-2 mt-2">
              @if (r.state === 'saved') { <span class="text-success small">✓ {{ r.message }}</span> }
              @else if (r.state === 'error') { <span class="text-danger small">{{ r.message }}</span> }
              @else if (r.state === 'saving') { <span class="text-secondary small">Guardando…</span> }
              @if (r.state !== 'saved') { <button type="button" class="btn btn-sm btn-link text-danger ms-auto" [disabled]="r.state === 'saving'" (click)="removeRow(i)">Quitar</button> }
            </div>
          </div>
        }
        @if (pendingRows() > 0) {
          <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="saveRows()">Guardar {{ pendingRows() }} estancia(s)</button>
        }
      </div>
    </div>

    <!-- 2. Still in house -->
    <div class="card mb-3">
      <div class="card-header px-3 py-2"><h3 class="card-title">2. Siguen «en casa» en el sistema ({{ pending().inHouse.length }})</h3></div>
      <div class="card-body p-3">
        @if (loading()) { <div class="text-secondary">Cargando…</div> }
        @else if (pending().inHouse.length === 0) { <div class="text-secondary">Ninguna estancia abierta.</div> }
        @for (b of pending().inHouse; track b.id) {
          <div class="border rounded p-2 mb-2" [class.border-success]="st(b).state === 'saved'" [class.border-danger]="st(b).state === 'error'">
            <div class="d-flex flex-wrap gap-3 align-items-end">
              <div class="me-auto"><strong>Hab. {{ roomNumber(b) }}</strong> · {{ guestOf(b) }}
                <div class="text-secondary small">Llegó {{ dayOf(b.check_in) }} · saldo {{ money(balance(b)) }}</div></div>
              <div><label class="form-label small mb-0">Salida real</label>
                <input type="datetime-local" class="form-control" [max]="nowLocal" [ngModel]="st(b).departure" (ngModelChange)="patchBooking(b, { departure: $event })" [disabled]="locked(st(b))"></div>
              @if (balance(b) > 0) {
                <div class="form-check mb-2"><input class="form-check-input" type="checkbox" [id]="'c-' + b.id" [ngModel]="st(b).collect" (ngModelChange)="patchBooking(b, { collect: $event })" [disabled]="locked(st(b))"><label class="form-check-label" [for]="'c-' + b.id">Cobrar saldo</label></div>
                @if (st(b).collect) {
                  <div><label class="form-label small mb-0">Método</label>
                    <select class="form-select" [ngModel]="st(b).method" (ngModelChange)="patchBooking(b, { method: $event })" [disabled]="locked(st(b))">
                      @for (m of methods; track m.value) { <option [value]="m.value">{{ m.label }}</option> }
                    </select></div>
                }
              }
              <button type="button" class="btn btn-primary" [disabled]="locked(st(b))" (click)="closeStay(b)">Registrar salida</button>
            </div>
            @if (st(b).message) { <div class="small mt-1" [class.text-success]="st(b).state === 'saved'" [class.text-danger]="st(b).state === 'error'">{{ st(b).message }}</div> }
          </div>
        }
      </div>
    </div>

    <!-- 3. Reservations whose arrival day passed -->
    <div class="card mb-4">
      <div class="card-header px-3 py-2"><h3 class="card-title">3. Reservas con llegada pasada y sin check-in ({{ pending().missedArrivals.length }})</h3></div>
      <div class="card-body p-3">
        @if (pending().missedArrivals.length > 0) {
          <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
            <div class="text-secondary small me-auto">Si el huésped no vino, pulsa «No llegó»: la reserva se cierra sin contar como estancia. Si dejó un pago, el hotel lo conserva como penalización.</div>
            @if (unpaid().length > 1) {
              <button type="button" class="btn btn-sm btn-outline-danger" data-test="no-show-all" [disabled]="busy()" (click)="closeAllNoShows()">Ninguna llegó: cerrar las {{ unpaid().length }} sin pagos</button>
            }
          </div>
        }
        @if (noShowResult()) { <div class="small mb-3" role="status" data-test="no-show-result">{{ noShowResult() }}</div> }
        @if (loading()) { <div class="text-secondary">Cargando…</div> }
        @else if (pending().missedArrivals.length === 0) { <div class="text-secondary">Ninguna reserva pendiente.</div> }
        @for (b of pending().missedArrivals; track b.id) {
          <div class="border rounded p-2 mb-2" [class.border-success]="st(b).state === 'saved'" [class.border-danger]="st(b).state === 'error'">
            <div class="d-flex flex-wrap gap-3 align-items-end">
              <div class="me-auto"><strong>Hab. {{ roomNumber(b) }}</strong> · {{ guestOf(b) }}
                <div class="text-secondary small">Reservada para {{ dayOf(b.check_in) }} · {{ paid(b) > 0 ? 'pagado ' + money(paid(b)) : 'sin pagos' }} · saldo {{ money(balance(b)) }}</div></div>
              <div><label class="form-label small mb-0">Llegada real</label>
                <input type="datetime-local" class="form-control" [max]="nowLocal" [ngModel]="st(b).arrival" (ngModelChange)="patchBooking(b, { arrival: $event })" [disabled]="locked(st(b))"></div>
              <div><label class="form-label small mb-0">Salida real</label>
                <input type="datetime-local" class="form-control" [max]="nowLocal" [ngModel]="st(b).departure" (ngModelChange)="patchBooking(b, { departure: $event })" [disabled]="locked(st(b))"></div>
              @if (balance(b) > 0) {
                <div class="form-check mb-2"><input class="form-check-input" type="checkbox" [id]="'m-' + b.id" [ngModel]="st(b).collect" (ngModelChange)="patchBooking(b, { collect: $event })" [disabled]="locked(st(b))"><label class="form-check-label" [for]="'m-' + b.id">Cobrar saldo</label></div>
                @if (st(b).collect) {
                  <div><label class="form-label small mb-0">Método</label>
                    <select class="form-select" [ngModel]="st(b).method" (ngModelChange)="patchBooking(b, { method: $event })" [disabled]="locked(st(b))">
                      @for (m of methods; track m.value) { <option [value]="m.value">{{ m.label }}</option> }
                    </select></div>
                }
              }
              @if (canCloseNoShow(b)) {
                <button type="button" class="btn btn-outline-danger" data-test="no-show" [disabled]="busy() || locked(st(b))" (click)="closeNoShow(b)">{{ paid(b) > 0 ? 'No llegó, conservar pago' : 'No llegó' }}</button>
              }
              <button type="button" class="btn btn-primary" [disabled]="busy() || locked(st(b))" (click)="completeReservation(b)">Registrar llegada y salida</button>
            </div>
            @if (st(b).message) { <div class="small mt-1" [class.text-success]="st(b).state === 'saved'" [class.text-danger]="st(b).state === 'error'">{{ st(b).message }}</div> }
          </div>
        }
      </div>
    </div>
    }
  </div>`
})
export class BackfillCaptureComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly tenant = inject(TenantService);
  private readonly admin = inject(AdminService);
  private readonly booking = inject(BookingService);

  readonly today = todayInMexico();
  readonly nowLocal = nowInMexico();
  readonly methods = PAYMENT_METHOD_OPTIONS;
  readonly money = formatMoney;
  readonly allowed = can(this.auth.currentUser()?.role, 'backdateCapture');

  readonly day = signal(addDays(this.today, -1));
  readonly rows = signal<StayRow[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly rooms = computed(() => this.booking.rooms());
  private readonly states = signal<Record<number, BookingRow>>({});
  private nextKey = 1;

  /** Fail-closed on the active company; only open stays and past reservations are offered. */
  readonly pending = computed(() => pendingBookings(this.admin.reservations(), this.today, this.tenant.activeTenantId()));
  /** Missed arrivals without any payment: the ones that can be closed together. */
  readonly unpaid = computed(() => this.pending().missedArrivals.filter(b => this.canCloseNoShow(b) && this.paid(b) === 0));
  readonly noShowResult = signal('');
  readonly pendingRows = computed(() => this.rows().filter(r => r.state !== 'saved').length);

  async ngOnInit(): Promise<void> {
    const asked = this.route.snapshot.queryParamMap.get('dia');
    if (asked && isValidDay(asked) && asked <= this.today) this.day.set(asked);
    if (!this.allowed) { this.loading.set(false); return; }
    this.booking.loadRooms();
    try { await this.admin.loadReservations(); } finally { this.loading.set(false); }
  }

  setDay(value: string): void { if (isValidDay(value) && value <= this.today) this.day.set(value); }

  locked(r: { state: RowState }): boolean { return r.state === 'saving' || r.state === 'saved'; }

  // ---- 1. finished stays ----
  addRow(): void {
    const t = defaultTimes(this.day(), nowInMexico());
    this.rows.update(list => [...list, {
      key: this.nextKey++, roomId: '', guestName: '', arrival: t.arrival, departure: t.departure,
      total: '', paid: '', method: DEFAULT_PAYMENT_METHOD, state: 'draft', message: '',
      guest: null, createdGuestId: null
    }]);
  }

  pickGuest(i: number, guest: Guest): void { this.patchRow(i, { guest, guestName: guest.full_name ?? '', createdGuestId: null }); }

  /** Back to typing: the name is emptied so that the picked person is not registered again by mistake. */
  clearGuest(i: number): void { this.patchRow(i, { guest: null, guestName: '', createdGuestId: null }); }

  removeRow(i: number): void { this.rows.update(list => list.filter((_, idx) => idx !== i)); }

  patchRow(i: number, patch: Partial<StayRow>): void {
    this.rows.update(list => list.map((r, idx) => idx === i ? { ...r, ...patch, state: r.state === 'error' ? 'draft' : r.state, message: '' } : r));
  }

  private setRow(key: number, patch: Partial<StayRow>): void {
    this.rows.update(list => list.map(r => r.key === key ? { ...r, ...patch } : r));
  }

  /** Saves the pending rows one after another; a failed row stays open with its message and the rest continue. */
  async saveRows(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    let registered = false;
    try {
      for (const r of this.rows().filter(x => x.state === 'draft' || x.state === 'error')) {
        const check = validateCompletedStay({
          roomId: r.roomId, guestName: r.guestName, guestId: r.guest?.id ?? r.createdGuestId, arrival: r.arrival, departure: r.departure, total: r.total, paid: r.paid,
          method: r.method, now: nowInMexico(), tenantId: this.tenant.activeTenantId(), canBackdate: this.allowed
        });
        if (!check.ok) { this.setRow(r.key, { state: 'error', message: check.error }); continue; }
        this.setRow(r.key, { state: 'saving', message: '' });
        try {
          await this.booking.captureCompletedStay(check.value);
          this.setRow(r.key, { state: 'saved', message: 'Estancia registrada.' });
          registered ||= !r.guest;
        } catch (e) {
          this.setRow(r.key, { createdGuestId: r.guest ? null : check.value.guestId, state: 'error', message: e instanceof Error && e.message ? e.message : 'No se pudo guardar.' });
        }
      }
      // The people just registered must be offered in the next rows.
      if (registered) await this.admin.loadGuests();
    } finally { this.busy.set(false); }
  }

  // ---- 2 and 3: existing bookings ----
  st(b: any): BookingRow {
    return this.states()[Number(b.id)] ?? this.defaultState(b);
  }

  private defaultState(b: any): BookingRow {
    const bookedDay = bookingDay(b.check_in) || this.day();
    const arrival = atHour(bookedDay, BACKFILL_DEFAULT_ARRIVAL_HOUR);
    // An open stay already has its real arrival; a missed reservation is suggested the usual one.
    const from = String(b.status ?? '').toLowerCase().trim() === 'checked_in' ? arrivalOf(b.check_in) || arrival : arrival;
    return {
      arrival,
      departure: defaultDeparture(from, this.day(), this.nowLocal),
      collect: true, method: DEFAULT_PAYMENT_METHOD, state: 'draft', message: ''
    };
  }

  patchBooking(b: any, patch: Partial<BookingRow>): void {
    this.states.update(m => ({ ...m, [Number(b.id)]: { ...this.st(b), ...patch, state: 'draft', message: '' } }));
  }

  private setBooking(b: any, patch: Partial<BookingRow>): void {
    this.states.update(m => ({ ...m, [Number(b.id)]: { ...this.st(b), ...patch } }));
  }

  roomOf(b: any) { return this.rooms().find(r => Number(r.id) === Number(b.room_id)); }
  roomNumber(b: any): string { return this.roomOf(b)?.room_number ?? String(b.room_id ?? '—'); }
  guestOf(b: any): string { const n = b?.hotel_guests_data?.full_name; return typeof n === 'string' && n.trim() ? n.trim() : '—'; }
  balance(b: any): number { return balanceOf(b); }
  paid(b: any): number { return collectedBefore(b); }
  canCloseNoShow(b: any): boolean { return noShowRefusal(b, this.today) === ''; }
  dayOf(v: unknown): string { return bookingDay(v) || '—'; }

  private departureError(b: any, st: BookingRow, arrivalMs: number): string {
    if (!st.departure) return 'Indique cuándo salió. Si sigue hospedado, no registre la salida todavía.';
    const departureMs = localToMs(st.departure);
    if (Number.isNaN(departureMs)) return 'La fecha y hora de salida no son válidas.';
    if (departureMs > localToMs(nowInMexico())) return 'La salida no puede estar en el futuro.';
    if (!Number.isNaN(arrivalMs) && departureMs <= arrivalMs) return 'La salida debe ser posterior a la llegada.';
    return '';
  }

  async closeStay(b: any): Promise<void> {
    const room = this.roomOf(b);
    const st = this.st(b);
    if (!room) { this.setBooking(b, { state: 'error', message: 'No se encontró la habitación de esta estancia.' }); return; }
    const err = this.departureError(b, st, Date.parse(String(b.check_in)));
    if (err) { this.setBooking(b, { state: 'error', message: err }); return; }
    this.setBooking(b, { state: 'saving', message: '' });
    try {
      const out = await this.booking.processCheckout(room, b.id, 'Captura atrasada', { tvRemote: true, acRemote: true, keys: true }, {
        collect: this.balance(b) > 0 && st.collect ? { method: st.method as CollectionMethod } : undefined,
        leaveWithDebt: this.balance(b) > 0 && !st.collect, allowDebt: this.allowed, checkOutAt: st.departure
      });
      this.setBooking(b, { state: 'saved', message: out.collected > 0 ? `Salida registrada y cobro de ${formatMoney(out.collected)} fechado ese día.` : 'Salida registrada.' });
      await this.admin.loadReservations();
    } catch (e) {
      this.setBooking(b, { state: 'error', message: (e instanceof Error && e.message) || 'No se pudo registrar la salida.' });
    }
  }

  async closeNoShow(b: any): Promise<void> {
    const money = this.paid(b) > 0 ? `\n\nEl hotel conserva ${formatMoney(this.paid(b))} como penalización y el saldo deja de cobrarse.` : '';
    if (!window.confirm(`¿Cerrar la reserva de ${this.guestOf(b)} (${this.dayOf(b.check_in)}) porque no llegó? No contará como estancia.${money}`)) return;
    await this.closeNoShows([b]);
  }

  async closeAllNoShows(): Promise<void> {
    const list = this.unpaid();
    if (!window.confirm(`¿Cerrar ${list.length} reservas porque sus huéspedes no llegaron? No contarán como estancias.\n\nSi alguno sí vino, cancela y regístralo primero.`)) return;
    await this.closeNoShows(list);
  }

  /** One after another; a reservation that fails stays in the list with its message and the rest continue. */
  private async closeNoShows(list: readonly any[]): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.noShowResult.set('');
    let closed = 0;
    try {
      for (const b of list) {
        this.setBooking(b, { state: 'saving', message: '' });
        try {
          await this.booking.closeNoShow(Number(b.id), this.paid(b));
          this.setBooking(b, { state: 'saved', message: 'Cerrada: no llegó.' });
          closed++;
        } catch (e) {
          this.setBooking(b, { state: 'error', message: (e instanceof Error && e.message) || 'No se pudo cerrar la reserva.' });
        }
      }
      const failed = list.length - closed;
      this.noShowResult.set(`Cerradas porque no llegaron: ${closed}.${failed ? ` No se pudieron cerrar: ${failed}; revisa el mensaje de cada una.` : ''}`);
      await this.admin.loadReservations();
    } finally { this.busy.set(false); }
  }

  async completeReservation(b: any): Promise<void> {
    const room = this.roomOf(b);
    const st = this.st(b);
    if (!room) { this.setBooking(b, { state: 'error', message: 'No se encontró la habitación de esta reserva.' }); return; }
    const arrivalMs = localToMs(st.arrival);
    if (Number.isNaN(arrivalMs)) { this.setBooking(b, { state: 'error', message: 'La fecha y hora de llegada no son válidas.' }); return; }
    const err = this.departureError(b, st, arrivalMs);
    if (err) { this.setBooking(b, { state: 'error', message: err }); return; }
    this.setBooking(b, { state: 'saving', message: '' });
    try {
      // Arrival first (room untouched), then departure with the balance dated on the departure day.
      await this.booking.processCheckin({
        total_amount: Number(b.total_amount) || 0, amount_paid: Number(b.amount_paid) || 0,
        payment_method: b.payment_method || null, arrival_at: toStoredTimestamp(st.arrival), backfill: true
      }, room, Number(b.id));
      const out = await this.booking.processCheckout(room, b.id, 'Captura atrasada', { tvRemote: true, acRemote: true, keys: true }, {
        collect: this.balance(b) > 0 && st.collect ? { method: st.method as CollectionMethod } : undefined,
        leaveWithDebt: this.balance(b) > 0 && !st.collect, allowDebt: this.allowed, checkOutAt: st.departure, backfill: true
      });
      this.setBooking(b, { state: 'saved', message: out.collected > 0 ? `Registrada, con cobro de ${formatMoney(out.collected)} fechado ese día.` : 'Llegada y salida registradas.' });
      await this.admin.loadReservations();
    } catch (e) {
      this.setBooking(b, { state: 'error', message: (e instanceof Error && e.message) || 'No se pudo registrar.' });
    }
  }
}
