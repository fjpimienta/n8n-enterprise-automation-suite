import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AdminService } from '@features/admin/services/admin.service';
import { normalizeMethod, PaymentLedgerService } from './payment-ledger.service';

describe('PaymentLedgerService', () => {
  let service: PaymentLedgerService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } },
      ],
    });
    service = TestBed.inject(PaymentLedgerService);
    http = TestBed.inject(HttpTestingController);
  });

  it('normalizes unknown methods to cash', () => {
    expect(normalizeMethod('Transfer ')).toBe('transfer');
    expect(normalizeMethod('credit_card')).toBe('credit_card');
    expect(normalizeMethod(null)).toBe('cash');
    expect(normalizeMethod('bitcoin')).toBe('cash');
  });

  it('records a payment without sending a company id', async () => {
    const p = service.recordPayment({ bookingId: '5', amount: 100.456, method: 'transfer' });
    await Promise.resolve();
    const req = http.expectOne(r => r.url.endsWith('/hotel_booking_payments'));
    expect(req.request.body.operation).toBe('insert');
    expect(req.request.body.fields).toEqual(expect.objectContaining({ booking_id: 5, amount: 100.46, method: 'transfer' }));
    expect('id_company' in req.request.body.fields).toBe(false);
    expect('created_by' in req.request.body.fields).toBe(false);
    req.flush({ data: [{ id: 1 }] });
    expect(await p).toBe('recorded');
  });

  it('rejects when the gateway answers with an empty body (failed run)', async () => {
    const p = service.recordPayment({ bookingId: 5, amount: 100, method: 'cash' });
    const assertion = expect(p).rejects.toThrow('No se pudo registrar el cobro.');
    await Promise.resolve();
    http.expectOne(() => true).flush(null);
    await assertion;
  });

  it('does nothing for a zero amount', async () => {
    expect(await service.recordPayment({ bookingId: 1, amount: 0, method: 'cash' })).toBe('recorded');
    http.expectNone(() => true);
  });

  it('reports "unavailable" when the model is not served (HTTP 404 or MODEL_NOT_ALLOWED)', async () => {
    const p1 = service.recordPayment({ bookingId: 1, amount: 5, method: 'cash' });
    await Promise.resolve();
    http.expectOne(() => true).flush({ error: true, code: 'MODEL_NOT_ALLOWED' });
    expect(await p1).toBe('unavailable');
    const p2 = service.recordPayment({ bookingId: 1, amount: 5, method: 'cash' });
    await Promise.resolve();
    http.expectOne(() => true).flush({ code: 'MODEL_NOT_ALLOWED' }, { status: 404, statusText: 'Not Found' });
    expect(await p2).toBe('unavailable');
  });

  it('treats the 403 "Operación no permitida" of a rolled-back model as unavailable', async () => {
    const p = service.recordPayment({ bookingId: 1, amount: 5, method: 'cash' });
    await Promise.resolve();
    http.expectOne(() => true).flush({ error: true, status: 403, message: 'Operación no permitida para este modelo.' });
    expect(await p).toBe('unavailable');
  });

  it('throws other gateway errors (HTTP 200 + error:true)', async () => {
    const p = service.recordPayment({ bookingId: 1, amount: 5, method: 'cash' });
    const assertion = expect(p).rejects.toThrow('boom');
    await Promise.resolve();
    http.expectOne(() => true).flush({ error: true, message: 'boom' });
    await assertion;
  });

  it('validates a cash movement before sending it', async () => {
    await expect(service.registerCashMovement({ type: 'TRANSFER_CASH_TO_BANK', date: '2026-03-01', amount: 0 })).rejects.toThrow();
    await expect(service.registerCashMovement({ type: 'TRANSFER_CASH_TO_BANK', date: '2999-01-01', amount: 5 })).rejects.toThrow('futura');
    await expect(service.registerCashMovement({ type: 'TRANSFER_CASH_TO_BANK', date: '2025-12-31', amount: 5 })).rejects.toThrow('anterior');
    await expect(service.registerCashMovement({ type: 'ADJUSTMENT' as any, date: '2026-03-01', amount: 5 })).rejects.toThrow();
    http.expectNone(() => true);
  });

  it('sends a deposit and surfaces an error:true response', async () => {
    const p = service.registerCashMovement({ type: 'TRANSFER_CASH_TO_BANK', date: '2026-03-01', amount: 50, note: ' x ' });
    const assertion = expect(p).rejects.toThrow('nope');
    await Promise.resolve();
    const req = http.expectOne(r => r.url.endsWith('/hotel_cash_movements'));
    expect(req.request.body.fields).toEqual(expect.objectContaining({ type: 'TRANSFER_CASH_TO_BANK', amount: 50, note: 'x', movement_date: '2026-03-01' }));
    req.flush({ error: true, message: 'nope' });
    await assertion;
  });

  it('rejects a collection into a closed period with the Spanish message, not a success', async () => {
    const p = service.recordPayment({ bookingId: 5, amount: 100, method: 'cash' });
    http.expectOne(r => r.url.endsWith('/hotel_booking_payments')).flush({ error: true, code: 'PERIOD_CLOSED', closed_through: '2026-10-31', data: null });
    await expect(p).rejects.toMatchObject({ message: 'El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.' });
  });

  it('rejects a cash movement into a closed period with the Spanish message', async () => {
    const p = service.registerCashMovement({ type: 'TRANSFER_CASH_TO_BANK', date: '2026-10-15', amount: 50 });
    http.expectOne(r => r.url.endsWith('/hotel_cash_movements')).flush({ error: true, code: 'PERIOD_CLOSED', closed_through: '2026-10-31', data: null });
    await expect(p).rejects.toMatchObject({ code: 'PERIOD_CLOSED' });
  });
});
