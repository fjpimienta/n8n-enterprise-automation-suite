import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '@env/environment';
import { AdminService } from '@features/admin/services/admin.service';
import { LedgerSource } from '@features/finance/logic/cash-ledger';
import { GatewayError, throwIfGatewayError } from '@features/finance/logic/gateway-error';
import { gatewayErrorCode, isModelUnavailable } from '@features/finance/services/payment-ledger.service';
import { ReportService } from '@features/finance/services/report.service';
import { TenantService } from 'core-auth';
import { lastValueFrom } from 'rxjs';
import {
  allBelong, CorrectionInput, TransferInput, trackingStartOf, Tracked, validateCorrection, validateOpening, validateTransfer
} from '../logic/reconciliation';

export type ReconciliationLoad =
  | { status: 'ok'; start: string; source: LedgerSource; corrections: any[] }
  | { status: 'no_tenant' | 'unavailable' | 'forbidden' | 'not_configured' | 'mixed_companies' };

const PAGE = 1500;
const MAX_PAGES = 100;
const NOT_SERVED = 'Esta función aún no está habilitada en el servidor.';

/**
 * Bank and cash reconciliation through the v5 gateway. The company, actor and role are NEVER sent: the gateway takes them
 * from the verified token (hotel_set_actor). Writes send only the fields the database accepts for each model; every
 * refusal (HTTP 200 with `error: true`, a 403, a model not served) becomes a GatewayError with a safe Spanish message,
 * never a success. The screen shows that message.
 */
@Injectable({ providedIn: 'root' })
export class ReconciliationService {
  private http = inject(HttpClient);
  private admin = inject(AdminService);
  private tenant = inject(TenantService);
  private report = inject(ReportService);
  private apiUrl = environment.apiUrl_crud;

  /** Reads the tracking start and everything the balances need. Fails closed: any doubt about the company reads nothing more. */
  async load(): Promise<ReconciliationLoad> {
    const company = this.tenant.activeTenantId();
    if (!company) return { status: 'no_tenant' };
    try {
      const trackingRes: any = await this.post('hotel_cash_tracking', { operation: 'getall', limit: 5 });
      if (trackingRes?.error) {
        if (gatewayErrorCode(trackingRes) === 'MODEL_NOT_ALLOWED') return { status: 'unavailable' };
        if (trackingRes.status === 403) return { status: 'forbidden' };
        throw new Error('No se pudo leer el inicio del seguimiento.');
      }
      const tracking = trackingStartOf(trackingRes?.data, company);
      if (tracking.status !== 'ok') return { status: tracking.status };

      const source = await this.report.loadLedgerSource();
      if (!source.payments || !source.cashMovements) return { status: 'unavailable' };
      const corrections = await this.pages('hotel_payment_method_corrections');
      if (corrections === null) return { status: 'unavailable' };
      if (!allBelong(source.payments, company) || !allBelong(source.cashMovements, company) || !allBelong(corrections, company)) return { status: 'mixed_companies' };
      return { status: 'ok', start: tracking.start, source, corrections };
    } catch (error) {
      if (isModelUnavailable(error)) return { status: 'unavailable' };
      if (error instanceof HttpErrorResponse && error.status === 403) return { status: 'forbidden' };
      throw error;
    }
  }

  /** One OPENING row per account that has none, dated exactly on the tracking start. Corrections are made with an ADJUSTMENT. */
  async saveOpening(input: { bank: unknown; cash: unknown }, missing: readonly Tracked[], start: string): Promise<Tracked[]> {
    this.requireTenant();
    const v = validateOpening(input, missing);
    if (!v.ok) throw new GatewayError(v.message);
    const saved: Tracked[] = [];
    for (const account of missing) {
      await this.write('hotel_cash_movements', { movement_date: start, type: 'OPENING', account, amount: v.value[account], note: null }, 'No se pudo guardar el saldo inicial.');
      saved.push(account);
    }
    return saved;
  }

  /** Cash deposit to the bank, or withdrawal from the bank to cash. Neither is income nor expense. */
  async registerTransfer(input: TransferInput, start: string): Promise<void> {
    this.requireTenant();
    const v = validateTransfer(input, start);
    if (!v.ok) throw new GatewayError(v.message);
    await this.write('hotel_cash_movements', { movement_date: v.value.date, type: v.value.type, amount: v.value.amount, note: v.value.note }, 'No se pudo registrar el movimiento.');
  }

  /**
   * Corrects the payment method of one payment (append-only, audited, ADMIN only, refused in a closed period).
   * The database computes the previous method, the actor and the date; the screen sends only payment, new method and reason.
   */
  async correctPaymentMethod(input: CorrectionInput, currentMethod: string): Promise<void> {
    this.requireTenant();
    const v = validateCorrection(input, currentMethod);
    if (!v.ok) throw new GatewayError(v.message);
    await this.write('hotel_payment_method_corrections', { payment_id: v.value.paymentId, new_method: v.value.newMethod, reason: v.value.reason }, 'No se pudo corregir el método de pago.');
  }

  private requireTenant(): void {
    if (!this.tenant.activeTenantId()) throw new GatewayError('No hay empresa activa verificada. Vuelve a iniciar sesión.');
  }

  private post(model: string, body: unknown): Promise<unknown> {
    return lastValueFrom(this.http.post(`${this.apiUrl}/${model}`, body, { headers: this.admin.getAuthHeaders() }));
  }

  /** Insert. Never throws a success for a refusal. */
  private async write(model: string, fields: Record<string, unknown>, fallback: string): Promise<void> {
    try {
      const res: any = await this.post(model, { operation: 'insert', fields });
      if (res?.error && (gatewayErrorCode(res) === 'MODEL_NOT_ALLOWED' || res.status === 403)) {
        throw new GatewayError(res.status === 403 && gatewayErrorCode(res) !== 'MODEL_NOT_ALLOWED' ? 'Solo el administrador puede hacer esto.' : NOT_SERVED);
      }
      throwIfGatewayError(res, fallback);
    } catch (error) {
      if (error instanceof GatewayError) throw error;
      if (error instanceof HttpErrorResponse && error.status === 403) throw new GatewayError('Solo el administrador puede hacer esto.');
      if (isModelUnavailable(error)) throw new GatewayError(NOT_SERVED);
      throw error;
    }
  }

  /** Every row of a model, page by page. `null` when the model is not served. A failed page throws (a partial list gives a wrong balance). */
  private async pages(model: string): Promise<any[] | null> {
    const rows: any[] = [];
    const seen = new Set<string>();
    try {
      for (let page = 0; page < MAX_PAGES; page++) {
        const res: any = await this.post(model, { operation: 'getall', limit: PAGE, offset: page * PAGE, sort_by: 'id' });
        if (res?.error === true) {
          if (gatewayErrorCode(res) === 'MODEL_NOT_ALLOWED') return null;
          throw new Error(`Error cargando ${model}.`);
        }
        const valid = (Array.isArray(res?.data) ? res.data : []).filter((r: any) => r && r.id != null);
        let added = 0;
        for (const r of valid) { const k = String(r.id); if (!seen.has(k)) { seen.add(k); rows.push(r); added++; } }
        if (valid.length < PAGE || added === 0) return rows;
      }
    } catch (error) {
      if (isModelUnavailable(error)) return null;
      throw error;
    }
    throw new Error(`Demasiadas páginas en ${model}.`);
  }
}
