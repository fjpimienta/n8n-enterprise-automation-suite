import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TenantService } from 'core-auth';
import { BookingService } from '@features/booking/services/booking.service';
import { StayDraftService } from '@features/booking/services/stay-draft.service';
import { HotelService } from '@features/dashboard/services/hotel.service';
import { CHECKOUT_HINT } from '@features/booking/logic/reservation-rules';
import { onlyTenant } from '@features/booking/logic/tenant-rows';
import { addDays, todayInMexico } from '@features/finance/logic/cash-ledger';
import { availabilityByType, checkOutAfter, nightsOf, stayDatesError } from '../logic/availability';
import { formatMoney } from '../logic/balance-due';
import { PageRefresh, ShellStateService } from '../shell/shell-state.service';

interface SearchResult { start: string; end: string; freeIds: ReadonlySet<number>; at: Date }

/** "Disponibilidad": which rooms are free between two dates and what the stay costs. Read-only; "Reservar" opens the form. */
@Component({
  selector: 'app-availability-next',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './availability-next.component.html'
})
export class AvailabilityNextComponent {
  private readonly booking = inject(BookingService);
  private readonly hotel = inject(HotelService);
  private readonly draft = inject(StayDraftService);
  private readonly tenant = inject(TenantService);
  private readonly router = inject(Router);
  private readonly shell = inject(ShellStateService);

  readonly today = todayInMexico();
  readonly checkoutHint = CHECKOUT_HINT;
  readonly start = signal(this.today);
  readonly end = signal(addDays(this.today, 1));
  readonly nights = computed(() => nightsOf(this.start(), this.end()));
  readonly dateError = computed(() => stayDatesError(this.start(), this.end(), this.today));

  /** Fail-closed: rooms of another company are never offered. */
  private readonly rooms = computed(() => onlyTenant(this.booking.rooms(), this.tenant.activeTenantId()));
  readonly noRooms = computed(() => !this.booking.loadingRooms() && this.rooms().length === 0);
  readonly searching = signal(false);
  readonly failed = signal(false);
  private readonly found = signal<SearchResult | null>(null);
  private searchId = 0;

  /** `null` until there is an answer for the dates on screen: figures of other dates are never shown. */
  readonly result = computed(() => {
    const f = this.found();
    if (!f || this.dateError() || f.start !== this.start() || f.end !== this.end()) return null;
    return availabilityByType(this.rooms(), f.freeIds, f, this.today);
  });

  constructor() {
    this.booking.loadRooms();
    effect(() => {
      const ready = this.rooms().length > 0 && !this.dateError();
      this.start(); this.end();
      untracked(() => { if (ready) void this.search(); });
    });
    const refresh: PageRefresh = {
      run: () => this.booking.loadRooms(),
      busy: computed(() => this.booking.loadingRooms() || this.searching()),
      updatedAt: computed(() => this.found()?.at ?? null)
    };
    this.shell.offerRefresh(refresh);
    inject(DestroyRef).onDestroy(() => this.shell.withdrawRefresh(refresh));
  }

  setStart(day: string): void {
    this.end.set(checkOutAfter(day, this.end()));
    this.start.set(day);
  }

  async search(): Promise<void> {
    const id = ++this.searchId;
    const start = this.start(), end = this.end();
    this.searching.set(true);
    this.failed.set(false);
    try {
      const free = await this.booking.checkAvailability(start, end, this.rooms());
      if (id !== this.searchId) return; // other dates were chosen meanwhile
      this.found.set({ start, end, freeIds: new Set(free.map(r => Number(r.id))), at: new Date() });
    } catch (e) {
      if (id !== this.searchId) return;
      console.error(e);
      this.found.set(null);
      this.failed.set(true);
    } finally {
      if (id === this.searchId) this.searching.set(false);
    }
  }

  reloadRooms(): void { this.booking.loadRooms(); }

  /** Opens the reservation form with these dates and this room; the form checks the room again before saving. */
  async reserve(roomId: number): Promise<void> {
    const room = this.rooms().find(r => Number(r.id) === roomId);
    if (!room) return;
    this.hotel.selectRoom(room);
    this.draft.dates.set({ start: this.start(), end: this.end() });
    await this.router.navigate(['/dashboard/reservas']);
  }

  money(n: number): string { return formatMoney(n); }
  count(free: number, total: number): string { return `${free} ${free === 1 ? 'libre' : 'libres'} de ${total}`; }
}
