import { CommonModule } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { formatDay } from '@features/finance/logic/gateway-error';
import { TenantService } from 'core-auth';
import {
  actionText, closeChoices, closeErrorMessage, currentClosedThrough, MAX_REASON, PeriodCloseEntry, plainDate, reopenChoices, validateRequest,
} from '../../logic/period-close';
import { PeriodCloseService } from '../../services/period-close.service';

type Mode = 'CLOSE' | 'REOPEN';
type State = 'loading' | 'ok' | 'no_tenant' | 'unavailable' | 'forbidden' | 'mixed_companies' | 'error';

/**
 * Close and reopen accounting periods ("Cierre de periodos"). ADMIN only (route guard + gateway role + database rule).
 * Always shows which company is acted on; the company, actor and role come from the verified token, never from this form.
 */
@Component({
  selector: 'app-period-close',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<div class="container-fluid p-3 p-md-4">
  <div class="mb-4">
    <h2 class="page-title mb-0">Cierre de periodos</h2>
    <div class="text-muted small mt-1">Cierra los meses ya conciliados para que nadie modifique cobros, caja ni gastos. Reabrir exige un motivo y queda en la bitácora.</div>
  </div>

  @if (state() === 'loading') { <div class="text-muted">Cargando…</div> }
  @if (state() === 'no_tenant') { <div class="alert alert-danger" data-test="no-tenant">No hay una empresa activa verificada. Vuelve a iniciar sesión.</div> }
  @if (state() === 'unavailable') { <div class="alert alert-warning" data-test="unavailable">El cierre de periodos aún no está habilitado en el servidor.</div> }
  @if (state() === 'forbidden') { <div class="alert alert-danger" data-test="forbidden">Solo el administrador puede cerrar o reabrir periodos.</div> }
  @if (state() === 'mixed_companies') { <div class="alert alert-danger" data-test="mixed">La respuesta no corresponde a la empresa activa; no se muestra por seguridad.</div> }
  @if (state() === 'error') { <div class="alert alert-danger" data-test="error">No se pudo leer el historial de cierres. {{ errorMessage() }}</div> }

  @if (state() === 'ok') {
    <div class="card mb-3"><div class="card-body">
      <div class="text-muted small">Empresa activa</div>
      <div class="fw-bold mb-2" data-test="company">{{ companyName() }} <span class="text-muted small">(id {{ companyId() }})</span></div>
      <div class="text-muted small">Periodo cerrado hasta</div>
      @if (closedThrough(); as ct) {
        <div class="h2 mb-0" data-test="closed-through">{{ day(ct) }}</div>
        <div class="text-muted small">Cobros, caja y gastos con fecha igual o anterior no se pueden crear, cambiar ni borrar.</div>
      } @else {
        <div class="h2 mb-0" data-test="closed-through">Ningún periodo cerrado</div>
      }
    </div></div>

    <div class="card mb-3"><div class="card-body">
      <div class="btn-group mb-3" role="group">
        <button type="button" class="btn" [class.btn-primary]="mode() === 'CLOSE'" [class.btn-outline-primary]="mode() !== 'CLOSE'" (click)="setMode('CLOSE')" data-test="mode-close">Cerrar mes</button>
        <button type="button" class="btn" [class.btn-danger]="mode() === 'REOPEN'" [class.btn-outline-danger]="mode() !== 'REOPEN'"
                [disabled]="!closedThrough()" (click)="setMode('REOPEN')" data-test="mode-reopen">Reabrir</button>
      </div>

      @if (mode() === 'CLOSE') {
        @if (closeOptions().length === 0) {
          <div class="text-muted" data-test="nothing-to-close">No hay meses completos pendientes de cerrar.</div>
        } @else {
          <div class="row g-2">
            <div class="col-12 col-md-5">
              <label class="form-label">Cerrar hasta el final de</label>
              <select class="form-select" [ngModel]="target()" (ngModelChange)="target.set($event)" data-test="target">
                <option value="">Elige un mes…</option>
                @for (o of closeOptions(); track o.value) { <option [value]="o.value">{{ o.label }}</option> }
              </select>
            </div>
            <div class="col-12 col-md-7">
              <label class="form-label">Nota (opcional)</label>
              <input type="text" class="form-control" maxlength="300" [ngModel]="reason()" (ngModelChange)="reason.set($event)" data-test="reason">
            </div>
          </div>
        }
      } @else {
        <div class="alert alert-warning py-2">Reabrir permite modificar meses ya cerrados. Haz tu corrección y vuelve a cerrar el mes.</div>
        <div class="row g-2">
          <div class="col-12 col-md-5">
            <label class="form-label">Reabrir desde (queda cerrado hasta)</label>
            <select class="form-select" [ngModel]="target()" (ngModelChange)="target.set($event)" data-test="target">
              <option value="">Elige…</option>
              @for (o of reopenOptions(); track o.value) { <option [value]="o.value">{{ o.label }}</option> }
              <option value="NONE">Abrir todo (ningún periodo cerrado)</option>
            </select>
          </div>
          <div class="col-12 col-md-7">
            <label class="form-label">Motivo (obligatorio, mínimo 5 caracteres)</label>
            <input type="text" class="form-control" maxlength="300" [ngModel]="reason()" (ngModelChange)="reason.set($event)" data-test="reason">
          </div>
        </div>
      }

      @if (formError()) { <div class="text-danger small mt-2" data-test="form-error">{{ formError() }}</div> }

      @if (confirming()) {
        <div class="alert alert-info mt-3" data-test="confirm">
          <div class="mb-2">{{ confirmText() }}</div>
          <button class="btn btn-primary me-2" [disabled]="saving()" (click)="confirm()" data-test="confirm-yes">{{ saving() ? 'Guardando…' : 'Confirmar' }}</button>
          <button class="btn btn-outline-secondary" [disabled]="saving()" (click)="confirming.set(false)" data-test="confirm-no">Cancelar</button>
        </div>
      } @else if (mode() === 'REOPEN' || closeOptions().length > 0) {
        <div class="mt-3"><button class="btn" [class.btn-primary]="mode() === 'CLOSE'" [class.btn-danger]="mode() === 'REOPEN'" (click)="review()" data-test="review">
          {{ mode() === 'CLOSE' ? 'Cerrar periodo' : 'Reabrir periodo' }}</button></div>
      }
      @if (notice()) { <div class="text-success small mt-2" data-test="notice">{{ notice() }}</div> }
    </div></div>

    <div class="card"><div class="table-responsive">
      <table class="table table-vcenter card-table" data-test="history">
        <thead><tr><th>Fecha</th><th>Acción</th><th>Cerrado hasta</th><th>Antes</th><th>Usuario</th><th>Motivo</th></tr></thead>
        <tbody>
          @for (e of entries(); track e.id) {
            <tr>
              <td class="text-nowrap">{{ stamp(e) }}</td>
              <td><span class="badge" [class.bg-green-lt]="e.action === 'CLOSE'" [class.bg-red-lt]="e.action === 'REOPEN'">{{ actionLabel(e.action) }}</span></td>
              <td>{{ e.closed_through ? day(e.closed_through) : 'Todo abierto' }}</td>
              <td class="text-muted">{{ e.previous_closed_through ? day(e.previous_closed_through) : '—' }}</td>
              <td>{{ e.actor_email }} <span class="text-muted small">({{ e.actor_role }})</span></td>
              <td>{{ e.reason || '—' }}</td>
            </tr>
          } @empty { <tr><td colspan="6" class="text-center text-muted py-4">Aún no hay cierres ni reaperturas.</td></tr> }
        </tbody>
      </table>
    </div></div>
  }
</div>`,
})
export class PeriodCloseComponent implements OnInit {
  private service = inject(PeriodCloseService);
  private tenant = inject(TenantService);

  readonly state = signal<State>('loading');
  readonly errorMessage = signal('');
  readonly entries = signal<PeriodCloseEntry[]>([]);
  readonly mode = signal<Mode>('CLOSE');
  readonly target = signal('');
  readonly reason = signal('');
  readonly formError = signal('');
  readonly notice = signal('');
  readonly confirming = signal(false);
  readonly saving = signal(false);
  readonly maxReason = MAX_REASON;

  readonly companyId = computed(() => this.tenant.activeTenantId());
  readonly companyName = computed(() => this.tenant.activeTenant()?.company_name || 'Empresa');
  readonly closedThrough = computed(() => currentClosedThrough(this.entries()));
  readonly closeOptions = computed(() => closeChoices(this.closedThrough()));
  readonly reopenOptions = computed(() => reopenChoices(this.closedThrough()));

  readonly confirmText = computed(() => {
    const t = this.target() === 'NONE' ? null : this.target();
    const who = `${this.companyName()} (id ${this.companyId()})`;
    return this.mode() === 'CLOSE'
      ? `Vas a cerrar ${who} hasta el ${this.day(t ?? '')}. Nadie podrá crear, cambiar ni borrar cobros, caja o gastos de esas fechas.`
      : `Vas a reabrir ${who}: ${t ? `quedará cerrado hasta el ${this.day(t)}` : 'quedará todo abierto'}. Se registra tu usuario y el motivo.`;
  });

  ngOnInit(): void { void this.reload(); }

  async reload(): Promise<void> {
    this.state.set('loading');
    try {
      const res = await this.service.load();
      if (res.status === 'ok') { this.entries.set(res.entries); this.state.set('ok'); }
      else { this.entries.set([]); this.state.set(res.status); }
    } catch (e: any) {
      this.entries.set([]);
      this.errorMessage.set(String(e?.message ?? ''));
      this.state.set('error');
    }
  }

  setMode(m: Mode): void {
    this.mode.set(m); this.target.set(''); this.reason.set(''); this.formError.set(''); this.confirming.set(false); this.notice.set('');
  }

  /** Validate on screen (mirror of the database rules), then ask for an explicit confirmation. */
  review(): void {
    this.notice.set('');
    const target = this.target() === 'NONE' ? null : (this.target() || null);
    if (this.mode() === 'REOPEN' && !this.target()) { this.formError.set('Elige hasta qué mes quedará cerrado.'); return; }
    const v = validateRequest(this.mode(), target, this.reason(), this.closedThrough());
    if (!v.ok) { this.formError.set(v.message); return; }
    this.formError.set('');
    this.confirming.set(true);
  }

  async confirm(): Promise<void> {
    if (this.saving()) return;
    const target = this.target() === 'NONE' ? null : (this.target() || null);
    const v = validateRequest(this.mode(), target, this.reason(), this.closedThrough());
    if (!v.ok) { this.formError.set(v.message); this.confirming.set(false); return; }
    this.saving.set(true);
    try {
      const res = await this.service.submit(v.request);
      if (res.status === 'done') {
        const mode = this.mode();
        this.setMode(mode);
        this.notice.set(mode === 'CLOSE' ? 'Periodo cerrado.' : 'Periodo reabierto.');
        await this.reload();
        return;
      }
      this.confirming.set(false);
      this.formError.set(res.status === 'unavailable' ? 'El cierre de periodos aún no está habilitado en el servidor.' : res.message);
      if (res.status === 'refused' && /^PERIOD_NOT_(FORWARD|BACKWARD)|PERIOD_NOTHING_CLOSED/.test(res.code ?? '')) await this.reload();
    } catch {
      this.confirming.set(false);
      this.formError.set(closeErrorMessage(undefined, 'No se pudo guardar el cambio de periodo.'));
    } finally {
      this.saving.set(false);
    }
  }

  day(iso: string): string { const d = plainDate(iso); return d ? formatDay(d) : ''; }
  actionLabel(a: string): string { return actionText(a); }
  stamp(e: PeriodCloseEntry): string {
    const d = new Date(String(e.created_at).replace(' ', 'T'));
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'short', timeStyle: 'short' });
  }
}
