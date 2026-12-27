import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '@features/admin/services/admin.service';
import { TenantService } from 'core-auth';
import { PaymentCorrectionService } from './payment-correction.service';

const VALUE = { bookingId: 7, correctedTotal: 0, method: 'transfer' as const, paidAt: '2026-12-27', reason: 'marcada por error' };

describe('PaymentCorrectionService', () => {
  let service: PaymentCorrectionService;
  let http: HttpTestingController;
  let company: number | null;

  beforeEach(() => {
    company = 1;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } },
        { provide: TenantService, useValue: { activeTenantId: () => company } }
      ]
    });
    service = TestBed.inject(PaymentCorrectionService);
    http = TestBed.inject(HttpTestingController);
  });

  const answer = (booking: object, payments: object[]) => {
    http.expectOne(r => r.url.endsWith('/hotel_bookings')).flush({ error: false, data: booking });
    const req = http.expectOne(r => r.url.endsWith('/hotel_booking_payments'));
    expect(req.request.body).toMatchObject({ operation: 'getall', filters: { booking_id: 7 } });
    req.flush({ error: false, data: payments });
    http.expectOne(r => r.url.endsWith('/hotel_payment_method_corrections')).flush({ error: false, data: [{}] });
  };

  it('reads one booking with its payments', async () => {
    const p = service.loadCorrectionSource(7);
    answer({ id: 7, id_company: 1, total_amount: '100', amount_paid: '100', payment_status: 'paid' }, [{ id: 1, id_company: 1, booking_id: 7, amount: '40', method: 'cash' }]);
    expect((await p).source).toMatchObject({ bookingId: 7, total: 10000, recorded: 4000 });
  });

  it.each([
    ['another company', { id: 7, id_company: 2 }, []],
    ['another booking', { id: 8, id_company: 1 }, []],
    ['a payment of another booking', { id: 7, id_company: 1 }, [{ id: 1, id_company: 1, booking_id: 9, amount: '1' }]],
    ['no booking', {}, []]
  ])('refuses %s', async (_name, booking, payments) => {
    const p = expect(service.loadCorrectionSource(7)).rejects.toThrow('No se pudo leer la reserva');
    answer(booking, payments);
    await p;
  });

  it('refuses to read without an active company', async () => {
    company = null;
    await expect(service.loadCorrectionSource(7)).rejects.toThrow('empresa activa');
    http.expectNone(() => true);
  });

  it('sends the collected total and the reason, never an amount or a company', async () => {
    const p = service.correctPayment(VALUE);
    const req = http.expectOne(r => r.url.endsWith('/hotel_booking_payments'));
    expect(req.request.body).toEqual({ operation: 'insert', fields: { booking_id: 7, paid_at: '2026-12-27', method: 'transfer', reason: 'marcada por error', corrected_total: 0 } });
    req.flush({ error: false, data: { id: 3, amount: '0.00', corrected_total: '0.00' } });
    await p;
  });

  it.each([
    ['an empty body', null, 'No se pudo guardar la corrección'],
    ['a row without the corrected total', { error: false, data: { id: 3, amount: '0' } }, 'No se pudo guardar la corrección'],
    ['a generic database error', { error: true, code: 'DB_ERROR', message: 'No se pudo guardar el cambio.' }, 'revisa la reserva'],
    ['a closed month', { error: true, code: 'PERIOD_CLOSED', closed_through: '2026-11-30' }, 'El periodo hasta 30/11/2026 está cerrado']
  ])('is a failure with %s', async (_name, body, message) => {
    const p = expect(service.correctPayment(VALUE)).rejects.toThrow(message);
    http.expectOne(() => true).flush(body);
    await p;
  });
});
