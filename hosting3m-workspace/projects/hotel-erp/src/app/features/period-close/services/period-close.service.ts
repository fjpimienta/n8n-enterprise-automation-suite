import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '@env/environment';
import { AdminService } from '@features/admin/services/admin.service';
import { gatewayErrorCode, isModelUnavailable } from '@features/finance/services/payment-ledger.service';
import { TenantService } from 'core-auth';
import { lastValueFrom } from 'rxjs';
import { belongsToCompany, closeErrorMessage, CloseRequest, PeriodCloseEntry, realEntries } from '../logic/period-close';

export type PeriodLoadResult =
  | { status: 'ok'; entries: PeriodCloseEntry[] }
  | { status: 'no_tenant' }         // no verified active company: fail closed, nothing is read
  | { status: 'unavailable' }       // H014 or the gateway allowlist is not deployed yet
  | { status: 'forbidden' }         // not ADMIN (the gateway answers 403)
  | { status: 'mixed_companies' };  // the answer does not match the active company

export type PeriodSubmitResult = { status: 'done' } | { status: 'refused'; code?: string; message: string } | { status: 'unavailable' };

/**
 * Close/reopen history of the hotel periods (hotel_period_closes, H014) through the v5 gateway.
 * The company is NEVER sent: the gateway takes it from the verified token, and so do the actor and role
 * (hotel_set_actor). The screen only sends action, closed_through and reason.
 */
@Injectable({ providedIn: 'root' })
export class PeriodCloseService {
  private http = inject(HttpClient);
  private adminService = inject(AdminService);
  private tenant = inject(TenantService);
  private apiUrl = environment.apiUrl_crud;

  async load(limit = 200): Promise<PeriodLoadResult> {
    const company = this.tenant.activeTenantId();
    if (!company) return { status: 'no_tenant' };
    try {
      const res: any = await lastValueFrom(this.http.post(`${this.apiUrl}/hotel_period_closes`, {
        operation: 'getall',
        sort_by: 'id',
        limit,
      }, { headers: this.adminService.getAuthHeaders() }));
      if (res?.error) {
        if (gatewayErrorCode(res) === 'MODEL_NOT_ALLOWED') return { status: 'unavailable' };
        if (res.status === 403) return { status: 'forbidden' };
        throw new Error(res.message || 'Fallo DB: leer cierres de periodo');
      }
      const entries = realEntries(res?.data);
      if (!belongsToCompany(entries, company)) return { status: 'mixed_companies' };
      return { status: 'ok', entries };
    } catch (error) {
      if (isModelUnavailable(error)) return { status: 'unavailable' };
      if (error instanceof HttpErrorResponse && error.status === 403) return { status: 'forbidden' };
      throw error;
    }
  }

  /** Appends one CLOSE or REOPEN row. Postgres refusals arrive as HTTP 200 with `error: true` and a stable code. */
  async submit(req: CloseRequest): Promise<PeriodSubmitResult> {
    if (!this.tenant.activeTenantId()) return { status: 'refused', message: 'No hay empresa activa verificada. Vuelve a iniciar sesión.' };
    try {
      const res: any = await lastValueFrom(this.http.post(`${this.apiUrl}/hotel_period_closes`, {
        operation: 'insert',
        fields: { action: req.action, closed_through: req.closed_through, reason: req.reason },
      }, { headers: this.adminService.getAuthHeaders() }));
      if (res?.error) {
        const code = gatewayErrorCode(res);
        if (code === 'MODEL_NOT_ALLOWED') return { status: 'unavailable' };
        return { status: 'refused', code, message: closeErrorMessage(code, 'No se pudo guardar el cambio de periodo.') };
      }
      return { status: 'done' };
    } catch (error) {
      if (isModelUnavailable(error)) return { status: 'unavailable' };
      if (error instanceof HttpErrorResponse && error.status === 403) {
        return { status: 'refused', code: 'PERIOD_ADMIN_ONLY', message: closeErrorMessage('PERIOD_ADMIN_ONLY', '') };
      }
      throw error;
    }
  }
}
