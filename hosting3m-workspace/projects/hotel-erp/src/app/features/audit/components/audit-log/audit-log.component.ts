import { CommonModule } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  actionLabel, AUDIT_TABLES, AuditEntry, AuditFilters, EMPTY_FILTERS, entryBookingId, entryChanges, entryDay, filterEntries, isDirectDb, tableLabel,
} from '../../logic/audit-log';
import { AuditLogService } from '../../services/audit-log.service';

const PAGE = 100;

/** Read-only audit log ("Bitácora") of the financial tables. ADMIN only (route guard + gateway role). */
@Component({
  selector: 'app-audit-log',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<div class="container-fluid p-3 p-md-4">
  <div class="mb-4">
    <h2 class="page-title mb-0">Bitácora de auditoría</h2>
    <div class="text-muted small mt-1">Quién cambió qué y cuándo en cobros, caja, gastos y pagos de reservas. Solo lectura.</div>
  </div>

  <div class="card mb-3"><div class="card-body">
    <div class="row g-2">
      <div class="col-12 col-md-3">
        <label class="form-label">Tabla</label>
        <select class="form-select" [ngModel]="filters().table" (ngModelChange)="setFilter('table', $event)" data-test="f-table">
          <option value="">Todas</option>
          @for (t of tables; track t.value) { <option [value]="t.value">{{ t.label }}</option> }
        </select>
      </div>
      <div class="col-6 col-md-2"><label class="form-label">Desde</label>
        <input type="date" class="form-control" [ngModel]="filters().from" (ngModelChange)="setFilter('from', $event)" data-test="f-from"></div>
      <div class="col-6 col-md-2"><label class="form-label">Hasta</label>
        <input type="date" class="form-control" [ngModel]="filters().to" (ngModelChange)="setFilter('to', $event)" data-test="f-to"></div>
      <div class="col-6 col-md-2"><label class="form-label">Reserva (id)</label>
        <input type="text" inputmode="numeric" class="form-control" [ngModel]="filters().bookingId" (ngModelChange)="setFilter('bookingId', $event)" data-test="f-booking"></div>
      <div class="col-6 col-md-3"><label class="form-label">Usuario</label>
        <input type="text" class="form-control" [ngModel]="filters().actor" (ngModelChange)="setFilter('actor', $event)" data-test="f-actor"></div>
    </div>
  </div></div>

  @if (state() === 'loading') { <div class="text-muted">Cargando…</div> }
  @if (state() === 'unavailable') { <div class="alert alert-warning" data-test="unavailable">La bitácora aún no está habilitada en el servidor.</div> }
  @if (state() === 'forbidden') { <div class="alert alert-danger" data-test="forbidden">Solo el administrador puede ver la bitácora.</div> }
  @if (state() === 'mixed_companies') { <div class="alert alert-danger" data-test="mixed">La respuesta mezcla empresas; no se muestra por seguridad.</div> }
  @if (state() === 'error') { <div class="alert alert-danger" data-test="error">No se pudo leer la bitácora. {{ errorMessage() }}</div> }

  @if (state() === 'ok') {
    <div class="text-muted small mb-2" data-test="count">{{ visible().length }} de {{ matches().length }} movimientos
      @if (truncated()) { (se cargaron los {{ loadedCount() }} más recientes; acota las fechas para ver más) }</div>
    <div class="card"><div class="table-responsive">
      <table class="table table-vcenter card-table" data-test="table">
        <thead><tr><th>Fecha</th><th>Usuario</th><th>Tabla</th><th>Acción</th><th>Registro</th><th>Cambios</th></tr></thead>
        <tbody>
          @for (e of visible(); track e.id) {
            <tr>
              <td class="text-nowrap">{{ dayOf(e) }} <span class="text-muted small">{{ timeOf(e) }}</span></td>
              <td>{{ e.actor_email }} @if (direct(e)) { <span class="badge bg-orange-lt" title="Cambio hecho directamente en la base de datos">BD</span> }
                  @if (e.actor_role) { <span class="text-muted small">({{ e.actor_role }})</span> }</td>
              <td>{{ tableName(e.table_name) }}</td>
              <td><span class="badge" [class.bg-green-lt]="e.action === 'INSERT'" [class.bg-blue-lt]="e.action === 'UPDATE'" [class.bg-red-lt]="e.action === 'DELETE'"
                    [class.bg-purple-lt]="e.action.startsWith('PERIOD')">{{ action(e.action) }}</span></td>
              <td>#{{ e.record_id }} @if (booking(e)) { <span class="text-muted small">· reserva {{ booking(e) }}</span> }</td>
              <td>
                @for (c of changes(e); track c.field) {
                  <div class="small"><span class="text-muted">{{ c.label }}:</span>
                    @if (e.action === 'UPDATE') { <s>{{ c.before }}</s> → <b>{{ c.after }}</b> }
                    @else if (e.action === 'DELETE') { <s>{{ c.before }}</s> } @else { <b>{{ c.after }}</b> }</div>
                }
              </td>
            </tr>
          } @empty { <tr><td colspan="6" class="text-center text-muted py-4">Sin movimientos con estos filtros.</td></tr> }
        </tbody>
      </table>
    </div></div>
    @if (visible().length < matches().length) {
      <div class="text-center mt-3"><button class="btn btn-outline-primary" (click)="showMore()" data-test="more">Ver más</button></div>
    }
  }
</div>`,
})
export class AuditLogComponent implements OnInit {
  private service = inject(AuditLogService);

  readonly tables = AUDIT_TABLES;
  readonly filters = signal<AuditFilters>({ ...EMPTY_FILTERS });
  readonly entries = signal<AuditEntry[]>([]);
  readonly state = signal<'loading' | 'ok' | 'unavailable' | 'forbidden' | 'mixed_companies' | 'error'>('loading');
  readonly errorMessage = signal('');
  readonly shown = signal(PAGE);
  readonly loadedCount = computed(() => this.entries().length);
  readonly truncated = computed(() => this.entries().length >= 1500);

  /** Exact filter (Mexico City days, booking, user) over what the server returned. */
  readonly matches = computed(() => filterEntries(this.entries(), this.filters()));
  readonly visible = computed(() => this.matches().slice(0, this.shown()));

  ngOnInit(): void { void this.reload(); }

  async reload(): Promise<void> {
    this.state.set('loading');
    this.shown.set(PAGE);
    try {
      const res = await this.service.load(this.filters());
      if (res.status === 'ok') { this.entries.set(res.entries); this.state.set('ok'); }
      else { this.entries.set([]); this.state.set(res.status); }
    } catch (e: any) {
      this.entries.set([]);
      this.errorMessage.set(String(e?.message ?? ''));
      this.state.set('error');
    }
  }

  /** Table and date changes need a new server window; booking and user filters are applied on screen. */
  setFilter<K extends keyof AuditFilters>(key: K, value: AuditFilters[K]): void {
    this.filters.update(f => ({ ...f, [key]: value ?? '' }));
    this.shown.set(PAGE);
    if (key === 'table' || key === 'from' || key === 'to') void this.reload();
  }

  showMore(): void { this.shown.update(n => n + PAGE); }

  tableName(t: string): string { return tableLabel(t); }
  action(a: string): string { return actionLabel(a); }
  changes(e: AuditEntry) { return entryChanges(e); }
  direct(e: AuditEntry): boolean { return isDirectDb(e); }
  booking(e: AuditEntry): string { return entryBookingId(e); }
  dayOf(e: AuditEntry): string { return entryDay(e.occurred_at); }
  timeOf = (e: AuditEntry): string => {
    const d = new Date(String(e.occurred_at).replace(' ', 'T'));
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit' });
  };
}
