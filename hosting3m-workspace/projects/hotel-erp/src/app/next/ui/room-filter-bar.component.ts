import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { HIconComponent } from '../../shared/ui/h-icon/h-icon.component';

export type RackLayout = 'grid' | 'list';

/** Search, layout toggle and refresh. The status filters live in the indicator cards above. */
@Component({
  selector: 'app-room-filter-bar',
  standalone: true,
  imports: [HIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="h-toolbar">
      <div class="h-search">
        <label class="h-sr-only" for="h-room-search">Buscar habitación</label>
        <app-h-icon name="search" [size]="18" />
        <input id="h-room-search" type="search" placeholder="Buscar habitación…" autocomplete="off"
          [value]="query()" (input)="queryChange.emit($any($event.target).value)" />
      </div>
      <div class="h-seg" role="group" aria-label="Vista de habitaciones">
        <button type="button" [attr.aria-pressed]="layout() === 'grid'" aria-label="Vista de mosaico" (click)="layoutChange.emit('grid')"><app-h-icon name="grid" [size]="18" /></button>
        <button type="button" [attr.aria-pressed]="layout() === 'list'" aria-label="Vista de lista" (click)="layoutChange.emit('list')"><app-h-icon name="list" [size]="18" /></button>
      </div>
      <button type="button" class="h-btn" (click)="refresh.emit()"><app-h-icon name="refresh" [size]="18" /> Actualizar</button>
    </div>`
})
export class RoomFilterBarComponent {
  readonly layout = input<RackLayout>('grid');
  readonly query = input<string>('');
  readonly layoutChange = output<RackLayout>();
  readonly queryChange = output<string>();
  readonly refresh = output<void>();
}
