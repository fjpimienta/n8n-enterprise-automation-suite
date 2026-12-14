import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { HIconComponent, HIconName } from '../../shared/ui/h-icon/h-icon.component';
import { formatMoney } from '../logic/balance-due';
import { AgendaItem, AgendaKind } from '../logic/today';

/** Figures shown instead of empty space when nothing is pending today; `null` = unknown. */
export interface AgendaSummary { receivableTotal: number | null; departuresTomorrow: number | null }

const KIND_ICON: Record<AgendaKind, HIconName> = { departure: 'logout', arrival: 'login', cleaning: 'brush' };
const KIND_LABEL: Record<AgendaKind, string> = { departure: 'Sale', arrival: 'Llega', cleaning: 'Limpiar' };

/** "Para hoy": departures, arrivals and rooms to clean in one list ordered by urgency. Clicking a row opens the room. */
@Component({
  selector: 'app-agenda-panel',
  standalone: true,
  imports: [HIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="h-card h-agenda" aria-label="Para hoy">
      @if (collapsible()) {
        <button type="button" class="h-agenda__toggle" [attr.aria-expanded]="open()" (click)="open.set(!open())">
          <app-h-icon name="calendar" [size]="18" />
          <span class="h-agenda__toggle-title">Para hoy</span>
          <span class="h-agenda__toggle-line">{{ oneLine() }}</span>
          <app-h-icon name="chevron-down" [size]="18" [style.transform]="open() ? 'rotate(180deg)' : 'none'" />
        </button>
      } @else {
        <h2 class="h-section-title"><app-h-icon name="calendar" [size]="18" /> Para hoy</h2>
      }
      @if (collapsible() && !open()) {
        <!-- collapsed: only the one-line summary above -->
      } @else if (items() === null) {
        <p class="h-empty">Sin datos</p>
      } @else if (items()!.length === 0) {
        <p class="h-empty h-empty--compact">Nada pendiente por hoy</p>
        @if (summary(); as s) {
          <dl class="h-agenda__summary" aria-label="Resumen">
            <div><dt>Por cobrar</dt><dd>{{ s.receivableTotal === null ? '—' : money(s.receivableTotal) }}</dd></div>
            <div><dt>Salen mañana</dt><dd>{{ s.departuresTomorrow === null ? '—' : s.departuresTomorrow }}</dd></div>
          </dl>
        }
      } @else {
        <ul class="h-list">
          @for (it of visible(); track it.kind + it.roomId) {
            <li>
              <button type="button" class="h-filter h-agenda__row" (click)="select.emit(it.roomId)"
                [attr.aria-label]="label(it)">
                <span class="h-agenda__kind h-agenda__kind--{{ it.kind }}"><app-h-icon [name]="icon(it.kind)" [size]="16" /> {{ kindLabel(it.kind) }}</span>
                <span class="h-list__room">{{ it.roomNumber }}</span>
                <span class="h-list__guest">{{ it.guest }}</span>
              </button>
            </li>
          }
        </ul>
        @if (hiddenCount() > 0 || expanded()) {
          <button type="button" class="h-btn h-agenda__more" [attr.aria-expanded]="expanded()" (click)="expanded.set(!expanded())">
            {{ expanded() ? 'Ver menos' : 'Ver ' + hiddenCount() + ' más' }}
          </button>
        }
      }
    </section>`
})
export class AgendaPanelComponent {
  /** `null` = unknown (shown as "Sin datos", never as an empty day). */
  readonly items = input.required<AgendaItem[] | null>();
  readonly select = output<number>();
  readonly summary = input<AgendaSummary | null>(null);
  /** Rows shown before "Ver más"; on phones the list must not push the rooms off the screen. */
  readonly limit = input<number>(Number.POSITIVE_INFINITY);
  /** Phones: start collapsed to a one-line summary so the rooms appear higher; tap to open. */
  readonly collapsible = input<boolean>(false);
  protected readonly open = signal(false);
  protected readonly expanded = signal(false);
  protected readonly oneLine = computed(() => {
    const list = this.items();
    if (list === null) return 'Sin datos';
    if (list.length === 0) return 'Nada pendiente';
    const n = (k: AgendaKind) => list.filter(i => i.kind === k).length;
    const d = n('departure'), a = n('arrival'), c = n('cleaning');
    return [d && `${d} ${d === 1 ? 'sale' : 'salen'}`, a && `${a} ${a === 1 ? 'llega' : 'llegan'}`, c && `${c} por limpiar`].filter(Boolean).join(' · ');
  });
  protected readonly visible = computed(() => {
    const list = this.items() ?? [];
    return this.expanded() ? list : list.slice(0, this.limit());
  });
  protected readonly hiddenCount = computed(() => Math.max(0, (this.items()?.length ?? 0) - this.limit()));

  protected money(n: number): string { return formatMoney(n); }
  protected icon(kind: AgendaKind): HIconName { return KIND_ICON[kind]; }
  protected kindLabel(kind: AgendaKind): string { return KIND_LABEL[kind]; }
  protected label(it: AgendaItem): string {
    return `${KIND_LABEL[it.kind]}: habitación ${it.roomNumber}${it.guest ? ', huésped ' + it.guest : ''}`;
  }
}
