import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from 'core-auth';
import { ReportService } from '@features/finance/services/report.service';
import { todayInMexico } from '../../../finance/logic/cash-ledger';
import { can } from '../../../../next/logic/permissions';
import { activityDays, describeDays, missingCaptureDays } from '../../logic/backdate';

/**
 * ADMIN-only prompt on the home screen: lists the last days with no check-in, check-out or collection at all, and links
 * to "Captura atrasada". An empty hotel day is legitimate, so the wording asks to review, not to fix. Read-only; a failed
 * load hides the banner (it is a prompt, not a control).
 */
@Component({
  selector: 'app-missing-days-banner',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (days().length > 0 && !dismissed()) {
      <div class="alert alert-warning d-flex flex-wrap align-items-center gap-2 mb-3" role="status">
        <div class="me-auto"><strong>Sin movimientos registrados:</strong> {{ text() }}.
          Si hubo huéspedes esos días, captúralos para que caja y reportes cuadren.</div>
        <a class="btn btn-sm btn-warning" routerLink="/dashboard/captura-atrasada" [queryParams]="{ dia: days()[0] }">Capturar</a>
        <button type="button" class="btn btn-sm btn-link" (click)="dismissed.set(true)">Ocultar</button>
      </div>
    }`
})
export class MissingDaysBannerComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly reports = inject(ReportService);

  readonly days = signal<string[]>([]);
  readonly dismissed = signal(false);
  readonly text = computed(() => describeDays(this.days()));

  async ngOnInit(): Promise<void> {
    if (!can(this.auth.currentUser()?.role, 'backdateCapture')) return;
    try {
      const source = await this.reports.loadLedgerSource();
      this.days.set(missingCaptureDays(activityDays({ bookings: source.bookings, payments: source.payments ?? null }), todayInMexico()));
    } catch (error) {
      console.warn('[hotel-erp] No se pudo revisar los días sin captura:', error);
    }
  }
}
