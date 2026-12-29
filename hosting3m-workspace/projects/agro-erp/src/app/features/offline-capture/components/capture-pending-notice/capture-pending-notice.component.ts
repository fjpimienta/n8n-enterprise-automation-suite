import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { OfflineCaptureService } from '../../services/offline-capture.service';

/** Shown on every screen while this device keeps records that were not sent. */
@Component({
  selector: 'app-capture-pending-notice',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible()) {
    <div class="alert alert-info d-print-none d-flex flex-wrap align-items-center gap-2 mb-3" role="status" data-testid="capture-notice">
      <span class="me-auto">{{ label() }}</span>
      <a class="btn btn-primary" routerLink="/pendientes">Revisar</a>
    </div>
    }
  `,
})
export class CapturePendingNoticeComponent {
  private readonly captures = inject(OfflineCaptureService);
  private readonly router = inject(Router);
  private readonly url = toSignal(this.router.events.pipe(
    filter(e => e instanceof NavigationEnd), map(() => this.router.url), startWith(this.router.url)), { requireSync: true });

  readonly visible = computed(() => this.captures.items().length > 0 && !this.url().startsWith('/pendientes'));
  readonly label = computed(() => {
    const count = this.captures.items().length;
    return count === 1 ? 'Tienes 1 registro sin enviar en este dispositivo.' : `Tienes ${count} registros sin enviar en este dispositivo.`;
  });
}
