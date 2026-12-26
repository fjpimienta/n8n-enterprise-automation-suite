import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output } from '@angular/core';
import { Guest } from '@core/models/hotel.types';
import { AdminService } from '@features/admin/services/admin.service';
import { buildDirectory, suggestGuests } from '@features/admin/logic/guest-directory';
import { formatDay } from '@features/finance/logic/gateway-error';

/**
 * Goes under a guest name field: suggests registered guests while the name or phone is typed, and shows the chosen one.
 * Choosing is optional; without it the form registers a new guest as always.
 */
@Component({
  selector: 'app-guest-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (selected(); as g) {
    <div class="d-flex justify-content-between align-items-center gap-2 mt-2 small" data-test="picked">
      <span><i class="ti ti-user-check me-1"></i> Huésped registrado. Sus datos se reutilizan.</span>
      <button type="button" class="btn btn-sm" (click)="cleared.emit()">Cambiar</button>
    </div>
    } @else if (suggestions().length) {
    <div class="mt-2" role="group" aria-label="Huéspedes registrados parecidos">
      <div class="small text-muted mb-1">¿Ya se ha hospedado? Tócalo para usar sus datos:</div>
      @for (c of suggestions(); track c.id) {
      <button type="button" class="btn btn-sm w-100 mb-1 justify-content-between text-start" data-test="suggestion" (click)="picked.emit(c.guest)">
        <span class="text-truncate">{{ c.name }}</span>
        <span class="text-muted fw-normal ms-2 flex-shrink-0">{{ c.phone || (c.lastDay ? 'Última visita ' + day(c.lastDay) : 'Sin tel.') }}</span>
      </button>
      }
    </div>
    }
  `
})
export class GuestPickerComponent implements OnInit {
  private readonly admin = inject(AdminService);

  readonly name = input<string | null>('');
  readonly phone = input<string | null>('');
  readonly selected = input<Guest | null>(null);
  readonly picked = output<Guest>();
  readonly cleared = output<void>();

  private readonly directory = computed(() => buildDirectory(this.admin.guests(), this.admin.reservations()));
  readonly suggestions = computed(() => suggestGuests(this.directory(), this.name() ?? '', this.phone() ?? '', 4));
  readonly day = formatDay;

  ngOnInit(): void {
    // Always read again: the previous check-in may have registered someone new.
    void this.admin.loadGuests();
  }
}
