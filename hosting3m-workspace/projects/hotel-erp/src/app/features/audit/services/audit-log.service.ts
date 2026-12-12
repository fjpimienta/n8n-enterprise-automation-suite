import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '@env/environment';
import { AdminService } from '@features/admin/services/admin.service';
import { gatewayErrorCode, isModelUnavailable } from '@features/finance/services/payment-ledger.service';
import { lastValueFrom } from 'rxjs';
import { AuditEntry, AuditFilters, realEntries, serverWindow, singleCompanyOrNull } from '../logic/audit-log';

export type AuditLoadResult =
  | { status: 'ok'; entries: AuditEntry[] }
  | { status: 'unavailable' }   // the audit model is not deployed yet (H013 and the gateway)
  | { status: 'forbidden' }     // not ADMIN (the gateway answers 403)
  | { status: 'mixed_companies' };

/**
 * Read-only access to hotel_audit_log (H013) through the v5 gateway. The model has no write operation and the
 * company is never sent: the gateway takes it from the verified token.
 */
@Injectable({ providedIn: 'root' })
export class AuditLogService {
  private http = inject(HttpClient);
  private adminService = inject(AdminService);
  private apiUrl = environment.apiUrl_crud;

  async load(f: AuditFilters, limit = 1500): Promise<AuditLoadResult> {
    const filters: Record<string, unknown> = {};
    if (f.table) filters['table_name'] = f.table;
    const win = serverWindow(f);
    if (win._gte || win._lte) filters['occurred_at'] = win;
    try {
      const res: any = await lastValueFrom(this.http.post(`${this.apiUrl}/hotel_audit_log`, {
        operation: 'getall',
        filters,
        sort_by: 'occurred_at', // the table has no created_at, which is the gateway default sort
        limit,
      }, { headers: this.adminService.getAuthHeaders() }));
      if (res?.error) {
        if (gatewayErrorCode(res) === 'MODEL_NOT_ALLOWED') return { status: 'unavailable' };
        if (res.status === 403) return { status: 'forbidden' };
        throw new Error(res.message || 'Fallo DB: leer bitácora');
      }
      const entries = realEntries(res?.data);
      if (!singleCompanyOrNull(entries)) return { status: 'mixed_companies' };
      return { status: 'ok', entries };
    } catch (error) {
      if (isModelUnavailable(error)) return { status: 'unavailable' };
      if (error instanceof HttpErrorResponse && error.status === 403) return { status: 'forbidden' };
      throw error;
    }
  }
}
