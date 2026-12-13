import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { HIconComponent, HIconName } from '../../shared/ui/h-icon/h-icon.component';

/**
 * Indicator card. Read-only by default (housekeeping and maintenance pages). With `filterable` it renders a toggle
 * button (`aria-pressed`) that works as a room filter: the page decides what a press does, including pressing again to clear.
 */
@Component({
  selector: 'app-kpi-card',
  standalone: true,
  imports: [HIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (filterable()) {
      <button type="button" class="h-card h-kpi h-kpi--filter" [class.h-kpi--zero]="isZero()" [class.h-kpi--active]="hasItems()" [attr.aria-pressed]="pressed()"
        [attr.aria-label]="ariaLabel()" (click)="toggle.emit()">
        <span class="h-kpi__label"><app-h-icon [name]="icon()" [size]="18" /> {{ label() }}</span>
        <span class="h-kpi__value" [attr.aria-busy]="busy()">{{ value() }}</span>
        @if (hint() && !isZero()) { <span class="h-kpi__hint">{{ hint() }}</span> }
      </button>
    } @else {
      <div class="h-card h-kpi" role="group" [attr.aria-label]="label() + ': ' + value()">
        <div class="h-kpi__label"><app-h-icon [name]="icon()" [size]="18" /> {{ label() }}</div>
        <div class="h-kpi__value" [attr.aria-busy]="busy()">{{ value() }}</div>
        <div class="h-kpi__hint">{{ hint() }}</div>
      </div>
    }`
})
export class KpiCardComponent {
  readonly label = input.required<string>();
  /** Already formatted text; "—" means unknown. */
  readonly value = input.required<string>();
  readonly hint = input<string>('');
  readonly icon = input.required<HIconName>();
  readonly busy = input<boolean>(false);
  readonly filterable = input<boolean>(false);
  readonly pressed = input<boolean>(false);
  readonly toggle = output<void>();

  /** A known zero is shown small; unknown ("—") keeps the normal size so it is never mistaken for zero. */
  protected readonly isZero = computed(() => this.value() === '0');
  /** A known, non-zero count: the card is highlighted. Unknown ("—") is neither muted nor highlighted. */
  protected readonly hasItems = computed(() => /^[0-9]*[1-9][0-9]*$/.test(this.value()));
  protected readonly ariaLabel = computed(() => `${this.label()}: ${this.value()}${this.hint() ? ', ' + this.hint() : ''}`);
}
