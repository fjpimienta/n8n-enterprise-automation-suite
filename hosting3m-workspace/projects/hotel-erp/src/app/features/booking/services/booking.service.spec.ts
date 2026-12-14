import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TenantService } from 'core-auth';
import { of } from 'rxjs';

import { BookingService } from './booking.service';
import { AdminService } from '@features/admin/services/admin.service';
import { ReportService } from '@features/finance/services/report.service';
import { PaymentLedgerService } from '@features/finance/services/payment-ledger.service';

describe('BookingService', () => {
  let service: BookingService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AdminService, useValue: {
          getAuthHeaders: () => ({}),
          checkPossibleDuplicate: () => of({ data: [] }),
          generateInternalId: () => 'INT-1',
          generateDummyEmail: () => 'x@example.invalid',
        } },
        { provide: ReportService, useValue: {} },
        { provide: PaymentLedgerService, useValue: { recordPayment: vi.fn(async () => 'recorded') } },
        { provide: TenantService, useValue: { activeTenantId: () => 1 } },
      ],
    });
    service = TestBed.inject(BookingService);
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(window, 'alert').mockImplementation(() => {});
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  // Silent Error Shield: HTTP 200 + error:true must reject (issue #1039).
  const cases: Array<[string, () => Promise<unknown>, string]> = [
    ['updateCleaningStatus', () => service.updateCleaningStatus(1, 'clean'), '/hotel_rooms'],
    ['updateReservation', () => service.updateReservation({ id: 1, amount_paid: 0, total_amount: 10 }), '/hotel_bookings'],
    ['registerPayment', () => service.registerPayment({ id: 1, amount_paid: 0, total_amount: 10, status: 'confirmed' }, 5), '/hotel_bookings'],
    ['cancelReservation', () => service.cancelReservation(1), '/hotel_bookings'],
    ['confirmPendingReservation', () => service.confirmPendingReservation(1), '/hotel_bookings'],
  ];

  for (const [name, call, path] of cases) {
    it(`${name} rejects on HTTP 200 with error:true`, async () => {
      const p = call();
      const assertion = expect(p).rejects.toThrow('boom');
      await Promise.resolve();
      http.expectOne(r => r.url.endsWith(path)).flush({ error: true, message: 'boom' });
      await assertion;
    });
  }

  it('createFutureReservation rejects when the booking insert returns error:true', async () => {
    const tick = () => new Promise(r => setTimeout(r));
    const p = service.createFutureReservation({
      full_name: 'Test Guest', check_in: '2026-12-01', check_out: '2026-12-02',
    }, 7);
    const assertion = expect(p).rejects.toThrow('boom');
    await tick();
    http.expectOne(r => r.url.endsWith('/hotel_bookings')).flush({ data: [] }); // isRoomFree
    await tick();
    http.expectOne(r => r.url.endsWith('/guests') || r.url.endsWith('/hotel_guests')).flush({ data: [{ id: 9 }] });
    await tick();
    http.expectOne(r => r.url.endsWith('/hotel_bookings')).flush({ error: true, message: 'boom' });
    await assertion;
  });

  it('registerPayment resolves on a normal response', async () => {
    const p = service.registerPayment({ id: 1, amount_paid: 0, total_amount: 10, status: 'confirmed' }, 5);
    await Promise.resolve();
    http.expectOne(r => r.url.endsWith('/hotel_bookings')).flush({ data: [{ id: 1 }] });
    await expect(p).resolves.toBeUndefined();
  });

  // Cash ledger (phase 2): the payment row goes first, then amount_paid.
  it('registerPayment writes the payment BEFORE updating amount_paid, with the given method', async () => {
    const ledger = TestBed.inject(PaymentLedgerService) as any;
    const order: string[] = [];
    ledger.recordPayment.mockImplementation(async () => { order.push('payment'); return 'recorded'; });
    const p = service.registerPayment({ id: 7, amount_paid: 0, total_amount: 10, status: 'confirmed', payment_method: 'cash' }, 5, false, 'transfer');
    await Promise.resolve(); await Promise.resolve();
    expect(order).toEqual(['payment']);
    expect(ledger.recordPayment).toHaveBeenCalledWith({ bookingId: 7, amount: 5, method: 'transfer' });
    http.expectOne(r => r.url.endsWith('/hotel_bookings')).flush({ data: [{ id: 7 }] });
    await p;
  });

  it('registerPayment does not touch amount_paid when the payment row fails', async () => {
    const ledger = TestBed.inject(PaymentLedgerService) as any;
    ledger.recordPayment.mockRejectedValueOnce(new Error('ledger down'));
    await expect(service.registerPayment({ id: 7, amount_paid: 0, total_amount: 10, status: 'confirmed' }, 5)).rejects.toThrow('ledger down');
    http.expectNone(r => r.url.endsWith('/hotel_bookings'));
  });

  it('registerPayment defaults the method to the booking method', async () => {
    const ledger = TestBed.inject(PaymentLedgerService) as any;
    const p = service.registerPayment({ id: 8, amount_paid: 0, total_amount: 10, status: 'confirmed', payment_method: 'credit_card' }, 5);
    await Promise.resolve(); await Promise.resolve();
    expect(ledger.recordPayment).toHaveBeenCalledWith({ bookingId: 8, amount: 5, method: 'credit_card' });
    http.expectOne(r => r.url.endsWith('/hotel_bookings')).flush({ data: [{ id: 8 }] });
    await p;
  });

  it('registerPayment compensates the payment row when the booking update fails', async () => {
    const ledger = TestBed.inject(PaymentLedgerService) as any;
    ledger.recordPayment.mockClear();
    const p = service.registerPayment({ id: 9, amount_paid: 0, total_amount: 10, status: 'confirmed', payment_method: 'cash' }, 5);
    const assertion = expect(p).rejects.toThrow('boom');
    await Promise.resolve(); await Promise.resolve();
    http.expectOne(r => r.url.endsWith('/hotel_bookings')).flush({ error: true, message: 'boom' });
    await assertion;
    expect(ledger.recordPayment).toHaveBeenNthCalledWith(1, { bookingId: 9, amount: 5, method: 'cash' });
    expect(ledger.recordPayment).toHaveBeenNthCalledWith(2, { bookingId: 9, amount: -5, method: 'cash' });
  });

  // --- One-step check-out / idempotency (feat/hotel-erp-checkin-checkout) ---
  const room = { id: 5, room_number: '105' } as any;
  const stayRow = (o: Record<string, unknown> = {}) => ({ id: 70, id_company: 1, room_id: 5, status: 'checked_in', total_amount: '1000', amount_paid: '400', ...o });

  /** Answers the next request to `suffix` with operation `op` (waits for the service to send it). */
  const respond = async (suffix: string, op: string, body: any): Promise<any> => {
    for (let i = 0; i < 50; i++) {
      const hit = http.match(r => r.url.endsWith(suffix) && (r.body as any)?.operation === op);
      if (hit.length) { hit[0].flush(body); return hit[0].request.body; }
      await new Promise(r => setTimeout(r));
    }
    throw new Error(`no ${op} request to ${suffix}`);
  };

  it('getActiveBooking returns only the checked_in stay of the company, never the first row', async () => {
    const p = service.getActiveBooking(5);
    await respond('/hotel_bookings', 'getall', { data: [stayRow({ id: 1, status: 'confirmed' }), stayRow({ id: 2, id_company: 9 }), stayRow({ id: 3 })] });
    expect((await p).id).toBe(3);
    const none = service.getActiveBooking(5);
    await respond('/hotel_bookings', 'getall', { data: [stayRow({ id: 1, status: 'checked_out' })] });
    expect(await none).toBeNull();
  });

  it('processCheckout with nothing owed closes the booking and leaves the room dirty', async () => {
    const p = service.processCheckout(room, 70, 'ok', { tvRemote: true, acRemote: true, keys: true });
    await respond('/hotel_bookings', 'getone', { data: [stayRow({ amount_paid: '1000' })] });
    const upd = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    await respond('/hotel_maintenance_tickets', 'getall', { data: [{}] });
    const roomUpd = await respond('/hotel_rooms', 'update', { data: [{ id: 5 }] });
    expect(await p).toEqual({ collected: 0, balanceLeft: 0, alreadyOut: false });
    expect(upd.fields.status).toBe('checked_out');
    expect(roomUpd.fields).toEqual({ status: 'available', cleaning_status: 'dirty' });
  });

  it('processCheckout collects the whole balance first, through the payment ledger', async () => {
    const ledger = TestBed.inject(PaymentLedgerService) as any;
    ledger.recordPayment.mockClear();
    const p = service.processCheckout(room, 70, '', null, { collect: { method: 'credit_card' } });
    await respond('/hotel_bookings', 'getone', { data: [stayRow()] });
    const payUpd = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] }); // registerPayment
    expect(payUpd.fields).toMatchObject({ amount_paid: 1000, payment_status: 'paid' });
    expect(ledger.recordPayment).toHaveBeenCalledWith({ bookingId: 70, amount: 600, method: 'credit_card' });
    const outUpd = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    expect(outUpd.fields.status).toBe('checked_out');
    await respond('/hotel_maintenance_tickets', 'getall', { data: [] });
    await respond('/hotel_rooms', 'update', { data: [{ id: 5 }] });
    expect(await p).toMatchObject({ collected: 600, balanceLeft: 0 });
  });

  it('processCheckout refuses to leave with a balance unless debt was authorised, and writes nothing', async () => {
    const p = service.processCheckout(room, 70, '', null, {});
    const assertion = expect(p).rejects.toThrow(/saldo pendiente/);
    await respond('/hotel_bookings', 'getone', { data: [stayRow()] });
    await assertion;
    http.expectNone(r => (r.body as any)?.operation === 'update');
    // leaveWithDebt without allowDebt (a non-ADMIN caller) is refused too
    const q = service.processCheckout(room, 70, '', null, { leaveWithDebt: true });
    const assertion2 = expect(q).rejects.toThrow(/saldo pendiente/);
    await respond('/hotel_bookings', 'getone', { data: [stayRow()] });
    await assertion2;
  });

  it('processCheckout lets an authorised ADMIN leave with debt and reports it', async () => {
    const p = service.processCheckout(room, 70, '', null, { leaveWithDebt: true, allowDebt: true });
    await respond('/hotel_bookings', 'getone', { data: [stayRow()] });
    const outUpd = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    expect(outUpd.fields.amount_paid).toBeUndefined(); // payment fields untouched: stays pending
    await respond('/hotel_maintenance_tickets', 'getall', { data: [] });
    await respond('/hotel_rooms', 'update', { data: [{ id: 5 }] });
    expect(await p).toMatchObject({ collected: 0, balanceLeft: 600 });
  });

  it('processCheckout retry after a half-done check-out only releases the room', async () => {
    const p = service.processCheckout(room, 70, '', null, {});
    await respond('/hotel_bookings', 'getone', { data: [stayRow({ status: 'checked_out' })] });
    await respond('/hotel_maintenance_tickets', 'getall', { data: [] });
    await respond('/hotel_rooms', 'update', { data: [{ id: 5 }] });
    expect(await p).toMatchObject({ alreadyOut: true });
    http.expectNone(r => r.url.endsWith('/hotel_bookings') && (r.body as any)?.operation === 'update');
  });

  it('processCheckout refuses a second call for the same booking while one is running', async () => {
    const first = service.processCheckout(room, 70, '', null, {});
    await expect(service.processCheckout(room, 70, '', null, {})).rejects.toThrow(/ya se está procesando/);
    const assertion = expect(first).rejects.toThrow();
    await respond('/hotel_bookings', 'getone', { error: true, message: 'x' });
    await assertion;
  });

  it('processCheckout fails closed on another company, another room and a cancelled booking', async () => {
    for (const [row, msg] of [[stayRow({ id_company: 2 }), /empresa activa/], [stayRow({ room_id: 6 }), /no corresponde/], [stayRow({ status: 'cancelled' }), /no está en estancia/]] as const) {
      const p = service.processCheckout(room, 70, '', null, {});
      const assertion = expect(p).rejects.toThrow(msg);
      await respond('/hotel_bookings', 'getone', { data: [row] });
      await assertion;
    }
    http.expectNone(r => (r.body as any)?.operation === 'update');
  });

  it('processCheckout writes nothing without an active company', async () => {
    (TestBed.inject(TenantService) as any).activeTenantId = () => null;
    await expect(service.processCheckout(room, 70, '', null, {})).rejects.toThrow(/empresa activa/);
    http.expectNone(() => true);
  });

  it('processCheckin retry: a reservation already checked in is not updated or charged again', async () => {
    const ledger = TestBed.inject(PaymentLedgerService) as any;
    ledger.recordPayment.mockClear();
    const p = service.processCheckin({ total_amount: 1000, amount_paid: 1000, payment_method: 'cash', arrival_at: '2026-12-14T18:00:00Z' }, room, 70);
    await respond('/hotel_bookings', 'getone', { data: [stayRow({ status: 'checked_in', amount_paid: '1000' })] });
    const roomUpd = await respond('/hotel_rooms', 'update', { data: [{ id: 5 }] });
    await p;
    expect(roomUpd.fields).toEqual({ status: 'occupied', cleaning_status: 'clean' });
    expect(ledger.recordPayment).not.toHaveBeenCalled();
    http.expectNone(r => r.url.endsWith('/hotel_bookings') && (r.body as any)?.operation === 'update');
  });

  it('processCheckin refuses a cancelled or checked-out reservation', async () => {
    const p = service.processCheckin({ total_amount: 1, amount_paid: 0 }, room, 70);
    const assertion = expect(p).rejects.toThrow(/no se puede registrar/);
    await respond('/hotel_bookings', 'getone', { data: [stayRow({ status: 'cancelled' })] });
    await assertion;
  });
});
