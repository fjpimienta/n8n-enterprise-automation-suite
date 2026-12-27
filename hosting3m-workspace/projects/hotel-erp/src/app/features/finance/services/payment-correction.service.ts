import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '@env/environment';
import { AdminService } from '@features/admin/services/admin.service';
import { TenantService } from 'core-auth';
import { lastValueFrom } from 'rxjs';
import { GatewayError, assertWritten, readRows } from '../logic/gateway-error';
import { CorrectionSource, CorrectionValue, correctionSource } from '../logic/payment-correction';

/** Reads and writes of the payment correction (H018) through the v5 gateway. The company always comes from the verified token. */
@Injectable({ providedIn: 'root' })
export class PaymentCorrectionService {
  private http = inject(HttpClient);
  private adminService = inject(AdminService);
  private tenantService = inject(TenantService);
  private apiUrl = environment.apiUrl_crud;

  /** Fresh booking and cash records for a correction. Refuses rows of another company or another booking (fail-closed). */
  async loadCorrectionSource(bookingId: number): Promise<{ booking: any; payments: any[]; source: CorrectionSource }> {
    const company = Number(this.tenantService.activeTenantId());
    if (!(company > 0)) throw new GatewayError('No hay empresa activa verificada. Vuelve a iniciar sesión.');
    const failed = 'No se pudo leer la reserva y sus cobros. Intenta de nuevo.';
    const headers = { headers: this.adminService.getAuthHeaders() };
    const post = (model: string, body: object) => lastValueFrom(this.http.post<any>(`${this.apiUrl}/${model}`, body, headers));
    const [bookingRes, paymentsRes, corrections] = await Promise.all([
      post('hotel_bookings', { operation: 'getone', id: bookingId }),
      post('hotel_booking_payments', { operation: 'getall', filters: { booking_id: bookingId }, sort_by: 'id' }),
      post('hotel_payment_method_corrections', { operation: 'getall', sort_by: 'id' })
    ]);
    assertWritten(bookingRes, failed);
    const booking = Array.isArray(bookingRes.data) ? bookingRes.data[0] : bookingRes.data;
    const payments = readRows(paymentsRes, failed);
    if (!booking || Number(booking.id) !== bookingId || Number(booking.id_company) !== company
      || payments.some(p => Number(p.booking_id) !== bookingId || Number(p.id_company) !== company)) throw new GatewayError(failed);
    return { booking, payments, source: correctionSource(booking, payments, readRows(corrections, failed)) };
  }

  /**
   * Corrects what a booking has paid (H018): one request, one transaction. The amount is never sent: the database computes it, checks
   * the ADMIN role again and updates the booking. An answer without the corrected total means the server did not apply the correction.
   */
  async correctPayment(v: CorrectionValue): Promise<void> {
    const failed = 'No se pudo guardar la corrección. Actualiza la pantalla y revisa la reserva antes de intentar de nuevo.';
    const res: any = await lastValueFrom(this.http.post(`${this.apiUrl}/hotel_booking_payments`, {
      operation: 'insert',
      fields: { booking_id: v.bookingId, paid_at: v.paidAt, method: v.method, reason: v.reason, corrected_total: v.correctedTotal }
    }, { headers: this.adminService.getAuthHeaders() }));
    if (res?.error && res.code === 'DB_ERROR') throw new GatewayError(failed, res.code);
    assertWritten(res, failed);
    const row = Array.isArray(res.data) ? res.data[0] : res.data;
    if (row?.corrected_total === undefined || row.corrected_total === null || Number(row.corrected_total) !== v.correctedTotal) throw new GatewayError(failed);
  }
}
