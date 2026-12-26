import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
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
  findDuplicates, groupGuests, inView, matchesGuest, sortGuests, suggestGuests
} from '../../logic/guest-directory';
import { GuestFormModalComponent } from '../guest-form-modal/guest-form-modal.component';

export const GUESTS_PER_PAGE = 30;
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
  readonly keepByGroup = signal<Record<string, number>>({});
  readonly merging = signal(false);
  readonly mergeError = signal('');

  readonly formOpen = signal(false);
  readonly formGuest = signal<Guest | null>(null);
  readonly formData = signal<any>({});
  readonly saving = signal(false);
  readonly saveError = signal('');
  readonly similar = computed(() => (this.formOpen() && !this.formGuest()
    ? suggestGuests(this.directory(), this.formData().full_name, this.formData().phone, 3) : []));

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

  keepId(g: DuplicateGroup): number { return this.keepByGroup()[g.key] ?? g.cards[0].id; }
  setKeep(g: DuplicateGroup, id: number): void { this.keepByGroup.update(m => ({ ...m, [g.key]: id })); }

  async merge(g: DuplicateGroup, duplicate: GuestCard): Promise<void> {
    if (this.merging()) return;
    const keep = g.cards.find(c => c.id === this.keepId(g));
    if (!keep || keep.id === duplicate.id) return;
    const n = duplicate.bookings.length;
    if (!window.confirm(
      `¿«${duplicate.name}» (#${duplicate.id}) y «${keep.name}» (#${keep.id}) son la misma persona?\n\n` +
      `${n ? `${n === 1 ? 'Su reserva pasará' : `Sus ${n} reservas pasarán`} a #${keep.id} y ` : ''}#${duplicate.id} dejará de verse en la lista. ` +
      `No cambian fechas ni pagos.`
    )) return;
    this.merging.set(true);
    this.mergeError.set('');
    try {
      const moved = await this.booking.mergeGuests(keep.id, duplicate.id);
      this.notice.set(`Se unificó a ${keep.name}: ${moved} ${moved === 1 ? 'reserva movida' : 'reservas movidas'}.`);
    } catch (e) {
      console.error(e);
      this.mergeError.set(e instanceof Error && e.message ? e.message : 'No se pudo unificar.');
    } finally {
      await this.reload();
      this.merging.set(false);
      if (!this.duplicates().length && !this.mergeError()) this.reviewing.set(false);
    }
  }
}
