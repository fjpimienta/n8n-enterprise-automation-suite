import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '@env/environment';
import { AdminService } from '@features/admin/services/admin.service';
import { lastValueFrom } from 'rxjs';
import { assertWritten, throwIfGatewayError } from '../logic/gateway-error';
import { ACCOUNTING_START, plainDay, todayInMexico } from '../logic/cash-ledger';

export type CollectionMethod = 'cash' | 'transfer' | 'credit_card';
export type TransferType = 'TRANSFER_CASH_TO_BANK' | 'TRANSFER_BANK_TO_CASH';

/**
 * Normalizes a gateway error payload (HTTP 200 + error:true) to a code. v5 answers a model whose
 * operations were disabled (H010_rollback sets allowed_ops = '{}') with 403 "Operación no permitida",
 * without a code: that also means "not served", so the app falls back to the phase 1 rule.
 */
export function gatewayErrorCode(res: any): string | undefined {
  if (res?.code) return String(res.code);
  if (res?.status === 403 && /^Operaci[oó]n no permitida/i.test(String(res?.message ?? ''))) return 'MODEL_NOT_ALLOWED';
  return undefined;
}

/** True when the gateway says the model is not served (H010 / n8n allowlist not applied yet). */
export function isModelUnavailable(error: unknown): boolean {
  if (error instanceof HttpErrorResponse) {
    return error.status === 404 || gatewayErrorCode(error.error) === 'MODEL_NOT_ALLOWED';
  }
  return gatewayErrorCode(error) === 'MODEL_NOT_ALLOWED';
}

/** Only the three methods the database accepts; anything else is stored as cash (the old default). */
export function normalizeMethod(method: unknown): CollectionMethod {
  const m = String(method ?? '').trim().toLowerCase();
  return m === 'transfer' || m === 'credit_card' ? m : 'cash';
}

/**
 * Writes to the phase 2 ledger (hotel_booking_payments, hotel_cash_movements) through the
 * v5 gateway. The company is never sent as a control: the gateway takes it from the token.
 *
 * Order rule: the payment row is written FIRST, then hotel_bookings.amount_paid. If the second
 * write fails the difference shows in the drift warning (vw_booking_payment_drift).
 */
@Injectable({ providedIn: 'root' })
export class PaymentLedgerService {
  private http = inject(HttpClient);
  private adminService = inject(AdminService);
  private apiUrl = environment.apiUrl_crud;

  /**
   * Records one collection (negative amount = refund) dated `paidAt` (`YYYY-MM-DD`, Mexico City) or today.
   * A malformed or future `paidAt` falls back to today; who may backdate is decided by the caller (ADMIN only).
   * Resolves 'unavailable' when the ledger is not deployed yet, so the app keeps working
   * with the phase 1 rule until database and n8n are updated.
   */
  async recordPayment(p: { bookingId: number | string; amount: number; method: unknown; paidAt?: string }): Promise<'recorded' | 'unavailable'> {
    const amount = Math.round((Number(p.amount) || 0) * 100) / 100;
    if (!amount) return 'recorded'; // nothing was collected
    const today = todayInMexico();
    const paidAt = typeof p.paidAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.paidAt) && p.paidAt <= today ? p.paidAt : today;
    try {
      const res: any = await lastValueFrom(this.http.post(`${this.apiUrl}/hotel_booking_payments`, {
        operation: 'insert',
        fields: {
          booking_id: Number(p.bookingId),
          paid_at: paidAt,
          amount,
          method: normalizeMethod(p.method)
        }
      }, { headers: this.adminService.getAuthHeaders() }));
      if (res?.error) {
        if (gatewayErrorCode(res) === 'MODEL_NOT_ALLOWED') return 'unavailable';
        throwIfGatewayError(res, 'No se pudo registrar el cobro.');
      }
      // A failed gateway run answers 200 with no body: the payment was not saved, so amount_paid must not move.
      assertWritten(res, 'No se pudo registrar el cobro.');
      return 'recorded';
    } catch (error) {
      if (isModelUnavailable(error)) return 'unavailable';
      throw error;
    }
  }

  /** Cash deposit to the bank or bank withdrawal to cash. Neither is income nor expense. */
  async registerCashMovement(m: { type: TransferType; date: string; amount: number; note?: string }): Promise<void> {
    const amount = Math.round((Number(m.amount) || 0) * 100) / 100;
    if (!(amount > 0)) throw new Error('El monto debe ser mayor a $0.');
    const date = plainDay(m.date);
    if (!date) throw new Error('Fecha inválida.');
    if (date > todayInMexico()) throw new Error('La fecha no puede ser futura.');
    if (date < ACCOUNTING_START) throw new Error(`La fecha no puede ser anterior a ${ACCOUNTING_START}.`);
    if (m.type !== 'TRANSFER_CASH_TO_BANK' && m.type !== 'TRANSFER_BANK_TO_CASH') throw new Error('Tipo de movimiento inválido.');

    const res: any = await lastValueFrom(this.http.post(`${this.apiUrl}/hotel_cash_movements`, {
      operation: 'insert',
      fields: {
        movement_date: date,
        type: m.type,
        amount,
        note: (m.note ?? '').trim() || null
      }
    }, { headers: this.adminService.getAuthHeaders() }));
    // Postgres errors reach the browser as HTTP 200 with error: true.
    throwIfGatewayError(res, 'No se pudo registrar el movimiento.');
  }
}
