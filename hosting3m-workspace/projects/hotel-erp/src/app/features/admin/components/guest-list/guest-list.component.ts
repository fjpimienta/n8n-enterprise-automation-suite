import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from 'core-auth';
import { Guest } from '@core/models/hotel.types';
import { AdminService } from '@features/admin/services/admin.service';
import { BookingService } from '@features/booking/services/booking.service';
import { statusLabel } from '@features/booking/logic/reservation-list';
import { bookingDay } from '@features/finance/logic/cash-ledger';
import { formatDay } from '@features/finance/logic/gateway-error';
import { balanceOf, formatMoney } from '../../../../next/logic/balance-due';
import { can } from '../../../../next/logic/permissions';
import {
  DuplicateGroup, GUEST_GROUPINGS, GUEST_SORTS, GUEST_VIEWS, GuestCard, GuestGrouping, GuestSort, GuestView, buildDirectory,
  findDuplicates, groupGuests, inView, matchesGuest, safeToMerge, sortGuests, suggestGuests
} from '../../logic/guest-directory';
import { GuestFormModalComponent } from '../guest-form-modal/guest-form-modal.component';

export const GUESTS_PER_PAGE = 30;
/** A group under review, with the record to keep and the ones marked to be merged into it. */
export interface ReviewGroup extends DuplicateGroup { keep: GuestCard; marked: GuestCard[] }
const EMPTY_GUEST = {
  full_name: '', doc_id: '', email: '', phone: '', country: 'México', city: '', state: '', notes: '', vip_status: false, requires_invoice: false
};

/** Guest directory: search, views, groups, stay history and (ADMIN) merging of repeated records. */
@Component({
  selector: 'app-guest-list',
  standalone: true,
  imports: [GuestFormModalComponent],
  templateUrl: './guest-list.component.html',
  styleUrl: './guest-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class GuestListComponent implements OnInit {
  readonly adminService = inject(AdminService);
  private readonly booking = inject(BookingService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService, { optional: true });

  readonly sorts = GUEST_SORTS;
  readonly groupings = GUEST_GROUPINGS;
  readonly money = formatMoney;
  readonly balance = balanceOf;

  readonly text = signal('');
  readonly view = signal<GuestView>('all');
  readonly sort = signal<GuestSort>('recent');
  readonly grouping = signal<GuestGrouping>('none');
  readonly limit = signal(GUESTS_PER_PAGE);

  readonly notice = signal('');
  /** Stay figures (visits, balance, duplicates) are only trusted once every reservation was read. */
  readonly historyReady = signal(false);
  readonly directory = computed(() => buildDirectory(this.adminService.guests(), this.adminService.reservations()));
  readonly searched = computed(() => this.directory().filter(c => matchesGuest(c, this.text())));
  readonly views = computed(() => GUEST_VIEWS
    .map(v => ({ ...v, count: this.searched().filter(c => inView(c, v.value)).length }))
    .filter(v => v.count > 0 || v.value === 'all' || v.value === this.view()));
  readonly visible = computed(() => sortGuests(this.searched().filter(c => inView(c, this.view())), this.sort()));
  /** Groups are ordered over the whole result and then cut, so "Mostrar más" only adds cards at the end. */
  readonly groups = computed(() => {
    let left = this.limit();
    return groupGuests(this.visible(), this.grouping())
      .map(g => { const cards = g.cards.slice(0, left); left -= cards.length; return { ...g, total: g.cards.length, cards }; })
      .filter(g => g.cards.length);
  });
  readonly filtering = computed(() => !!this.text().trim() || this.view() !== 'all');

  readonly canMerge = computed(() => can(this.auth?.currentUser()?.role, 'mergeGuests'));
  readonly duplicates = computed(() => (this.canMerge() && this.historyReady() ? findDuplicates(this.directory()) : []));

  /** Open panels. The detail follows the directory, so it shows fresh data after saving. */
  readonly detailId = signal<number | null>(null);
  readonly detail = computed(() => this.directory().find(c => c.id === this.detailId()) ?? null);
  readonly reviewing = signal(false);
  private readonly keepIds = signal<ReadonlySet<number>>(new Set());
  /** Marks changed by the person; the rest follow `safeToMerge`. */
  private readonly marks = signal<Record<number, boolean>>({});
  readonly review = computed<ReviewGroup[]>(() => this.duplicates().map(g => {
    const keep = g.cards.find(c => this.keepIds().has(c.id)) ?? g.cards[0];
    const safe = safeToMerge(g.cards, keep.id);
    return { ...g, keep, marked: g.cards.filter(c => c.id !== keep.id && (this.marks()[c.id] ?? safe.has(c.id))) };
  }));
  readonly markedTotal = computed(() => this.review().reduce((n, g) => n + g.marked.length, 0));
  readonly progress = signal<{ done: number; total: number } | null>(null);
  readonly stopping = signal(false);
  private destroyed = false;
  readonly mergeError = signal('');

  readonly formOpen = signal(false);
  readonly formGuest = signal<Guest | null>(null);
  readonly formData = signal<any>({});
  readonly saving = signal(false);
  readonly saveError = signal('');
  readonly similar = computed(() => (this.formOpen() && !this.formGuest()
    ? suggestGuests(this.directory(), this.formData().full_name, this.formData().phone, 3) : []));

  constructor() {
    // Leaving the screen stops the batch after the record in progress.
    inject(DestroyRef).onDestroy(() => { this.destroyed = true; this.stopping.set(true); });
  }

  ngOnInit(): void {
    void this.reload();
  }

  async reload(): Promise<void> {
    if (!this.booking.rooms().length) this.booking.loadRooms();
    await Promise.all([this.adminService.loadGuests(), this.adminService.loadReservations()]);
    this.historyReady.set(!this.adminService.guestsError() && !this.adminService.reservationsError());
  }

  show(change: { text?: string; view?: GuestView; sort?: string; grouping?: string }): void {
    if (change.text !== undefined) this.text.set(change.text);
    if (change.view) this.view.set(change.view);
    if (change.sort) this.sort.set(change.sort as GuestSort);
    if (change.grouping) this.grouping.set(change.grouping as GuestGrouping);
    this.limit.set(GUESTS_PER_PAGE);
  }

  clear(): void { this.show({ text: '', view: 'all' }); }
  more(): void { this.limit.update(n => n + GUESTS_PER_PAGE); }

  statusOf(b: any): string {
    return ({ cancelled: 'Cancelada', checked_out: 'Finalizada' } as Record<string, string>)[String(b?.status ?? '')] ?? statusLabel(b);
  }
  initial(c: GuestCard): string { return c.name.charAt(0).toUpperCase(); }
  day(value: unknown): string { const d = bookingDay(value); return d ? formatDay(d) : '—'; }
  room(b: any): string {
    return this.booking.rooms().find(r => Number(r.id) === Number(b?.room_id))?.room_number ?? '—';
  }
  /** Mexican numbers of 10 digits open WhatsApp; anything else only offers the call. */
  whatsapp(c: GuestCard): string {
    const d = c.phone.replace(/\D/g, '').replace(/^52(?=\d{10}$)/, '');
    return d.length === 10 ? `https://wa.me/52${d}` : '';
  }
  tel(c: GuestCard): string { return `tel:${c.phone.replace(/[^\d+]/g, '')}`; }

  openForm(guest: Guest | null = null): void {
    this.formGuest.set(guest);
    this.formData.set(guest ? { ...guest } : { ...EMPTY_GUEST });
    this.saveError.set('');
    this.notice.set('');
    this.formOpen.set(true);
  }

  openExisting(card: GuestCard): void {
    this.formOpen.set(false);
    this.detailId.set(card.id);
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.saveError.set('');
    const stored = this.formGuest();
    try {
      if (stored) await this.adminService.updateGuest({ ...this.formData(), id: stored.id }, stored);
      else await this.adminService.createGuest(this.formData());
      this.formOpen.set(false);
      this.notice.set(stored ? 'Cambios guardados.' : 'Huésped registrado.');
      await this.adminService.loadGuests();
    } catch (e) {
      console.error(e);
      this.saveError.set(e instanceof Error && e.message ? e.message : 'No se pudo guardar el huésped.');
    } finally {
      this.saving.set(false);
    }
  }

  /** Opens the reservation form with this guest already chosen. */
  book(card: GuestCard): void {
    this.adminService.guestToBook.set(card.guest);
    void this.router.navigateByUrl('/dashboard/reservas');
  }

  /** The person marks another record as the one to keep; the choice is by record, so it survives a reload of the groups. */
  setKeep(g: DuplicateGroup, id: number): void {
    this.keepIds.update(ids => new Set([...ids].filter(x => !g.cards.some(c => c.id === x)).concat(id)));
  }
  mark(ids: readonly number[], on: boolean): void {
    this.marks.update(m => ({ ...m, ...Object.fromEntries(ids.map(id => [id, on])) }));
  }
  markAll(g: ReviewGroup): void { this.mark(g.cards.filter(c => c.id !== g.keep.id).map(c => c.id), g.marked.length < g.cards.length - 1); }

  /** Merges every marked record of the given groups, one after another. Stops at the first failure; what was done stays done. */
  async mergeMarked(groups: readonly ReviewGroup[]): Promise<void> {
    if (this.progress()) return;
    const tasks = groups.flatMap(g => g.marked.map(duplicate => ({ keep: g.keep, duplicate })));
    if (!tasks.length) return;
    const people = new Set(tasks.map(t => t.keep.id)).size;
    const moving = tasks.reduce((n, t) => n + t.duplicate.bookings.length, 0);
    const what = people === 1
      ? `¿Unir ${tasks.length === 1 ? `«${tasks[0].duplicate.name}» (#${tasks[0].duplicate.id})` : `${tasks.length} registros`} con «${tasks[0].keep.name}» (#${tasks[0].keep.id})?`
      : `¿Unir ${tasks.length} registros en ${people} huéspedes?`;
    if (!window.confirm(
      `${what}\n\nHazlo solo si en cada grupo son la misma persona. Reservas que se mueven: ${moving}. ` +
      `Los registros unidos dejan de verse en la lista. No cambian fechas ni pagos. No hay botón para deshacerlo.`
    )) return;
    this.stopping.set(false);
    this.mergeError.set('');
    let done = 0, moved = 0;
    this.progress.set({ done, total: tasks.length });
    try {
      for (const { keep, duplicate } of tasks) {
        if (this.stopping()) break;
        try {
          moved += await this.booking.mergeGuests(keep.id, duplicate.id);
        } catch (e) {
          console.error(e);
          this.mergeError.set(`Se detuvo en ${duplicate.name} (#${duplicate.id}): ${e instanceof Error && e.message ? e.message : 'no se pudo unificar.'}`);
          break;
        }
        this.progress.set({ done: ++done, total: tasks.length });
      }
      if (done) this.notice.set(`${done} de ${tasks.length} ${tasks.length === 1 ? 'registro unido' : 'registros unidos'}; reservas movidas: ${moved}.`);
    } finally {
      if (!this.destroyed) await this.reload();
      this.progress.set(null);
      if (!this.duplicates().length && !this.mergeError()) this.reviewing.set(false);
    }
  }
}
