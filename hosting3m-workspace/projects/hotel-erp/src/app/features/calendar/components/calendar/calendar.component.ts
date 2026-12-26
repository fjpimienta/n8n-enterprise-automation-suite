import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService, TenantService } from 'core-auth';
import { BookingService } from '@features/booking/services/booking.service';
import { planMove } from '@features/booking/logic/move-rules';
import { MONTHS_ES, currentClosedThrough } from '@features/period-close/logic/period-close';
import { PeriodCloseService } from '@features/period-close/services/period-close.service';
import { formatDay } from '@features/finance/logic/gateway-error';
import { todayInMexico } from '@features/finance/logic/cash-ledger';
import { can } from '../../../../next/logic/permissions';
import { CalendarService } from '../../services/calendar.service';
import { Bar, DEFAULT_DAYS, STAGE_TEXT, buildRows, startOfView, windowDays } from '../../logic/timeline';
import { addDaysTo } from '@features/booking/logic/move-rules';

interface MoveDraft { bar: Bar; roomId: number; day: string }

/**
 * "Calendario": rooms as rows, days as columns, one bar per reservation. Reads only the visible window.
 * A move (drag on desktop, "Mover" dialog everywhere) always goes through the confirmation dialog, the shared
 * overlap rule and BookingService.moveReservation, which re-checks everything on a fresh read before writing.
 */
@Component({
  selector: 'app-calendar',
  standalone: true,
  imports: [CommonModule, FormsModule],
  styleUrls: ['./calendar.component.scss', './calendar-grid.scss', './calendar-dialog.scss'],
  template: `
<div class="cal-page container-fluid p-2 p-md-4">
  <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
    <h2 class="page-title mb-0 me-auto">Calendario</h2>
    <div class="btn-group" role="group" aria-label="Navegación del calendario">
      <button type="button" class="btn btn-outline-secondary btn-sm" (click)="shift(-step())" aria-label="Periodo anterior">‹</button>
      <button type="button" class="btn btn-outline-secondary btn-sm" (click)="goToday()">Hoy</button>
      <button type="button" class="btn btn-outline-secondary btn-sm" (click)="shift(step())" aria-label="Periodo siguiente">›</button>
    </div>
    <label class="visually-hidden" for="cal-from">Desde</label>
    <input id="cal-from" type="date" class="form-control form-control-sm cal-from" [ngModel]="start()" (ngModelChange)="jump($event)">
    <label class="visually-hidden" for="cal-days">Días</label>
    <select id="cal-days" class="form-select form-select-sm cal-days-select" [ngModel]="days()" (ngModelChange)="setDays($event)">
      <option [ngValue]="7">7 días</option><option [ngValue]="14">14 días</option><option [ngValue]="21">21 días</option><option [ngValue]="31">31 días</option>
    </select>
  </div>

  <div class="cal-legend small mb-2" aria-label="Leyenda">
    <span><i class="cal-dot st-pending"></i>Pendiente</span>
    <span><i class="cal-dot st-prereservation"></i>Prerreserva</span>
    <span><i class="cal-dot st-confirmed"></i>Confirmada</span>
    <span><i class="cal-dot st-checked_in"></i>En casa</span>
    <span><b class="cal-balance">$</b> Saldo por cobrar</span>
  </div>

  @if (success()) { <div class="alert alert-success py-2" role="status" data-test="success">{{ success() }}</div> }
  @if (svc.state() === 'no_tenant') { <div class="alert alert-danger" data-test="no-tenant">No hay una empresa activa verificada. Vuelve a iniciar sesión.</div> }
  @if (svc.state() === 'error') {
    <div class="alert alert-danger d-flex align-items-center gap-2" data-test="error">
      <span class="me-auto">No se pudo leer el calendario. {{ svc.errorMessage() }}</span>
      <button class="btn btn-sm btn-outline-danger" (click)="reload()">Reintentar</button>
    </div>
  }
  @if (svc.truncated()) { <div class="alert alert-warning py-2" data-test="truncated">Se alcanzó el tope de lectura: puede haber reservas sin mostrar. Reduzca los días.</div> }

  @if (svc.state() === 'loading') { <div class="text-muted small mb-2" role="status">Cargando reservas…</div> }

  @if (svc.state() === 'ok' || svc.state() === 'loading') {
    <div class="cal-scroll" tabindex="0" aria-label="Calendario de habitaciones">
      <div class="cal-grid" [style.--days]="dayList().length">
        <div class="cal-row cal-head">
          <div class="cal-room cal-room-head">Habitación</div>
          <div class="cal-days">
            @for (d of dayList(); track d) {
              <div class="cal-day-head" [class.is-today]="d === today" [class.is-weekend]="isWeekend(d)">
                <small>{{ dow(d) }}</small><b>{{ dayNum(d) }}</b>
                @if (dayNum(d) === 1 || $first) { <small class="cal-month">{{ month(d) }}</small> }
              </div>
            }
          </div>
        </div>

        @for (row of rows(); track row.room.id) {
          <div class="cal-row">
            <div class="cal-room" [title]="row.room.type || ''"><b>{{ row.room.room_number || row.room.id }}</b><small class="text-muted">{{ row.room.type }}</small></div>
            <div class="cal-days" [style.--lanes]="row.lanes">
              <div class="cal-cells">
                @for (d of dayList(); track d) {
                  <div class="cal-cell" [class.is-today]="d === today" [class.is-weekend]="isWeekend(d)"
                       [class.drop-ok]="hover()?.room === row.room.id && hover()?.day === d && hoverOk()"
                       [class.drop-bad]="hover()?.room === row.room.id && hover()?.day === d && !hoverOk()"
                       (dragover)="onDragOver($event, row.room.id, d)" (drop)="onDrop($event, row.room.id, d)"></div>
                }
              </div>
              <div class="cal-bars">
                @for (bar of row.bars; track bar.id) {
                  <button type="button" class="cal-bar" [ngClass]="'st-' + bar.stage"
                    [class.clip-start]="bar.clippedStart" [class.clip-end]="bar.clippedEnd" [class.is-dragging]="dragging()?.id === bar.id"
                    [style.grid-column]="bar.col + ' / span ' + bar.span" [style.grid-row]="bar.lane + 1"
                    [attr.draggable]="canDrag(bar) ? 'true' : null"
                    [title]="barTitle(bar)" [attr.aria-label]="barTitle(bar)"
                    (click)="openBar(bar)" (dragstart)="onDragStart($event, bar)" (dragend)="onDragEnd()">
                    @if (bar.hasBalance) { <b class="cal-balance" aria-hidden="true">$</b> }
                    <span class="cal-bar-text">{{ bar.guest }}</span>
                  </button>
                }
              </div>
            </div>
          </div>
        }
        @if (rows().length === 0 && svc.state() === 'ok') { <div class="p-3 text-muted">No hay habitaciones para mostrar.</div> }
      </div>
    </div>
  }

  @if (selected(); as bar) {
    <div class="cal-backdrop" (click)="selected.set(null)"></div>
    <div class="cal-dialog" role="dialog" aria-modal="true" aria-labelledby="cal-sel-title" data-test="bar-dialog">
      <h3 id="cal-sel-title" class="h4 mb-1">{{ bar.guest }}</h3>
      <div class="text-muted small mb-2">Reserva #{{ bar.id }} · {{ statusLabel(bar.stage) }}</div>
      <div class="mb-1">Entrada <b>{{ fmt(bar.inDay) }}</b> · Salida <b>{{ fmt(bar.outDay) }}</b></div>
      @if (bar.hasBalance) { <div class="text-danger mb-1">Saldo por cobrar: {{ bar.balance | currency }}</div> }
      <div class="d-flex flex-wrap gap-2 mt-3">
        <button class="btn btn-primary" (click)="view(bar)">Ver reserva</button>
        @if (bar.movable && canMoveRole()) { <button class="btn btn-outline-primary" (click)="startMove(bar)" data-test="move-btn">Mover…</button> }
        <button class="btn btn-link ms-auto" (click)="selected.set(null)">Cerrar</button>
      </div>
      @if (!bar.movable) { <div class="small text-muted mt-2">Solo se pueden mover reservas pendientes o confirmadas.</div> }
    </div>
  }

  @if (move(); as m) {
    <div class="cal-backdrop" (click)="cancelMove()"></div>
    <div class="cal-dialog" role="dialog" aria-modal="true" aria-labelledby="cal-move-title" data-test="move-dialog">
      <h3 id="cal-move-title" class="h4 mb-1">Mover reserva #{{ m.bar.id }}</h3>
      <div class="text-muted small mb-3">{{ m.bar.guest }} · {{ nights(m.bar) }} {{ nights(m.bar) === 1 ? 'noche' : 'noches' }}. Solo cambian la habitación y las fechas; el total y los pagos no se tocan.</div>
      <div class="row g-2">
        <div class="col-12 col-sm-6">
          <label class="form-label small mb-1" for="mv-room">Habitación</label>
          <select id="mv-room" class="form-select" [ngModel]="m.roomId" (ngModelChange)="setMoveRoom($event)" [disabled]="isSubmitting()">
            @for (r of rooms(); track r.id) { <option [ngValue]="r.id">{{ r.room_number || r.id }} · {{ r.type }}</option> }
          </select>
        </div>
        <div class="col-12 col-sm-6">
          <label class="form-label small mb-1" for="mv-day">Nueva entrada</label>
          <input id="mv-day" type="date" class="form-control" [ngModel]="m.day" (ngModelChange)="setMoveDay($event)" [disabled]="isSubmitting()">
        </div>
      </div>
      @if (plan(); as p) {
        @if (p.ok) {
          <div class="mt-3" data-test="plan">Nueva estancia: <b>{{ fmt(dayOf(p.patch.check_in)) }}</b> → <b>{{ fmt(p.newOutDay) }}</b></div>
          @for (w of p.warnings; track w) { <div class="alert alert-warning py-2 mt-2 mb-0" data-test="warning">{{ w }}</div> }
        } @else {
          <div class="alert alert-danger py-2 mt-3 mb-0" role="alert" data-test="plan-error">{{ p.error }}</div>
        }
      }
      @if (closedChecking()) { <div class="small text-muted mt-2">Verificando cierres de periodo…</div> }
      @if (moveError()) { <div class="alert alert-danger py-2 mt-2 mb-0" role="alert" data-test="move-error">{{ moveError() }}</div> }
      <div class="d-flex gap-2 mt-3">
        <button class="btn btn-primary" [disabled]="!canConfirm()" (click)="confirmMove()" data-test="confirm-move">
          {{ isSubmitting() ? 'Moviendo…' : 'Mover reserva' }}
        </button>
        <button class="btn btn-link" [disabled]="isSubmitting()" (click)="cancelMove()">Cancelar</button>
      </div>
    </div>
  }
</div>`
})
export class CalendarComponent implements OnInit {
  readonly svc = inject(CalendarService);
  private booking = inject(BookingService);
  private tenant = inject(TenantService);
  private auth = inject(AuthService, { optional: true });
  private router = inject(Router);
  private periodClose = inject(PeriodCloseService);

  readonly today = todayInMexico();
  readonly start = signal(startOfView(this.today));
  readonly days = signal(DEFAULT_DAYS);
  readonly dayList = computed(() => windowDays(this.start(), this.days()));
  readonly rooms = computed(() => this.rows().map(r => r.room));
  readonly rows = computed(() => buildRows(this.booking.rooms() as any, this.svc.bookings(), this.tenant.activeTenantId(), this.start(), this.days()));

  readonly selected = signal<Bar | null>(null);
  readonly move = signal<MoveDraft | null>(null);
  readonly isSubmitting = signal(false);
  readonly moveError = signal('');
  readonly success = signal('');
  readonly dragging = signal<Bar | null>(null);
  readonly hover = signal<{ room: number; day: string } | null>(null);
  /** Last closed day (ADMIN): `undefined` until it is read, and again if it could not be read (the move is refused). */
  readonly closed = signal<string | null | undefined>(undefined);
  readonly closedChecking = signal(false);

  constructor() {
    effect(() => {
      const s = this.start(); const d = this.days();
      untracked(() => { void this.svc.load(s, d); });
    });
  }

  ngOnInit() {
    if (this.booking.rooms().length === 0) this.booking.loadRooms();
  }

  private role() { return this.auth?.currentUser()?.role; }
  canMoveRole(): boolean { return can(this.role(), 'editReservation'); }
  private isAdmin(): boolean { return can(this.role(), 'editPastReservation'); }
  step(): number { return this.days() >= 14 ? 7 : this.days(); }

  shift(delta: number) { this.start.set(addDaysTo(this.start(), delta)); }
  goToday() { this.start.set(startOfView(this.today)); }
  jump(day: string) { if (/^\d{4}-\d{2}-\d{2}$/.test(day ?? '')) this.start.set(day); }
  setDays(n: number) { this.days.set(Number(n)); }
  reload() { void this.svc.load(this.start(), this.days()); }

  dow(d: string) { return 'DLMMJVS'[new Date(`${d}T12:00:00Z`).getUTCDay()]; }
  isWeekend(d: string) { const w = new Date(`${d}T12:00:00Z`).getUTCDay(); return w === 0 || w === 6; }
  dayNum(d: string) { return Number(d.slice(8, 10)); }
  month(d: string) { return MONTHS_ES[Number(d.slice(5, 7)) - 1].slice(0, 3); }
  fmt(d: string) { return formatDay(d); }
  dayOf(v: string) { return String(v).slice(0, 10); }
  statusLabel(s: string) { return STAGE_TEXT[s] ?? s; }
  nights(bar: Bar) { return Math.max(1, Math.round((Date.parse(bar.outDay) - Date.parse(bar.inDay)) / 86_400_000)); }
  barTitle(bar: Bar) {
    return `${bar.guest} · ${this.statusLabel(bar.stage)} · ${this.fmt(bar.inDay)} → ${this.fmt(bar.outDay)}${bar.hasBalance ? ` · Saldo $${bar.balance.toFixed(2)}` : ''}`;
  }

  // ---- bar actions ----
  openBar(bar: Bar) { this.success.set(''); this.selected.set(bar); }
  view(bar: Bar) { this.selected.set(null); void this.router.navigate(['/dashboard/reservas'], { queryParams: { res: bar.id } }); }

  // ---- move: shared by drag (desktop) and the dialog (mobile) ----
  private raw(id: number) { return this.svc.bookings().find(b => Number(b.id) === id); }

  private planFor(bar: Bar, roomId: number, day: string, previewOnly: boolean) {
    const booking = this.raw(bar.id);
    if (!booking) return { ok: false as const, error: 'La reserva ya no está en el calendario. Recargue.' };
    return planMove({
      booking, target: { roomId, checkInDay: day }, role: this.role(), today: this.today, rooms: this.rooms() as any,
      bookings: this.svc.bookings(), closedThrough: this.closed(), previewOnly
    });
  }

  readonly plan = computed(() => { const m = this.move(); return m ? this.planFor(m.bar, m.roomId, m.day, false) : null; });
  readonly hoverOk = computed(() => {
    const h = this.hover(); const d = this.dragging();
    return !!h && !!d && this.planFor(d, h.room, h.day, true).ok;
  });
  canConfirm(): boolean {
    const p = this.plan();
    return !!p && p.ok && !this.isSubmitting() && !this.closedChecking() && (!this.isAdmin() || this.closed() !== undefined);
  }

  startMove(bar: Bar) {
    this.selected.set(null);
    this.openMove({ bar, roomId: bar.roomId, day: bar.inDay });
  }

  private openMove(draft: MoveDraft) {
    this.moveError.set(''); this.success.set('');
    this.closed.set(undefined);
    this.move.set(draft);
    if (this.isAdmin()) void this.readClosed();
  }

  private async readClosed() {
    this.closedChecking.set(true);
    try {
      const r = await this.periodClose.load();
      this.closed.set(r.status === 'ok' ? currentClosedThrough(r.entries) : undefined);
    } catch { this.closed.set(undefined); }
    finally { this.closedChecking.set(false); }
  }

  setMoveRoom(roomId: number) { const m = this.move(); if (m) this.move.set({ ...m, roomId: Number(roomId) }); this.moveError.set(''); }
  setMoveDay(day: string) { const m = this.move(); if (m) this.move.set({ ...m, day }); this.moveError.set(''); }
  cancelMove() { if (this.isSubmitting()) return; this.move.set(null); this.moveError.set(''); }

  async confirmMove() {
    const m = this.move(); const p = this.plan();
    if (!m || !p || !p.ok || !this.canConfirm()) return;
    this.isSubmitting.set(true); this.moveError.set('');
    try {
      await this.booking.moveReservation(m.bar.id, p.patch);
      this.move.set(null);
      this.success.set(`Reserva #${m.bar.id} movida a la habitación ${this.rooms().find(r => r.id === p.patch.room_id)?.room_number ?? p.patch.room_id}, ${this.fmt(this.dayOf(p.patch.check_in))} → ${this.fmt(p.newOutDay)}.`);
      void this.svc.load(this.start(), this.days());
    } catch (e) {
      this.moveError.set(e instanceof Error && e.message ? e.message : 'No se pudo mover la reserva.');
    } finally {
      this.isSubmitting.set(false);
    }
  }

  // ---- drag & drop (desktop). Dropping opens the confirmation dialog; nothing is written on drop. ----
  canDrag(bar: Bar): boolean { return bar.movable && this.canMoveRole() && !this.isSubmitting(); }
  onDragStart(e: DragEvent, bar: Bar) {
    if (!this.canDrag(bar)) { e.preventDefault(); return; }
    this.dragging.set(bar);
    e.dataTransfer?.setData('text/plain', String(bar.id));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }
  onDragEnd() { this.dragging.set(null); this.hover.set(null); }
  onDragOver(e: DragEvent, room: number, day: string) {
    if (!this.dragging()) return;
    e.preventDefault();
    const h = this.hover();
    if (!h || h.room !== room || h.day !== day) this.hover.set({ room, day });
    if (e.dataTransfer) e.dataTransfer.dropEffect = this.hoverOk() ? 'move' : 'none';
  }
  onDrop(e: DragEvent, room: number, day: string) {
    e.preventDefault();
    const bar = this.dragging();
    this.onDragEnd();
    if (bar) this.openMove({ bar, roomId: room, day });
  }
}
