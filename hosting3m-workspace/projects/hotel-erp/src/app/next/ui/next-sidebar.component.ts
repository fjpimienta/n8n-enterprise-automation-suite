import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { HIconComponent } from '../../shared/ui/h-icon/h-icon.component';
import { NavGroup, defaultOpenGroups, isCollapsible, toggleGroup } from '../logic/nav';
import { BRAND } from '../../brand/brand';

@Component({
  selector: 'app-next-sidebar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, HIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="h-sidebar__brand"><app-h-icon name="building" [size]="26" /> <span>{{ brand.hotelName }}</span></div>
    <nav class="h-sidebar__nav" aria-label="Menú principal">
      @for (g of groups(); track g.title; let i = $index) {
        @if (collapsible()) {
          <button type="button" class="h-sidebar__group h-sidebar__group--toggle" [attr.aria-expanded]="isOpen(g.title)"
            [attr.aria-controls]="'nav-group-' + i" (click)="toggle(g.title)">
            <span>{{ g.title }}</span> <app-h-icon name="chevron-down" [size]="18" />
          </button>
        } @else {
          <div class="h-sidebar__group">{{ g.title }}</div>
        }
        <div [id]="'nav-group-' + i" [hidden]="!isOpen(g.title)">
          @for (l of g.links; track l.route) {
            <a class="h-sidebar__link" [routerLink]="l.route" routerLinkActive="is-active" ariaCurrentWhenActive="page"
              [routerLinkActiveOptions]="{ exact: l.route === '/dashboard' }" (click)="navigated.emit()">
              <app-h-icon [name]="l.icon" [size]="20" /> {{ l.label }}
            </a>
          }
        </div>
      }
    </nav>
    <div class="h-sidebar__footer">
      <button type="button" (click)="toggleTheme.emit()">
        <app-h-icon [name]="dark() ? 'sun' : 'moon'" [size]="20" /> {{ dark() ? 'Modo claro' : 'Modo oscuro' }}
      </button>
      <button type="button" (click)="logout.emit()"><app-h-icon name="logout" [size]="20" /> Cerrar sesión</button>
    </div>`
})
export class NextSidebarComponent {
  protected readonly brand = BRAND;
  readonly groups = input.required<NavGroup[]>();
  /** Current router URL: its group is opened when the page changes. */
  readonly url = input<string>('/dashboard');
  readonly dark = input<boolean>(false);
  readonly navigated = output<void>();
  readonly toggleTheme = output<void>();
  readonly logout = output<void>();

  protected readonly collapsible = computed(() => isCollapsible(this.groups()));
  private readonly openGroups = linkedSignal(() => defaultOpenGroups(this.groups(), this.url()));

  protected isOpen(title: string): boolean { return !this.collapsible() || this.openGroups().includes(title); }
  protected toggle(title: string): void { this.openGroups.update(open => toggleGroup(this.groups(), open, title)); }
}
