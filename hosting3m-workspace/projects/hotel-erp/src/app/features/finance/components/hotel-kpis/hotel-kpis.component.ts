import { CommonModule } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ReportService } from '@features/finance/services/report.service';
import { DateRange, PeriodFilter, periodRange, todayInMexico } from '../../logic/cash-ledger';
import { compareHotelKpis, pctChange } from '../../logic/hotel-kpis';

type KpiPeriod = Extract<PeriodFilter, 'day' | 'week' | 'month' | 'custom'>;

/** Occupancy, ADR and RevPAR with a previous-period comparison. Read-only: no writes. */
@Component({
  selector: 'app-hotel-kpis',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="container-xl py-3">
      <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
        <h2 class="mb-0 me-auto">Indicadores hoteleros</h2>
        <div class="btn-group">
          @for (p of periods; track p.key) {
            <button type="button" class="btn" [class.btn-primary]="period() === p.key" (click)="period.set(p.key)">{{ p.label }}</button>
          }
        </div>
        @if (period() === 'custom') {
          <input type="date" class="form-control w-auto" [ngModel]="customStart()" (ngModelChange)="customStart.set($event)" />
          <input type="date" class="form-control w-auto" [ngModel]="customEnd()" (ngModelChange)="customEnd.set($event)" />
        }
      </div>

      @if (loadError()) { <div class="alert alert-danger">{{ loadError() }}</div> }
      @if (isLoading()) { <div class="text-secondary">Cargando…</div> }
      @else if (!range()) { <div class="alert alert-warning">Selecciona un rango válido.</div> }
      @else if (result(); as r) {
        <div class="text-secondary mb-3">
          {{ range()!.start }} → {{ range()!.end }} · comparado con {{ r.previousRange.start }} → {{ r.previousRange.end }}
          · {{ roomCount() }} habitaciones
        </div>
        <div class="row row-cards">
          @for (c of cards(); track c.label) {
            <div class="col-sm-6 col-lg-3">
              <div class="card"><div class="card-body">
                <div class="subheader">{{ c.label }}</div>
                <div class="h1 mb-1">{{ c.value }}</div>
                <div class="small text-secondary">Anterior: {{ c.previous }}</div>
                <div class="small" [class.text-success]="(c.delta ?? 0) > 0" [class.text-danger]="(c.delta ?? 0) < 0">
                  {{ c.delta === null ? 'Sin base de comparación' : (c.delta > 0 ? '+' : '') + (c.delta | number:'1.1-1') + (c.deltaUnit) }}
                </div>
              </div></div>
            </div>
          }
        </div>
        <p class="text-secondary small mt-3">
          Ingreso de hospedaje antes de IVA 16% e ISH 2% (total ÷ 1.18). Noches vendidas: reservas confirmed, checked_in y
          checked_out, prorrateadas al periodo; canceladas y pendientes no cuentan. Las habitaciones en mantenimiento
          cuentan como disponibles.
        </p>
      }
    </div>
  `
})
export class HotelKpisComponent implements OnInit {
  private reports = inject(ReportService);

  readonly periods: { key: KpiPeriod; label: string }[] = [
    { key: 'day', label: 'Día' }, { key: 'week', label: 'Semana' },
    { key: 'month', label: 'Mes' }, { key: 'custom', label: 'Rango' }
  ];
  period = signal<KpiPeriod>('month');
  customStart = signal('');
  customEnd = signal('');
  isLoading = signal(true);
  loadError = signal('');
  private bookings = signal<any[]>([]);
  roomCount = signal(0);

  range = computed<DateRange | null>(() =>
    periodRange(this.period(), todayInMexico(), { customStart: this.customStart(), customEnd: this.customEnd() }));

  result = computed(() => {
    const r = this.range();
    return r ? compareHotelKpis(this.bookings(), this.roomCount(), r) : null;
  });

  cards = computed(() => {
    const r = this.result();
    if (!r) return [];
    const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
    const mxn = (v: number) => v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
    const pp = (a: number, b: number) => (a - b) * 100;
    return [
      { label: 'Ocupación', value: pct(r.current.occupancy), previous: pct(r.previous.occupancy),
        delta: r.previous.availableNights > 0 ? pp(r.current.occupancy, r.previous.occupancy) : null, deltaUnit: ' pp' },
      { label: 'ADR', value: mxn(r.current.adr), previous: mxn(r.previous.adr), delta: pctChange(r.current.adr, r.previous.adr), deltaUnit: '%' },
      { label: 'RevPAR', value: mxn(r.current.revPar), previous: mxn(r.previous.revPar), delta: pctChange(r.current.revPar, r.previous.revPar), deltaUnit: '%' },
      { label: 'Noches vendidas / disponibles', value: `${r.current.soldNights} / ${r.current.availableNights}`,
        previous: `${r.previous.soldNights} / ${r.previous.availableNights}`, delta: pctChange(r.current.soldNights, r.previous.soldNights), deltaUnit: '%' }
    ];
  });

  async ngOnInit(): Promise<void> {
    try {
      // The gateway scopes both reads to the company in the token (fail-closed there).
      const [bookings, rooms] = await Promise.all([
        this.reports.getRawBookingsForReport(),
        this.reports.fetchAllPages('hotel_rooms')
      ]);
      this.bookings.set(bookings);
      this.roomCount.set(rooms.length);
    } catch (e: any) {
      this.loadError.set(e?.message ?? 'No se pudieron cargar los datos.');
    } finally {
      this.isLoading.set(false);
    }
  }
}
