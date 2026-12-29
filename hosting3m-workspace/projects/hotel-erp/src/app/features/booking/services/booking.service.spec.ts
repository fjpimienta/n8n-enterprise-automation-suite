import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService, TenantService } from 'core-auth';
import { of } from 'rxjs';

import { BookingService } from './booking.service';
import { AdminService } from '@features/admin/services/admin.service';
import { ReportService } from '@features/finance/services/report.service';
import { PaymentLedgerService } from '@features/finance/services/payment-ledger.service';
import { PeriodCloseService } from '@features/period-close/services/period-close.service';
import { todayInMexico } from '../../finance/logic/cash-ledger';

describe('BookingService', () => {
  const today = todayInMexico();
  let role: string | null;
  let periodLoad: () => Promise<any>;
  let service: BookingService;
  let http: HttpTestingController;

  beforeEach(() => {
    role = 'ADMIN';
    periodLoad = async () => ({ status: 'ok', entries: [] });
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
        { provide: ReportService, useValue: { loadingReports: { set: () => {} } } },
        { provide: PaymentLedgerService, useValue: { recordPayment: vi.fn(async () => 'recorded') } },
        { provide: PeriodCloseService, useValue: { load: () => periodLoad() } },
        { provide: TenantService, useValue: { activeTenantId: () => 1 } },
        { provide: AuthService, useValue: { currentUser: () => (role ? { role } : null) } },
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
    ['registerPayment', () => service.registerPayment({ id: 1, amount_paid: 0, total_amount: 10, status: 'confirmed' }, 5), '/hotel_bookings'],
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

  // A failed gateway run answers HTTP 200 with an empty body: no write may take it as success (issue #1039).
  describe('an empty HTTP 200 answer to a write', () => {
    const stay = { id: 1, id_company: 1, room_id: 7, guest_id: 9, status: 'confirmed', payment_status: 'pending', total_amount: 500, amount_paid: 0,
      check_in: '2099-12-01T00:00:00.000Z', check_out: '2099-12-02T00:00:00.000Z' };
    const room = { id: 7, status: 'occupied' } as any;
    const newGuest = { full_name: 'Test Guest', check_in: '2099-12-01', check_out: '2099-12-02', total_amount: 500 };

    /** Answers reads with `booking` and writes with a normal row, except the writes to `emptyFor`, which get an empty body. */
    async function run(call: () => Promise<unknown>, emptyFor: string, booking: object = stay): Promise<{ error?: Error; emptied: number }> {
      let done = false, error: Error | undefined, emptied = 0;
      const p = call().catch(e => { error = e; }).finally(() => { done = true; });
      for (let i = 0; i < 40 && !done; i++) {
        await new Promise(r => setTimeout(r));
        for (const req of http.match(() => true)) {
          const { operation } = req.request.body;
          if (operation === 'getone') req.flush({ error: false, data: booking });
          else if (operation === 'getall') req.flush({ error: false, data: [{}] });
          else if (req.request.url.endsWith(emptyFor)) { emptied++; req.flush(null); }
          else req.flush({ error: false, data: [{ id: 9 }] });
        }
      }
      expect(done).toBe(true);
      await p;
      return { error, emptied };
    }

    const inHouse = { ...stay, status: 'checked_in', payment_status: 'paid', amount_paid: 500, check_in: '2026-12-01T18:00:00.000Z' };
    const writes: Array<[string, () => Promise<unknown>, string, object?]> = [
      ['updateCleaningStatus', () => service.updateCleaningStatus(7, 'clean'), '/hotel_rooms'],
      ['createFutureReservation (guest)', () => service.createFutureReservation({ ...newGuest }, 7), '/hotel_guests'],
      ['createFutureReservation (booking)', () => service.createFutureReservation({ ...newGuest }, 7), '/hotel_bookings'],
      ['updateReservation', () => service.updateReservation({ ...stay, check_in: '2099-12-01', check_out: '2099-12-02' }), '/hotel_bookings'],
      ['moveReservation', () => service.moveReservation(1, { room_id: 8, check_in: '2099-12-01', check_out: '2099-12-02' }), '/hotel_bookings'],
      ['cancelReservation', () => service.cancelReservation(1), '/hotel_bookings'],
      ['processCheckout (booking)', () => service.processCheckout(room, 1, '', null), '/hotel_bookings', inHouse],
      ['processCheckout (room)', () => service.processCheckout(room, 1, '', null), '/hotel_rooms', inHouse],
    ];

    it.each(writes)('%s rejects', async (_name, call, table, booking) => {
      const { error, emptied } = await run(call, table, booking);
      expect(emptied).toBe(1);
      expect(error?.message).toContain('no confirmó');
    });
  });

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
    const p = service.registerPayment({ id: 7, amount_paid: 0, total_amount: 10, status: 'confirmed', payment_method: 'cash' }, 5, 'transfer');
    await Promise.resolve(); await Promise.resolve();
    expect(order).toEqual(['payment']);
    expect(ledger.recordPayment).toHaveBeenCalledWith({ bookingId: 7, amount: 5, method: 'transfer', paidAt: today });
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
    expect(ledger.recordPayment).toHaveBeenCalledWith({ bookingId: 8, amount: 5, method: 'credit_card', paidAt: today });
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
    expect(ledger.recordPayment).toHaveBeenNthCalledWith(1, { bookingId: 9, amount: 5, method: 'cash', paidAt: today });
    expect(ledger.recordPayment).toHaveBeenNthCalledWith(2, { bookingId: 9, amount: -5, method: 'cash', paidAt: today });
  });

  it('registerPayment treats an empty answer as a failure and compensates the payment row', async () => {
    const ledger = TestBed.inject(PaymentLedgerService) as any;
    ledger.recordPayment.mockClear();
    const p = service.registerPayment({ id: 9, amount_paid: 0, total_amount: 10, status: 'confirmed', payment_method: 'cash' }, 5);
    const assertion = expect(p).rejects.toThrow('No se pudo registrar el abono.');
    await Promise.resolve(); await Promise.resolve();
    http.expectOne(r => r.url.endsWith('/hotel_bookings')).flush(null);
    await assertion;
    expect(ledger.recordPayment).toHaveBeenNthCalledWith(2, { bookingId: 9, amount: -5, method: 'cash', paidAt: today });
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
    expect(ledger.recordPayment).toHaveBeenCalledWith({ bookingId: 70, amount: 600, method: 'credit_card', paidAt: today });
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

  // --- Backdated capture (ADMIN only) ---
  it('processCheckout with a past departure (ADMIN) stores it and dates the collection on that day', async () => {
    const ledger = TestBed.inject(PaymentLedgerService) as any;
    ledger.recordPayment.mockClear();
    const p = service.processCheckout(room, 70, '', null, { collect: { method: 'cash' }, checkOutAt: '2026-12-21T11:30' });
    await respond('/hotel_bookings', 'getone', { data: [stayRow({ check_in: '2026-12-20T15:00:00-06:00' })] });
    await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] }); // registerPayment
    expect(ledger.recordPayment).toHaveBeenCalledWith({ bookingId: 70, amount: 600, method: 'cash', paidAt: '2026-12-21' });
    const outUpd = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    expect(outUpd.fields.check_out).toBe('2026-12-21T11:30:00-06:00');
    await respond('/hotel_maintenance_tickets', 'getall', { data: [] });
    await respond('/hotel_rooms', 'update', { data: [{ id: 5 }] });
    await p;
  });

  it('processCheckout refuses a past departure for a non-ADMIN before writing anything', async () => {
    role = 'EDITOR';
    const p = service.processCheckout(room, 70, '', null, { collect: { method: 'cash' }, checkOutAt: '2026-12-21T11:30' });
    const assertion = expect(p).rejects.toThrow(/administrador/);
    await respond('/hotel_bookings', 'getone', { data: [stayRow({ check_in: '2026-12-20T15:00:00-06:00' })] });
    await assertion;
    http.expectNone(r => (r.body as any)?.operation === 'update');
    expect((TestBed.inject(PaymentLedgerService) as any).recordPayment).not.toHaveBeenCalledWith(expect.objectContaining({ paidAt: '2026-12-21' }));
  });

  it('processCheckout refuses a departure before the arrival', async () => {
    const p = service.processCheckout(room, 70, '', null, { checkOutAt: '2026-12-19T11:30' });
    const assertion = expect(p).rejects.toThrow(/anterior a la llegada/);
    await respond('/hotel_bookings', 'getone', { data: [stayRow({ check_in: '2026-12-20T15:00:00-06:00' })] });
    await assertion;
  });

  it('registerPayment with a past day (ADMIN) dates the ledger row on that day; a non-ADMIN is refused', async () => {
    const ledger = TestBed.inject(PaymentLedgerService) as any;
    ledger.recordPayment.mockClear();
    const p = service.registerPayment({ id: 3, amount_paid: 0, total_amount: 10, status: 'confirmed' }, 5, 'cash', '2026-12-20');
    await respond('/hotel_bookings', 'update', { data: [{ id: 3 }] });
    await p;
    expect(ledger.recordPayment).toHaveBeenCalledWith({ bookingId: 3, amount: 5, method: 'cash', paidAt: '2026-12-20' });

    role = 'EDITOR';
    ledger.recordPayment.mockClear();
    await expect(service.registerPayment({ id: 3, amount_paid: 0, total_amount: 10, status: 'confirmed' }, 5, 'cash', '2026-12-20')).rejects.toThrow(/administrador/);
    expect(ledger.recordPayment).not.toHaveBeenCalled();
  });

  it('processCheckin with a past arrival is refused for a non-ADMIN before any request', async () => {
    role = 'EDITOR';
    await expect(service.processCheckin({ total_amount: 1, amount_paid: 0, arrival_at: '2026-12-01T10:00:00-06:00' }, room, 70)).rejects.toThrow(/administrador/);
    http.expectNone(() => true);
  });

  it('captureCompletedStay (ADMIN) writes a checked-out booking, dates the collection on the arrival day and leaves the room alone', async () => {
    const ledger = TestBed.inject(PaymentLedgerService) as any;
    ledger.recordPayment.mockClear();
    const p = service.captureCompletedStay({
      roomId: 5, guestName: 'Descanso', guestId: null, checkIn: '2026-12-20T15:00:00-06:00', checkOut: '2026-12-21T12:00:00-06:00',
      total: 800, paid: 800, method: 'cash', paidAt: '2026-12-20'
    });
    await respond('/hotel_bookings', 'getall', { data: [{}] }); // no conflicts
    await respond('/hotel_guests', 'insert', { data: [{ id: 33 }] });
    const ins = await respond('/hotel_bookings', 'insert', { data: [{ id: 91 }] });
    expect(await p).toBe(91);
    expect(ins.fields).toMatchObject({ room_id: 5, guest_id: 33, status: 'checked_out', payment_status: 'paid', id_company: 1, amount_paid: 800 });
    expect(ledger.recordPayment).toHaveBeenCalledWith({ bookingId: 91, amount: 800, method: 'cash', paidAt: '2026-12-20' });
    http.expectNone(r => r.url.endsWith('/hotel_rooms'));
  });

  const pastStay = (guestId: number | null) => ({
    roomId: 5, guestName: 'Ana Prueba', guestId, checkIn: '2026-12-20T15:00:00-06:00', checkOut: '2026-12-21T12:00:00-06:00',
    total: 800, paid: 0, method: null, paidAt: '2026-12-20'
  });

  it('captureCompletedStay reuses the picked guest and registers nobody', async () => {
    const p = service.captureCompletedStay(pastStay(33));
    await respond('/hotel_bookings', 'getall', { data: [{}] });
    await respond('/hotel_guests', 'getone', { data: [{ id: 33, id_company: 1, full_name: 'Ana Prueba' }] });
    const ins = await respond('/hotel_bookings', 'insert', { data: [{ id: 92 }] });
    expect(await p).toBe(92);
    expect(ins.fields.guest_id).toBe(33);
    http.expectNone(r => r.url.endsWith('/hotel_guests'));
  });

  it('captureCompletedStay writes nothing when the picked guest belongs to another company', async () => {
    const p = service.captureCompletedStay(pastStay(33));
    const assertion = expect(p).rejects.toThrow(/No se encontró el huésped/);
    await respond('/hotel_bookings', 'getall', { data: [{}] });
    await respond('/hotel_guests', 'getone', { data: [{ id: 33, id_company: 2 }] });
    await assertion;
    http.expectNone(r => (r.body as any)?.operation === 'insert');
  });

  it('captureCompletedStay leaves the new guest id for a retry when the booking fails', async () => {
    const value = pastStay(null);
    const p = service.captureCompletedStay(value);
    const assertion = expect(p).rejects.toThrow(/x/);
    await respond('/hotel_bookings', 'getall', { data: [{}] });
    await respond('/hotel_guests', 'insert', { data: [{ id: 34 }] });
    await respond('/hotel_bookings', 'insert', { error: true, message: 'x' });
    await assertion;
    expect(value.guestId).toBe(34);
  });

  it('captureCompletedStay refuses a non-ADMIN and a busy room without writing', async () => {
    const value = { roomId: 5, guestName: 'X', guestId: null, checkIn: '2026-12-20T15:00:00-06:00', checkOut: '2026-12-21T12:00:00-06:00', total: 800, paid: 0, method: null, paidAt: '2026-12-20' };
    role = 'EDITOR';
    await expect(service.captureCompletedStay(value)).rejects.toThrow(/administrador/);
    http.expectNone(() => true);

    role = 'ADMIN';
    const p = service.captureCompletedStay(value);
    const assertion = expect(p).rejects.toThrow(/choca/);
    await respond('/hotel_bookings', 'getall', { data: [{ id: 2, id_company: 1, room_id: 5, status: 'checked_in', check_in: '2026-12-20T20:00:00-06:00', check_out: '2026-12-21', total_amount: '900' }] });
    await assertion;
    http.expectNone(r => (r.body as any)?.operation === 'insert');
  });

  it('processCheckin refuses a cancelled or checked-out reservation', async () => {
    const p = service.processCheckin({ total_amount: 1, amount_paid: 0 }, room, 70);
    const assertion = expect(p).rejects.toThrow(/no se puede registrar/);
    await respond('/hotel_bookings', 'getone', { data: [stayRow({ status: 'cancelled' })] });
    await assertion;
  });

  // --- Reservation validation (feat/hotel-erp-reservation-validation) ---
  const booking = (o: Record<string, unknown> = {}) => ({ id: 70, id_company: 1, room_id: 5, status: 'confirmed', total_amount: '1000', amount_paid: '0', check_in: '2026-12-20', check_out: '2026-12-22', ...o });
  const edit = (o: Record<string, unknown> = {}) => ({ id: 70, room_id: 5, check_in: '2026-12-20', check_out: '2026-12-23', total_amount: 1500, amount_paid: 0, notes: '', ...o });
  /** Runs updateReservation answering: getone -> room bookings (getall) -> optionally the update. */
  const runUpdate = async (data: any, current: any, roomBookings: any[], expectWrite: boolean) => {
    const p = service.updateReservation(data);
    const settled = p.then(() => null, (e: Error) => e);
    await respond('/hotel_bookings', 'getone', { data: [current] });
    if (!(await Promise.race([settled, new Promise(r => setTimeout(r, 20)).then(() => 'pending')]) !== 'pending')) {
      // not rejected yet: it continues to the room bookings
      await respond('/hotel_bookings', 'getall', { data: roomBookings });
      if (expectWrite) await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    }
    return settled;
  };

  it('updateReservation writes when dates are valid and the room is free (ignoring itself and cancelled ones)', async () => {
    const err = await runUpdate(edit(), booking(), [booking(), booking({ id: 71, status: 'cancelled', check_out: '2026-12-25' })], true);
    expect(err).toBeNull();
  });

  it.each([
    ['a payment made after the screen was opened counts', { payment_status: 'partial', amount_paid: '400' }, { payment_status: 'partial', total_amount: 900 }, false],
    ['a discount on a legacy row marked paid without an amount keeps what was collected', { payment_status: 'paid', amount_paid: '0' }, { payment_status: 'paid', total_amount: 900, amount_paid: 1000 }, true],
  ])('updateReservation: %s', async (_name, saved, expected, writesPaid) => {
    const current = booking(saved);
    const p = service.updateReservation(edit({ total_amount: 900 })); // the screen still says amount_paid 0
    await respond('/hotel_bookings', 'getone', { data: [current] });
    await respond('/hotel_bookings', 'getall', { data: [current] });
    const sent = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    await p;
    expect(sent.fields).toMatchObject(expected);
    expect('amount_paid' in sent.fields).toBe(writesPaid);
  });

  it('updateReservation keeps the mark of a request made on the public site', async () => {
    const current = booking({ status: 'pending', notes: 'Web Lead: 2' });
    const p = service.updateReservation(edit({ notes: 'Llega tarde' }));
    await respond('/hotel_bookings', 'getone', { data: [current] });
    await respond('/hotel_bookings', 'getall', { data: [current] });
    const sent = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    await p;
    expect(sent.fields.notes).toBe('Web Lead: 2 | Llega tarde');
  });

  it('updateReservation extends a guest who arrived in the evening without moving the arrival', async () => {
    const arrival = '2026-12-21T02:00:00.000Z'; // 2026-12-20 20:00 in Mexico City
    const current = booking({ status: 'checked_in', check_in: arrival, check_out: '2026-12-22T00:00:00.000Z' });
    const p = service.updateReservation(edit());
    await respond('/hotel_bookings', 'getone', { data: [current] });
    await respond('/hotel_bookings', 'getall', { data: [current] });
    const sent = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    await p;
    expect(sent.fields).toMatchObject({ check_in: arrival, check_out: '2026-12-23' });
  });

  it('updateReservation rejects an overlap with another reservation and writes nothing', async () => {
    const err: any = await runUpdate(edit(), booking(), [booking(), booking({ id: 71, check_in: '2026-12-22', check_out: '2026-12-25' }), booking({ id: 72, check_in: '2026-12-22', check_out: '2026-12-24' })], false);
    // 12-22 -> 12-25 only touches the extended night 12-22..12-23: it clashes
    expect(err?.message).toMatch(/reserva #71|reserva #72/);
    http.expectNone(r => (r.body as any)?.operation === 'update');
  });

  it('updateReservation rejects a check-out that is not after the check-in, before any write', async () => {
    const p = service.updateReservation(edit({ check_out: '2026-12-20' }));
    const assertion = expect(p).rejects.toThrow('La salida debe ser posterior a la entrada.');
    await respond('/hotel_bookings', 'getone', { data: [booking()] });
    await assertion;
    http.expectNone(r => (r.body as any)?.operation === 'update');
  });

  it('updateReservation: an EDITOR cannot touch a reservation whose check-out is before today', async () => {
    role = 'EDITOR';
    const p = service.updateReservation(edit({ check_in: '2026-12-01', check_out: '2026-12-05' }));
    const assertion = expect(p).rejects.toThrow(/administrador/);
    await respond('/hotel_bookings', 'getone', { data: [booking({ check_in: '2026-12-01', check_out: '2026-12-03' })] });
    await assertion;
    http.expectNone(r => (r.body as any)?.operation === 'update');
  });

  it('updateReservation: an EDITOR may extend a current or future reservation; ADMIN may edit past ones', async () => {
    role = 'EDITOR';
    const future = { check_in: '2999-12-20', check_out: '2999-12-22' };
    expect(await runUpdate(edit({ ...future, check_out: '2999-12-23' }), booking(future), [booking(future)], true)).toBeNull();
    role = 'ADMIN';
    const past = booking({ check_in: '2026-01-01', check_out: '2026-01-03' });
    expect(await runUpdate(edit({ check_in: '2026-01-01', check_out: '2026-01-04' }), past, [past], true)).toBeNull();
  });

  it('updateReservation fails closed without a role, without a company and for another company', async () => {
    role = null;
    let p = service.updateReservation(edit());
    let assertion = expect(p).rejects.toThrow(/no puede modificar/);
    await respond('/hotel_bookings', 'getone', { data: [booking()] });
    await assertion;
    role = 'ADMIN';
    p = service.updateReservation(edit());
    assertion = expect(p).rejects.toThrow(/empresa activa/);
    await respond('/hotel_bookings', 'getone', { data: [booking({ id_company: 2 })] });
    await assertion;
    (TestBed.inject(TenantService) as any).activeTenantId = () => null;
    await expect(service.updateReservation(edit())).rejects.toThrow(/empresa activa/);
    http.expectNone(() => true);
  });

  it('updateReservation moving to a room that is busy is refused (the room check uses the NEW room)', async () => {
    const p = service.updateReservation(edit({ room_id: 6 }));
    const assertion = expect(p).rejects.toThrow(/reserva #90/);
    await respond('/hotel_bookings', 'getone', { data: [booking()] });
    const body = await respond('/hotel_bookings', 'getall', { data: [booking({ id: 90, room_id: 6, check_in: '2026-12-21', check_out: '2026-12-24' })] });
    expect(body.filters).toMatchObject({ room_id: 6, id_company: 1 });
    await assertion;
  });

  it('checkAvailability uses the shared rule: busy rooms are left out, other tenants and closed stays are ignored', async () => {
    const rooms = [{ id: 5 }, { id: 6 }, { id: 7 }] as any[];
    const p = service.checkAvailability('2026-12-21', '2026-12-23', rooms);
    const sent = await respond('/hotel_bookings', 'getall', { data: [
      booking({ id: 1, room_id: 5 }),
      booking({ id: 2, room_id: 6, id_company: 2 }),
      booking({ id: 3, room_id: 7, status: 'checked_out' })
    ] });
    expect((await p).map(r => r.id)).toEqual([6, 7]);
    expect(sent.filters).toEqual({ check_out: { _gte: '2026-12-20' }, id_company: 1 }); // not the whole history
  });

  it('checkAvailability fails on an empty answer instead of showing every room as free', async () => {
    const p = service.checkAvailability('2026-12-21', '2026-12-23', [{ id: 5 }] as any[]);
    const assertion = expect(p).rejects.toThrow(/no devolvió las reservas/);
    await respond('/hotel_bookings', 'getall', null);
    await assertion;
  });

  it('registerPayment: the first payment, even a partial one, stores confirmed so that the room is held', async () => {
    let p = service.registerPayment(booking({ status: 'pending' }), 100, 'cash');
    let sent = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    await p;
    expect(sent.fields).toEqual({ status: 'confirmed', payment_status: 'partial', amount_paid: 100 });
    p = service.registerPayment(booking({ status: 'pending', amount_paid: '100' }), 900, 'cash');
    sent = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    await p;
    expect(sent.fields).toEqual({ status: 'confirmed', payment_status: 'paid', amount_paid: 1000 });
  });

  describe('correctGuest', () => {
    const own = (o: Record<string, unknown> = {}) => booking({ guest_id: 8, check_in: '2999-12-20', check_out: '2999-12-22', ...o });

    it('writes only the name and phone of the guest, never the booking', async () => {
      const p = service.correctGuest(70, { full_name: '  Ana   López ', phone: ' 55 ' });
      await respond('/hotel_bookings', 'getone', { data: [own()] });
      const sent = await respond('/hotel_guests', 'update', { data: [{ id: 8 }] });
      await p;
      expect(sent).toEqual({ operation: 'update', id: 8, fields: { full_name: 'Ana López', phone: '55' } });
      http.expectNone(() => true);
    });

    it('fails when the server answers without the guest row', async () => {
      const assertion = expect(service.correctGuest(70, { full_name: 'Ana', phone: '' })).rejects.toThrow(/no guardó el cambio/);
      await respond('/hotel_bookings', 'getone', { data: [own()] });
      await respond('/hotel_guests', 'update', { data: [{}] });
      await assertion;
    });

    it('refuses a blank name, and an EDITOR on a past reservation', async () => {
      await expect(service.correctGuest(70, { full_name: '  ', phone: '' })).rejects.toThrow(/Ingrese el nombre/);
      role = 'EDITOR';
      const assertion = expect(service.correctGuest(70, { full_name: 'Ana', phone: '' })).rejects.toThrow(/administrador/);
      await respond('/hotel_bookings', 'getone', { data: [own({ check_in: '2020-01-01', check_out: '2020-01-03' })] });
      await assertion;
      http.expectNone(() => true);
    });

    it('counts the other bookings of the same guest, without cancelled ones', async () => {
      const p = service.countOtherBookingsOfGuest(70);
      await respond('/hotel_bookings', 'getone', { data: [own()] });
      await respond('/hotel_bookings', 'getall', { data: [own(), own({ id: 71 }), own({ id: 72, status: 'cancelled' }), own({ id: 73, guest_id: 9 })] });
      expect(await p).toBe(1);
    });
  });

  describe('confirmPendingReservation', () => {
    const lead = (o: Record<string, unknown> = {}) => booking({ status: 'pending', payment_status: 'paid', check_in: '2999-12-20', check_out: '2999-12-22', ...o });

    it('confirms a pending reservation; another pending one on the same nights does not block it', async () => {
      const p = service.confirmPendingReservation(70);
      await respond('/hotel_bookings', 'getone', { data: [lead()] });
      await respond('/hotel_bookings', 'getall', { data: [lead(), lead({ id: 71 })] });
      const sent = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
      await p;
      expect(sent).toMatchObject({ id: 70, fields: { status: 'confirmed' } });
    });

    it('refuses when a confirmed stay already has the room', async () => {
      const assertion = expect(service.confirmPendingReservation(70)).rejects.toThrow(/reserva #71/);
      await respond('/hotel_bookings', 'getone', { data: [lead()] });
      await respond('/hotel_bookings', 'getall', { data: [lead(), lead({ id: 71, status: 'confirmed' })] });
      await assertion;
      http.expectNone(r => (r.body as any)?.operation === 'update');
    });

    it('refuses while something is still owed', async () => {
      const assertion = expect(service.confirmPendingReservation(70)).rejects.toThrow(/Faltan \$700.00/);
      await respond('/hotel_bookings', 'getone', { data: [lead({ payment_status: 'partial', amount_paid: '300' })] });
      await assertion;
      http.expectNone(() => true);
    });

    it('does not revive a reservation cancelled meanwhile', async () => {
      const assertion = expect(service.confirmPendingReservation(70)).rejects.toThrow(/ya no está pendiente/);
      await respond('/hotel_bookings', 'getone', { data: [lead({ status: 'cancelled' })] });
      await assertion;
      http.expectNone(() => true);
    });
  });

  it('checkAvailability returns nothing for invalid dates', async () => {
    expect(await service.checkAvailability('2026-12-23', '2026-12-21', [{ id: 5 }] as any[])).toEqual([]);
  });

  it('createFutureReservation rejects an invalid date range before reading or writing anything', async () => {
    await expect(service.createFutureReservation({ full_name: 'X', check_in: '2026-12-10', check_out: '2026-12-10' }, 5)).rejects.toThrow('La salida debe ser posterior a la entrada.');
    http.expectNone(() => true);
  });

  // --- Cancel: same role gate as edit/move/extend ---
  it('cancelReservation writes status cancelled for an ADMIN, even on a past reservation', async () => {
    const p = service.cancelReservation(70);
    await respond('/hotel_bookings', 'getone', { data: [booking({ check_in: '2026-01-01', check_out: '2026-01-03' })] });
    const upd = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    await p;
    expect(upd).toMatchObject({ id: 70, fields: { status: 'cancelled' } });
  });

  it('cancelReservation: an EDITOR may cancel a current or future reservation', async () => {
    role = 'EDITOR';
    const p = service.cancelReservation(70);
    await respond('/hotel_bookings', 'getone', { data: [booking({ check_out: '2999-01-01' })] });
    await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
    await expect(p).resolves.toBeUndefined();
  });

  it('cancelReservation: an EDITOR cannot cancel a reservation whose check-out is before today, and nothing is written', async () => {
    role = 'EDITOR';
    const p = service.cancelReservation(70);
    const assertion = expect(p).rejects.toThrow(/administrador/);
    await respond('/hotel_bookings', 'getone', { data: [booking({ check_in: '2026-01-01', check_out: '2026-01-03' })] });
    await assertion;
    http.expectNone(r => (r.body as any)?.operation === 'update');
  });

  it('cancelReservation fails closed without a role, for another company and without a company', async () => {
    role = null;
    let p = service.cancelReservation(70);
    let assertion = expect(p).rejects.toThrow(/no puede modificar/);
    await respond('/hotel_bookings', 'getone', { data: [booking({ check_out: '2999-01-01' })] });
    await assertion;
    role = 'ADMIN';
    p = service.cancelReservation(70);
    assertion = expect(p).rejects.toThrow(/empresa activa/);
    await respond('/hotel_bookings', 'getone', { data: [booking({ id_company: 2 })] });
    await assertion;
    (TestBed.inject(TenantService) as any).activeTenantId = () => null;
    await expect(service.cancelReservation(70)).rejects.toThrow(/empresa activa/);
    http.expectNone(() => true);
  });

  it('cancelReservation rejects on HTTP 200 with error:true (Silent Error Shield)', async () => {
    const p = service.cancelReservation(70);
    const assertion = expect(p).rejects.toThrow('boom');
    await respond('/hotel_bookings', 'getone', { data: [booking({ check_out: '2999-01-01' })] });
    await respond('/hotel_bookings', 'update', { error: true, message: 'boom' });
    await assertion;
  });

  describe('closeNoShow', () => {
    const past = (o: Record<string, unknown> = {}) => booking({ status: 'pending', check_in: '2026-01-01', check_out: '2026-01-03', notes: 'Nota', ...o });

    it('closes a past reservation without payments and leaves a note', async () => {
      const p = service.closeNoShow(70, 0);
      await respond('/hotel_bookings', 'getone', { data: [past()] });
      const read = await respond('/hotel_booking_payments', 'getall', { data: [{}] });
      const upd = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
      await p;
      expect(read.filters).toEqual({ booking_id: 70 });
      expect(upd).toMatchObject({ id: 70, fields: { status: 'cancelled', notes: `Nota\n[No llegó: cerrada el ${today}]` } });
    });

    it('keeps the payment of a paid one as `no_show`', async () => {
      const p = service.closeNoShow(70, 300);
      await respond('/hotel_bookings', 'getone', { data: [past({ status: 'confirmed', payment_status: 'partial', amount_paid: '300' })] });
      await respond('/hotel_booking_payments', 'getall', { data: [{ id: 1, booking_id: 70, amount: '300' }] });
      const upd = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
      await p;
      expect(upd).toMatchObject({ id: 70, fields: { status: 'no_show', total_amount: 300, amount_paid: 300, payment_status: 'paid' } });
    });

    const refused: Array<[string, any, any, RegExp]> = [
      ['somebody paid meanwhile', past({ amount_paid: '300' }), { data: [{ id: 1, booking_id: 70, amount: '300' }] }, /pago de la reserva cambió/],
      ['only the ledger has the payment', past(), { data: [{ id: 1, booking_id: 70, amount: '300' }] }, /no coincide/],
      ['the payments cannot be read', past(), null, /leer los cobros/],
      ['the payments belong to another booking', past(), { data: [{ id: 1, booking_id: 71, amount: '0' }] }, /leer los cobros/],
      ['it was checked in meanwhile', past({ status: 'checked_in' }), { data: [{}] }, /cambió de estado/]
    ];
    for (const [name, current, payments, error] of refused) {
      it(`writes nothing when ${name}`, async () => {
        const assertion = expect(service.closeNoShow(70, 0)).rejects.toThrow(error);
        await respond('/hotel_bookings', 'getone', { data: [current] });
        await respond('/hotel_booking_payments', 'getall', payments);
        await assertion;
        http.expectNone(r => (r.body as any)?.operation === 'update');
      });
    }

    it('is refused to an EDITOR before any request', async () => {
      role = 'EDITOR';
      await expect(service.closeNoShow(70, 0)).rejects.toThrow(/administrador/);
      http.expectNone(() => true);
    });

    it('rejects when the write answers empty', async () => {
      const assertion = expect(service.closeNoShow(70, 0)).rejects.toThrow(/No se pudo cerrar/);
      await respond('/hotel_bookings', 'getone', { data: [past()] });
      await respond('/hotel_booking_payments', 'getall', { data: [{}] });
      await respond('/hotel_bookings', 'update', null);
      await assertion;
    });
  });

  // --- Move: only room_id / check_in / check_out, for pending and confirmed ---
  describe('moveReservation', () => {
    const FUT = { check_in: '2999-03-10', check_out: '2999-03-12' };
    const target = { room_id: 6, check_in: '2999-03-20', check_out: '2999-03-22' };
    /** getone -> (rooms bookings getall) -> update */
    const run = async (current: any, roomBookings: any[], opts: { write: boolean; to?: any } = { write: true }) => {
      const p = service.moveReservation(70, opts.to ?? target);
      const settled = p.then(() => null, (e: Error) => e);
      await respond('/hotel_bookings', 'getone', { data: [current] });
      if ((await Promise.race([settled, new Promise(r => setTimeout(r, 30)).then(() => 'pending')])) === 'pending') {
        await respond('/hotel_bookings', 'getall', { data: roomBookings });
        if (opts.write) await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
      }
      return settled;
    };

    it('writes ONLY room_id, check_in and check_out, with the id at the root', async () => {
      const p = service.moveReservation(70, target);
      await respond('/hotel_bookings', 'getone', { data: [booking(FUT)] });
      await respond('/hotel_bookings', 'getall', { data: [] });
      const upd = await respond('/hotel_bookings', 'update', { data: [{ id: 70 }] });
      await p;
      expect(upd).toEqual({ operation: 'update', id: 70, fields: { room_id: 6, check_in: '2999-03-20', check_out: '2999-03-22' } });
      expect(service.isProcessing()).toBe(false);
    });

    it('refuses a busy target room and writes nothing', async () => {
      const err = await run(booking(FUT), [booking({ id: 71, room_id: 6, check_in: '2999-03-21', check_out: '2999-03-23' })], { write: false });
      expect((err as Error).message).toMatch(/#71/);
      http.expectNone(r => (r.body as any)?.operation === 'update');
    });

    it('only pending and confirmed can move', async () => {
      for (const status of ['checked_in', 'checked_out', 'cancelled']) {
        const err = await run(booking({ ...FUT, status }), [], { write: false });
        expect((err as Error).message).toMatch(/pendientes o confirmadas/);
      }
      http.expectNone(r => (r.body as any)?.operation === 'update');
    });

    it('an EDITOR cannot move a past reservation or move one into the past', async () => {
      role = 'EDITOR';
      let err = await run(booking({ check_in: '2026-01-01', check_out: '2026-01-03' }), [], { write: false });
      expect((err as Error).message).toMatch(/administrador/);
      err = await run(booking(FUT), [], { write: false, to: { room_id: 6, check_in: '2026-01-05', check_out: '2026-01-07' } });
      expect((err as Error).message).toMatch(/administrador/);
    });

    it('an EDITOR can move a future reservation', async () => {
      role = 'EDITOR';
      expect(await run(booking(FUT), [])).toBeNull();
    });

    it('an ADMIN is refused when the move touches a closed day', async () => {
      periodLoad = async () => ({ status: 'ok', entries: [{ id: 1, action: 'CLOSE', closed_through: '3000-01-31' }] });
      const err = await run(booking(FUT), [], { write: false });
      expect((err as Error).message).toMatch(/periodo cerrado/);
    });

    it('an ADMIN is refused when the closed periods cannot be read (fail-closed)', async () => {
      for (const load of [async () => ({ status: 'unavailable' }), async () => ({ status: 'forbidden' }), async () => { throw new Error('net'); }]) {
        periodLoad = load as any;
        const err = await run(booking(FUT), [], { write: false });
        expect((err as Error).message).toMatch(/cierre de periodos/);
      }
      http.expectNone(r => (r.body as any)?.operation === 'update');
    });

    it('fails closed for another company, without a role and without a company', async () => {
      let err = await run(booking({ ...FUT, id_company: 2 }), [], { write: false });
      expect((err as Error).message).toMatch(/empresa activa/);
      role = null;
      err = await run(booking(FUT), [], { write: false });
      expect(err).toBeInstanceOf(Error);
      role = 'ADMIN';
      (TestBed.inject(TenantService) as any).activeTenantId = () => null;
      await expect(service.moveReservation(70, target)).rejects.toThrow(/empresa activa/);
      http.expectNone(() => true);
    });

    it('rejects on HTTP 200 with error:true (Silent Error Shield) and resets isProcessing', async () => {
      const p = service.moveReservation(70, target);
      const assertion = expect(p).rejects.toThrow('boom');
      await respond('/hotel_bookings', 'getone', { data: [booking(FUT)] });
      await respond('/hotel_bookings', 'getall', { data: [] });
      await respond('/hotel_bookings', 'update', { error: true, message: 'boom' });
      await assertion;
      expect(service.isProcessing()).toBe(false);
    });
  });

  describe('mergeGuests', () => {
    const keep = { id: 1, id_company: 1, full_name: 'Ana', phone: '', email: 'no-email-1@x', doc_id: 'INT-1' };
    const dup = { id: 2, id_company: 1, full_name: 'Ana', phone: '99', email: 'ana@example.test', doc_id: 'INT-2' };
    /** Answers each request with `reply` and returns what was written, in order. */
    async function run(p: Promise<unknown>, reply: (path: string, body: any) => any) {
      const writes: any[] = [];
      let settled = false;
      p.then(() => (settled = true), () => (settled = true));
      for (let i = 0; i < 60 && !settled; i++) {
        await new Promise(r => setTimeout(r));
        for (const r of http.match(() => true)) {
          const path = r.request.url.split('/').pop()!;
          if (r.request.body.operation === 'update') writes.push([path, r.request.body.id, r.request.body.fields]);
          r.flush(reply(path, r.request.body));
        }
      }
      return writes;
    }
    const server = (path: string, body: any) => {
      if (body.operation === 'getone') return { data: body.id === 1 ? keep : dup };
      if (body.operation === 'getall') return { data: [{ id: 30, id_company: 1, guest_id: 2 }, { id: 31, id_company: 1, guest_id: 1 }] };
      return { data: [{ id: body.id, ...body.fields }] };
    };

    it('writes the note, moves only the bookings of the duplicate, releases the e-mail and completes the kept record', async () => {
      const p = service.mergeGuests(1, 2);
      const writes = await run(p, server);
      expect(await p).toBe(1);
      expect(writes.map(w => [w[0], w[1]])).toEqual([['hotel_guests', 2], ['hotel_bookings', 30], ['hotel_guests', 2], ['hotel_guests', 1]]);
      expect(writes[0][2].notes).toContain('[Unificado con #1 el');
      expect(writes[1][2]).toEqual({ guest_id: 1 });
      expect(writes[2][2]).toEqual({ email: 'x@example.invalid' });
      expect(writes[3][2]).toEqual({ phone: '99', email: 'ana@example.test' });
    });

    it('stops when a booking could not be moved', async () => {
      const p = service.mergeGuests(1, 2);
      const failed = expect(p).rejects.toThrow('reserva #30');
      const writes = await run(p, (path, body) => (path === 'hotel_bookings' && body.operation === 'update' ? { data: [{}] } : server(path, body)));
      await failed;
      expect(writes).toHaveLength(2);
    });

    it('is refused for reception before any request', async () => {
      role = 'EDITOR';
      await expect(service.mergeGuests(1, 2)).rejects.toThrow(/administrador/);
      http.expectNone(() => true);
    });
  });

  it('createFutureReservation with a registered guest neither asks nor creates another one, and completes its data', async () => {
    const form: any = { guest_id: 5, guest_patch: { phone: '99' }, full_name: 'Ana', check_in: '2999-12-10', check_out: '2999-12-11', total_amount: 100, status: 'pending' };
    const p = service.createFutureReservation(form, 3);
    const seen: any[] = [];
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r));
      for (const r of http.match(() => true)) {
        const b = r.request.body;
        seen.push([r.request.url.split('/').pop(), b.operation, b.fields?.guest_id ?? b.id]);
        r.flush({ data: b.operation === 'getall' ? [{}] : [{ id: b.id ?? 80 }] });
      }
    }
    expect(await p).toBe(true);
    expect(seen).toEqual([['hotel_bookings', 'getall', undefined], ['hotel_bookings', 'insert', 5], ['hotel_guests', 'update', 5]]);
  });
});
