import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { HIconComponent } from '../../shared/ui/h-icon/h-icon.component';
import { StatusChipComponent } from './status-chip.component';
import { CHIP_LABEL, formatDayMonth } from '../logic/es-mx';
import { toLocalDateString } from '../../shared/services/data-utils.service';
import { formatNextReservation } from '../logic/next-reservation';
import { formatMoney } from '../logic/balance-due';
import { RoomView, chipKind } from '../logic/room-view';
import { ROOM_ACTION_LABEL, RoomAction } from '../logic/room-actions';

@Component({
  selector: 'app-room-card-compact',
  standalone: true,
  imports: [HIconComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'h-room-host', '[class.h-room-host--list]': "layout() === 'list'" },
  template: `
    <button type="button" [class]="'h-room h-room--' + kind()" [attr.aria-label]="ariaLabel()" (click)="select.emit(room().id)">
      <span class="h-room__top">
        <span class="h-room__number">{{ room().room_number }}</span>
        <app-status-chip [kind]="kind()" />
      </span>
      @if (isUpcoming()) {
        <span class="h-room__who h-room__who--upcoming" [attr.title]="next()?.title ?? null">
          @if (next(); as n) {
            <app-h-icon name="calendar" [size]="12" />
            <span class="h-room__next-date">{{ n.date }}</span>
            @if (n.guest) { <span class="h-room__next-guest">· {{ n.guest }}</span> }
          }
        </span>
      } @else {
        <span class="h-room__who">{{ guestLine() }}</span>
      }
      @if (layout() === 'list' && room().description) { <span class="h-room__meta">{{ room().description }}</span> }
      @if (room().balanceDue) { <span class="h-room__meta">Debe {{ due() }}</span> }
      @if (showCleaning() || showArrival() || (room().hasPendingTicket === true && room().status !== 'maintenance')) {
        <span class="h-room__flags">
          @if (showCleaning()) { <app-status-chip kind="cleaning" /> }
          @if (showArrival()) { <app-status-chip kind="reserved" /> }
          @if (room().hasPendingTicket === true && room().status !== 'maintenance') { <app-status-chip kind="maintenance" label="Falla reportada" /> }
        </span>
      }
    </button>
    <span class="h-room__tools">
      @if (action(); as a) {
        <button type="button" class="h-room__act" [attr.aria-label]="actionLabel() + ', habitación ' + room().room_number" (click)="act.emit({ roomId: room().id, action: a })">{{ actionLabel() }}</button>
      }
      @if (room().status !== 'maintenance') {
        <button type="button" class="h-room__report" [attr.aria-label]="'Reportar daño en la habitación ' + room().room_number" (click)="report.emit(room().id)">
          <app-h-icon name="tool" [size]="18" />
        </button>
      }
    </span>`
})
export class RoomCardCompactComponent {
  readonly room = input.required<RoomView>();
  readonly select = output<number>();
  readonly report = output<number>();
  readonly act = output<{ roomId: number; action: RoomAction }>();
  readonly layout = input<'grid' | 'list'>('grid');
  /** Guest of the stay or of the next reservation, when known. */
  readonly guest = input<string>('');
  /** Direct action allowed for this room and role (see `quickAction`), or null. */
  readonly action = input<RoomAction | null>(null);
  /** Check-out time of an occupied room ("HH:mm"), or '' when unknown. */
  readonly departureTime = input<string>('');

  protected readonly due = computed(() => formatMoney(this.room().balanceDue ?? 0));
  protected readonly kind = computed(() => chipKind(this.room()));
  protected readonly showCleaning = computed(() => this.kind() !== 'cleaning' && this.room().cleaning_status === 'dirty');
  protected readonly showArrival = computed(() => this.kind() !== 'reserved' && this.room().hasIncomingToday && this.room().status === 'available');
  protected readonly dateLine = computed(() => {
    const r = this.room();
    if (!r.displayDate) return '';
    const day = formatDayMonth(r.displayDate);
    if (day === '—') return '';
    if (r.status !== 'occupied') return `Próxima reserva ${day}`;
    const t = this.departureTime();
    return (r.isCheckoutDate ? 'Sale hoy' : `Sale ${day}`) + (t ? ` ${t}` : '');
  });
  protected readonly actionLabel = computed(() => { const a = this.action(); return a ? ROOM_ACTION_LABEL[a] : ''; });
  /** One short line: guest first, then the date text; empty rooms show only the date text. */
  protected readonly guestLine = computed(() => [this.guest(), this.dateLine()].filter(p => p !== '').join(' · '));
  /** Next reservation of a room that is not occupied (compact "18 dic · Ana Pérez"), or null when there is none. */
  protected readonly next = computed(() => this.isUpcoming() ? formatNextReservation(this.room().displayDate, this.guest(), toLocalDateString()) : null);
  /** Not occupied: any name shown is that of the next reservation, never of someone staying in the room. */
  protected readonly isUpcoming = computed(() => this.room().status !== 'occupied');
  protected readonly ariaLabel = computed(() => `Habitación ${this.room().room_number}, ${CHIP_LABEL[this.kind()]}${this.isUpcoming() ? (this.next() ? ', ' + this.next()!.ariaLabel : '') : (this.guest() ? ', ' + this.guest() : '')}`);
}
