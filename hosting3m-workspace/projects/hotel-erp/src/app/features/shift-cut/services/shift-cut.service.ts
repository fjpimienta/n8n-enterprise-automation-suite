import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '@env/environment';
import { AdminService } from '@features/admin/services/admin.service';
import { assertWritten, gatewayMessage } from '@features/finance/logic/gateway-error';
import { gatewayErrorCode, isModelUnavailable } from '@features/finance/services/payment-ledger.service';
import { TenantService } from 'core-auth';
import { lastValueFrom } from 'rxjs';
import { CutRequest, OpenShift, readCuts, readOpenShift, ShiftCut } from '../logic/shift-cut';

export type ShiftLoadResult =
  | { status: 'ok'; shift: OpenShift; cuts: ShiftCut[] }
  | { status: 'no_tenant' }         // no verified active company: fail closed, nothing is read
  | { status: 'unavailable' }       // H017 or the gateway allowlist is not deployed yet
  | { status: 'mixed_companies' };  // the answer does not match the active company

export type ShiftSaveResult = { status: 'done' } | { status: 'changed' | 'refused'; message: string };

const SAVE_FAILED = 'No se pudo guardar el corte. Revisa en el historial si quedó registrado antes de intentar de nuevo.';

/**
 * Shift cash cuts (hotel_shift_cuts, H017) through the v5 gateway. The company, the user and every computed amount come from
 * the server; the screen sends what was counted, what is withdrawn, the note and the amounts it was showing.
 */
@Injectable({ providedIn: 'root' })
export class ShiftCutService {
  private http = inject(HttpClient);
  private adminService = inject(AdminService);
  private tenant = inject(TenantService);
  private apiUrl = environment.apiUrl_crud;

  private post(model: string, body: object): Promise<any> {
    return lastValueFrom(this.http.post(`${this.apiUrl}/${model}`, body, { headers: this.adminService.getAuthHeaders() }));
  }

  async load(limit = 30): Promise<ShiftLoadResult> {
    const company = Number(this.tenant.activeTenantId());
    if (!company) return { status: 'no_tenant' };
    try {
      const answers = await Promise.all([
        this.post('hotel_shift_open', { operation: 'getall', limit: 1 }),
        this.post('hotel_shift_cuts', { operation: 'getall', sort_by: 'id', limit }),
      ]);
      if (answers.some(a => gatewayErrorCode(a) === 'MODEL_NOT_ALLOWED')) return { status: 'unavailable' };
      answers.forEach(a => assertWritten(a, 'No se pudo leer el corte de caja.'));
      const shift = readOpenShift(answers[0].data, company);
      const cuts = readCuts(answers[1].data, company);
      return shift && cuts ? { status: 'ok', shift, cuts } : { status: 'mixed_companies' };
    } catch (error) {
      if (isModelUnavailable(error)) return { status: 'unavailable' };
      throw error;
    }
  }

  async save(request: CutRequest): Promise<ShiftSaveResult> {
    if (!this.tenant.activeTenantId()) return { status: 'refused', message: 'No hay empresa activa verificada. Vuelve a iniciar sesión.' };
    try {
      const res = await this.post('hotel_shift_cuts', { operation: 'insert', fields: request });
      if (!res || res.error) {
        const { message, code } = gatewayMessage(res, SAVE_FAILED);
        return { status: code === 'SHIFT_CHANGED' ? 'changed' : 'refused', message };
      }
      return { status: 'done' };
    } catch (error) {
      const forbidden = error instanceof HttpErrorResponse && error.status === 403;
      return { status: 'refused', message: forbidden ? 'Tu usuario no puede hacer cortes de caja.' : SAVE_FAILED };
    }
  }
}
