import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { TenantService } from 'core-auth';
import { BookingService } from '@features/booking/services/booking.service';
import { inTenant, onlyTenant } from '@features/booking/logic/tenant-rows';
import { ReportService } from '@features/finance/services/report.service';
import { LedgerSource, addDays, todayInMexico } from '@features/finance/logic/cash-ledger';
import { BRAND } from '../../brand/brand';
import { buildDailySummary, summaryLines, summaryMessage } from '../logic/daily-summary';
import { formatLongDate, formatUpdatedAt, oldestRead } from '../logic/es-mx';
import { toRoomViews } from '../logic/room-view';
import { PageRefresh, ShellStateService } from '../shell/shell-state.service';

/** "Resumen del día" (ADMIN): the day's figures and a button that opens WhatsApp with them written. It sends nothing. */
@Component({
  selector: 'app-daily-summary-next',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './daily-summary-next.component.html'
})
export class DailySummaryNextComponent {
  private readonly reports = inject(ReportService);
  private readonly booking = inject(BookingService);
  private readonly tenant = inject(TenantService);
  private readonly shell = inject(ShellStateService);

  private readonly today = signal(todayInMexico());
  readonly which = signal<'today' | 'yesterday'>('today');
  private readonly day = computed(() => (this.which() === 'today' ? this.today() : addDays(this.today(), -1)));

  private readonly reading = signal(true);
  readonly failed = signal(false);
  private readonly source = signal<LedgerSource | null>(null);
  private readonly readAt = signal<Date | null>(null);
  private readonly rooms = computed(() => toRoomViews(onlyTenant(this.booking.rooms(), this.tenant.activeTenantId())));
  readonly loading = computed(() => this.reading() || this.booking.loadingRooms());
  private readonly updatedAt = computed(() => oldestRead(this.readAt(), this.booking.roomsLoadedAt()));
  private loadId = 0;

  /** `null` while anything is missing: a partial summary would look like a quiet day. */
  private readonly summary = computed(() => {
    const src = this.source();
    if (this.loading() || this.failed() || !src || this.rooms().length === 0) return null;
    return buildDailySummary(src, this.rooms(), this.day(), this.today());
  });
  readonly lines = computed(() => { const s = this.summary(); return s ? summaryLines(s) : null; });
  readonly dateText = computed(() => {
    const [y, m, d] = this.day().split('-').map(Number);
    return formatLongDate(new Date(y, m - 1, d));
  });
  private readonly message = computed(() => {
    const s = this.summary();
    if (!s) return '';
    // The top bar shows the time on screen; the message needs it written, because the day may not be over.
    const updated = s.isToday ? formatUpdatedAt(this.updatedAt()) : '';
    return summaryMessage(s, { hotel: BRAND.hotelName, date: this.dateText() + (updated ? ` · ${updated}` : '') });
  });
  /** Without a number, WhatsApp asks which chat to send it to. */
  readonly whatsappLink = computed(() => `https://wa.me/?text=${encodeURIComponent(this.message())}`);
  readonly copied = signal<'' | 'ok' | 'error'>('');

  constructor() {
    void this.load();
    const refresh: PageRefresh = { run: () => void this.load(), busy: this.loading, updatedAt: this.updatedAt };
    this.shell.offerRefresh(refresh);
    inject(DestroyRef).onDestroy(() => this.shell.withdrawRefresh(refresh));
  }

  async load(): Promise<void> {
    const id = ++this.loadId;
    this.today.set(todayInMexico());
    this.reading.set(true);
    this.failed.set(false);
    this.copied.set('');
    this.booking.loadRooms();
    try {
      const src = await this.reports.loadLedgerSource();
      if (id !== this.loadId) return;
      // Fail-closed: one row of another company and nothing is shown.
      const tenant = this.tenant.activeTenantId();
      const rows = [...src.bookings, ...src.expenses, ...(src.payments ?? [])];
      if (!rows.every(r => inTenant(r, tenant))) throw new Error('The answer has rows of another company.');
      this.source.set(src);
      this.readAt.set(new Date());
    } catch (e) {
      if (id !== this.loadId) return;
      console.error(e);
      this.source.set(null);
      this.readAt.set(null);
      this.failed.set(true);
    } finally {
      if (id === this.loadId) this.reading.set(false);
    }
  }

  show(which: 'today' | 'yesterday'): void {
    this.which.set(which);
    this.copied.set('');
  }

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.message());
      this.copied.set('ok');
    } catch {
      this.copied.set('error');
    }
  }
}
