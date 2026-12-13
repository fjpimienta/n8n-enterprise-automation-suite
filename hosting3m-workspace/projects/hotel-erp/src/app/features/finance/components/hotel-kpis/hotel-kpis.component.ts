import { CommonModule } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ReportService } from '@features/finance/services/report.service';
import { DateRange, PeriodFilter, periodRange, todayInMexico } from '../../logic/cash-ledger';
import { compareHotelKpis, HOURLY_PRICE_THRESHOLD, pctChange } from '../../logic/hotel-kpis';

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
        <p class="small text-secondary mt-2 mb-0" data-testid="courtesy-line">
          Noches de cortesía (solo cortesía, fuera del ADR): <strong>{{ r.current.courtesyOnlyNights }}</strong>
          · Periodo anterior: {{ r.previous.courtesyOnlyNights }}
        </p>
        <h3 class="h3 mt-4 mb-2">Rentas por hora</h3>
        <div class="row row-cards">
          @for (c of hourlyCards(); track c.label) {
            <div class="col-6 col-lg-3">
              <div class="card"><div class="card-body">
                <div class="subheader">{{ c.label }}</div>
                <div class="h2 mb-1">{{ c.value }}</div>
                <div class="small text-secondary">Anterior: {{ c.previous }}</div>
              </div></div>
            </div>
          }
        </div>
        <div class="card mt-3"><div class="card-body d-flex flex-wrap gap-4">
          <div><div class="subheader">Ingreso total (noches + horas), neto</div><div class="h2 mb-0">{{ mxn(r.current.totalRevenue) }}</div>
            <div class="small text-secondary">Anterior: {{ mxn(r.previous.totalRevenue) }}</div></div>
          <div><div class="subheader">Ingreso total con impuestos</div><div class="h2 mb-0">{{ mxn(r.current.totalRevenueGross) }}</div>
            <div class="small text-secondary">Suma de total_amount prorrateado; la cifra más cercana a Caja</div></div>
        </div></div>

        <details class="card mt-3 hotel-kpis-quality">
          <summary class="card-body d-flex align-items-center gap-2" style="cursor: pointer">
            <span class="subheader mb-0">Calidad de datos</span>
            <span class="badge" [class.bg-secondary-lt]="r.current.quality.total === 0" [class.bg-warning]="r.current.quality.total > 0">{{ r.current.quality.total }}</span>
            <span class="small text-secondary">Solo informativo: no cambia los indicadores</span>
          </summary>
          <div class="card-body border-top">
            @if (r.current.quality.total === 0) { <div class="text-secondary">Sin observaciones en este periodo.</div> }
            @if (r.current.quality.duplicateNights.length) {
              <div class="fw-bold">Dobles reservas en la misma habitación y noche ({{ r.current.quality.duplicateNights.length }})</div>
              <ul class="mb-3">
                @for (d of r.current.quality.duplicateNights; track d.roomId + '|' + d.night) {
                  <li>Hab. {{ d.roomId ?? '—' }} · {{ d.night }} · reservas {{ d.bookingIds.join(', ') }} · {{ d.reason === 'time-overlap' ? 'horarios que se traslapan' : 'una de las dos se capturó solo con fecha' }}</li>
                }
              </ul>
            }
            @if (r.current.quality.shortStays.length) {
              <div class="fw-bold">Estancias de noche de menos de 5 minutos ({{ r.current.quality.shortStays.length }})</div>
              <ul class="mb-3">
                @for (b of r.current.quality.shortStays; track b.id) { <li>Reserva {{ b.id ?? '—' }} · Hab. {{ b.roomId ?? '—' }}</li> }
              </ul>
            }
            @if (r.current.quality.invertedCheckouts.length) {
              <div class="fw-bold">Salida que no es posterior a la entrada ({{ r.current.quality.invertedCheckouts.length }})</div>
              <ul class="mb-0">
                @for (b of r.current.quality.invertedCheckouts; track b.id) { <li>Reserva {{ b.id ?? '—' }} · Hab. {{ b.roomId ?? '—' }}</li> }
              </ul>
            }
          </div>
        </details>

        <p class="text-secondary small mt-3">
          Rentas por hora: reservas con 0 &lt; total &lt; {{ hourlyThreshold }} (sin importar el nombre del huésped); no entran en
          ocupación, ADR ni RevPAR. Cortesías (total 0): cuentan como noche vendida en ocupación y RevPAR; las noches con solo cortesías no entran al ADR, y una noche compartida con una reserva de pago sí. Noches: el resto de reservas confirmed, checked_in y checked_out, prorrateadas al periodo;
          una habitación vendida dos veces la misma noche cuenta una sola noche, y el ingreso suma todas las reservas. En Calidad de datos
          solo se marca una doble reserva si los horarios se traslapan o si una se capturó solo con fecha; estancias seguidas el mismo día no se marcan.
          Ingreso antes de IVA 16% e ISH 2% (total ÷ 1.18). Canceladas y pendientes no cuentan. Las habitaciones en
          mantenimiento cuentan como disponibles.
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

  readonly hourlyThreshold = HOURLY_PRICE_THRESHOLD;
  mxn = (v: number): string => v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

  hourlyCards = computed(() => {
    const r = this.result();
    if (!r) return [];
    const c = r.current.hourly, p = r.previous.hourly;
    return [
      { label: 'Rentas', value: String(c.count), previous: String(p.count) },
      { label: 'Ingreso (neto)', value: this.mxn(c.revenue), previous: this.mxn(p.revenue) },
      { label: 'Ticket promedio (neto)', value: this.mxn(c.averageTicket), previous: this.mxn(p.averageTicket) },
      { label: 'Rentas por habitación por día', value: c.perRoomPerDay.toFixed(2), previous: p.perRoomPerDay.toFixed(2) }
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
