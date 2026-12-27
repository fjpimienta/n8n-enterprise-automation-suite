import { addDays, todayInMexico } from '@features/finance/logic/cash-ledger';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { AuthService, TenantService } from 'core-auth';
import { PdfExportService } from 'ui-pdf-export';
import { ReservationManagerComponent } from './reservation-manager.component';
import { AdminService } from '@features/admin/services/admin.service';
import { HotelService } from '@features/dashboard/services/hotel.service';
import { BookingService } from '@features/booking/services/booking.service';

function setup(role: string | null) {
  const booking = { cancelReservation: vi.fn(async () => undefined), rooms: () => [], loadRooms: vi.fn() };
  TestBed.configureTestingModule({
    imports: [ReservationManagerComponent],
    providers: [
      { provide: AdminService, useValue: { guestToBook: signal(null), guests: signal([]), loadGuests: vi.fn(), reservations: signal([]), reservationsError: signal(false), loadReservations: vi.fn() } },
      { provide: HotelService, useValue: { selectedRoom: signal(null), selectRoom: vi.fn(), clearSelection: vi.fn() } },
      { provide: BookingService, useValue: booking },
      { provide: PdfExportService, useValue: {} },
      { provide: TenantService, useValue: { activeTenantId: () => 1 } },
      { provide: AuthService, useValue: { currentUser: () => (role ? { role } : null) } }
    ]
  });
  const f = TestBed.createComponent(ReservationManagerComponent);
  return { c: f.componentInstance, booking };
}

describe('ReservationManagerComponent cancel/edit gate', () => {
  const past = { id: 1, room_id: 5, check_in: '2020-01-01', check_out: '2020-01-03' };
  const future = { id: 2, room_id: 5, check_in: '2999-01-01', check_out: '2999-01-03' };
  beforeEach(() => { vi.spyOn(window, 'alert').mockImplementation(() => {}); vi.spyOn(window, 'confirm').mockReturnValue(true); });

  it('EDITOR: past reservation is neither editable nor cancellable, and cancel is not even attempted', async () => {
    const { c, booking } = setup('EDITOR');
    expect(c.canModify(past)).toBe(false);
    expect(c.cancelTitle(past)).toContain('administrador');
    await c.cancelReservation(past);
    expect(booking.cancelReservation).not.toHaveBeenCalled();
    expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('administrador'));
  });

  it('EDITOR: a future reservation can be cancelled', async () => {
    const { c, booking } = setup('EDITOR');
    expect(c.canModify(future)).toBe(true);
    expect(c.cancelTitle(future)).toBe('Cancelar Reserva');
    await c.cancelReservation(future);
    expect(booking.cancelReservation).toHaveBeenCalledWith(2);
  });

  it('ADMIN can cancel a past reservation', async () => {
    const { c, booking } = setup('ADMIN');
    await c.cancelReservation(past);
    expect(booking.cancelReservation).toHaveBeenCalledWith(1);
  });

  it('without a role nothing can be cancelled (fail-closed)', async () => {
    const { c, booking } = setup(null);
    expect(c.canModify(future)).toBe(false);
    await c.cancelReservation(future);
    expect(booking.cancelReservation).not.toHaveBeenCalled();
  });
});

describe('ReservationManagerComponent opened from the calendar (?res=)', () => {
  beforeAll(() => registerLocaleData(localeEsMx, 'es-MX'));
  const future = { id: 2, room_id: 5, status: 'confirmed', id_company: 1, check_in: '2999-01-01', check_out: '2999-01-03' };
  function build(res: string | null, rows: any[]) {
    const reservations = signal<any[]>([]);
    const selectRoom = vi.fn();
    TestBed.configureTestingModule({
      imports: [ReservationManagerComponent],
      providers: [
        { provide: AdminService, useValue: { guestToBook: signal(null), guests: signal([]), loadGuests: vi.fn(), reservations, reservationsError: signal(false), loadReservations: vi.fn() } },
        { provide: HotelService, useValue: { selectedRoom: signal(null), selectRoom, clearSelection: vi.fn() } },
        { provide: BookingService, useValue: { rooms: () => [{ id: 5 }], loadRooms: vi.fn(), checkAvailability: vi.fn(async () => []) } },
        { provide: PdfExportService, useValue: {} },
        { provide: TenantService, useValue: { activeTenantId: () => 1 } },
        { provide: AuthService, useValue: { currentUser: () => ({ role: 'EDITOR' }) } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: (k: string) => (k === 'res' ? res : null) } } } }
      ]
    });
    const f = TestBed.createComponent(ReservationManagerComponent);
    f.detectChanges();
    reservations.set(rows);
    f.detectChanges();
    return f.componentInstance;
  }

  it('opens the reservation named in ?res= once the list has loaded', () => {
    expect(build('2', [future]).selectedReservation()?.id).toBe(2);
  });
  it('does nothing without ?res= or when the reservation is not in the list', () => {
    expect(build(null, [future]).selectedReservation()).toBeNull();
    TestBed.resetTestingModule();
    expect(build('99', [future]).selectedReservation()).toBeNull();
  });
});

describe('ReservationManagerComponent loading state', () => {
  beforeAll(() => registerLocaleData(localeEsMx, 'es-MX'));
  afterEach(() => vi.useRealTimers());
  const row = (id: number, room_id = 5) => ({ id, room_id, status: 'confirmed', id_company: 1, check_in: '2999-01-01', check_out: '2999-01-03' });

  /** `initial` is what another screen (the home panel) already left in the shared list. */
  function build(initial: any[]) {
    const reservations = signal<any[]>(initial);
    const reservationsError = signal(false);
    const selectedRoom = signal<any>(null);
    let settle: () => void = () => {};
    const loadReservations = vi.fn(() => new Promise<void>(resolve => { settle = resolve; }));
    TestBed.configureTestingModule({
      imports: [ReservationManagerComponent],
      providers: [
        { provide: AdminService, useValue: { guestToBook: signal(null), guests: signal([]), loadGuests: vi.fn(), reservations, reservationsError, loadReservations } },
        { provide: HotelService, useValue: { selectedRoom, selectRoom: vi.fn(), clearSelection: vi.fn() } },
        { provide: BookingService, useValue: { rooms: () => [{ id: 5 }], loadRooms: vi.fn(), checkAvailability: vi.fn(async () => []) } },
        { provide: PdfExportService, useValue: {} },
        { provide: TenantService, useValue: { activeTenantId: () => 1 } },
        { provide: AuthService, useValue: { currentUser: () => ({ role: 'ADMIN' }) } }
      ]
    });
    const f = TestBed.createComponent(ReservationManagerComponent);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const finish = async () => { settle(); await Promise.resolve(); await Promise.resolve(); f.detectChanges(); };
    return { f, c: f.componentInstance, el, reservations, reservationsError, selectedRoom, loadReservations, finish };
  }

  it('stops the spinner when the list was already filled by another screen', async () => {
    const t = build([row(1)]);
    expect(t.el.textContent).toContain('Sincronizando calendario');
    t.reservations.set([row(1), row(2)]);
    await t.finish();
    expect(t.el.textContent).not.toContain('Sincronizando calendario');
    expect(t.el.querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('shows "no reservations" as soon as an empty answer arrives', async () => {
    const t = build([]);
    await t.finish();
    expect(t.el.textContent).toContain('Sin reservas activas');
  });

  it('a failed read shows the error with a retry, never old rows; the retry recovers', async () => {
    const t = build([row(1)]);
    t.reservationsError.set(true);
    await t.finish();
    expect(t.el.querySelector('[data-test="load-error"]')).not.toBeNull();
    expect(t.el.querySelectorAll('tbody tr')).toHaveLength(0);

    t.el.querySelector<HTMLButtonElement>('[data-test="load-error"] button')!.click();
    t.f.detectChanges();
    expect(t.loadReservations).toHaveBeenCalledTimes(2);
    expect(t.el.textContent).toContain('Sincronizando calendario');
    t.reservationsError.set(false);
    await t.finish();
    expect(t.el.querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it('a read that never answers ends in the error after 45 s, and a late answer clears it', async () => {
    vi.useFakeTimers();
    const t = build([row(1)]);
    vi.advanceTimersByTime(45000);
    t.f.detectChanges();
    expect(t.el.querySelector('[data-test="load-error"]')).not.toBeNull();
    await t.finish();
    expect(t.el.querySelector('[data-test="load-error"]')).toBeNull();
  });

  it('a filter that leaves fewer pages does not show an empty page', async () => {
    const t = build([...Array.from({ length: 20 }, (_, i) => row(i + 1)), row(99, 7)]);
    await t.finish();
    t.c.nextPage();
    t.c.nextPage();
    expect(t.c.visiblePage()).toBe(3);
    t.selectedRoom.set({ id: 7, room_number: '107' });
    expect(t.c.paginatedReservations().map(r => r.id)).toEqual([99]);
  });
});

describe('ReservationManagerComponent list actions and group payment', () => {
  beforeAll(() => registerLocaleData(localeEsMx, 'es-MX'));
  const row = (id: number, o: object = {}) => ({ id, room_id: id, status: 'confirmed', id_company: 1, total_amount: '500', amount_paid: '0', guest_name: `Huésped ${id}`, check_in: '2999-01-01', check_out: '2999-01-03', ...o });

  /** `db` is the server: `registerPayment` writes to it, and the listed rows stay as they were loaded. */
  async function build(rows: any[]) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    const db = new Map(rows.map(r => [r.id, { ...r }]));
    const charged: [number, number][] = [];
    const failing = new Set<number>();
    const booking = {
      rooms: () => rows.map(r => ({ id: r.room_id, room_number: `10${r.room_id}` })), loadRooms: vi.fn(),
      readBookings: vi.fn(async (ids: number[]) => ids.map(id => ({ ...db.get(id) }))),
      confirmPendingReservation: vi.fn(async () => undefined),
      registerPayment: vi.fn(async (b: any, amount: number) => {
        if (failing.has(b.id)) throw new Error('down');
        charged.push([b.id, amount]);
        db.get(b.id).amount_paid = String(Number(b.amount_paid) + amount);
      })
    };
    TestBed.configureTestingModule({
      imports: [ReservationManagerComponent],
      providers: [
        { provide: AdminService, useValue: { guestToBook: signal(null), guests: signal([]), loadGuests: vi.fn(), reservations: signal(rows), reservationsError: signal(false), loadReservations: vi.fn(async () => undefined) } },
        { provide: HotelService, useValue: { selectedRoom: signal(null), selectRoom: vi.fn(), clearSelection: vi.fn() } },
        { provide: BookingService, useValue: booking },
        { provide: PdfExportService, useValue: {} },
        { provide: TenantService, useValue: { activeTenantId: () => 1 } },
        { provide: AuthService, useValue: { currentUser: () => ({ role: 'ADMIN' }) } }
      ]
    });
    const f = TestBed.createComponent(ReservationManagerComponent);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, booking, db, charged, failing };
  }

  it('a retry after a payment that stopped half way does not charge the first room again', async () => {
    const t = await build([row(1), row(2)]);
    t.c.selectedIds.set(new Set([1, 2]));
    await t.c.bulkPayment();
    expect(t.c.groupPay()?.balance).toBe(1000);

    t.failing.add(2);
    await t.c.submitGroupPayment({ amount: 800, method: 'transfer' });
    expect(t.charged).toEqual([[1, 500]]);
    expect(t.c.groupPayError()).toContain('Se registraron $500.00 (Hab. 101)');
    expect(t.c.groupPay()).toMatchObject({ paid: 500, balance: 500, suggested: 300 });

    t.failing.clear();
    await t.c.submitGroupPayment({ amount: 300, method: 'transfer' });
    expect(t.charged).toEqual([[1, 500], [2, 300]]);
    expect(t.c.groupPaySuccess()).toContain('$300.00');
    expect(t.c.groupPaySuccess()).toContain('Prerreserva: Hab. 102 (faltan $200.00)');
  });

  it('after a partial failure the payment window offers what is left', async () => {
    const t = await build([row(1), row(2)]);
    t.c.selectedIds.set(new Set([1, 2]));
    await t.c.bulkPayment();
    t.f.detectChanges();
    t.failing.add(2);
    await t.c.submitGroupPayment({ amount: 800, method: 'transfer' });
    t.f.detectChanges();
    await t.f.whenStable();
    t.f.detectChanges();
    expect(t.el.querySelector<HTMLInputElement>('[id="pay-amount"]')!.value).toBe('300');
  });

  it('a balance changed by someone else stops the payment before charging', async () => {
    const t = await build([row(1), row(2)]);
    t.c.selectedIds.set(new Set([1, 2]));
    await t.c.bulkPayment();
    t.db.get(1).amount_paid = '500';
    await t.c.submitGroupPayment({ amount: 1000, method: 'cash' });
    expect(t.charged).toEqual([]);
    expect(t.c.groupPayError()).toContain('El saldo cambió');
    expect(t.c.groupPay()?.balance).toBe(500);
  });

  it('charges nothing when the current balances cannot be read', async () => {
    const t = await build([row(1)]);
    t.c.selectedIds.set(new Set([1]));
    await t.c.bulkPayment();
    t.booking.readBookings.mockRejectedValueOnce(new Error('down'));
    await t.c.submitGroupPayment({ amount: 500, method: 'cash' });
    expect(t.charged).toEqual([]);
    expect(t.c.groupPaySubmitting()).toBe(false);
    expect(t.c.groupPayError()).toContain('No se registró ningún cobro');
  });

  it('offers "Confirmar" only on pending reservations and confirms after the question', async () => {
    const t = await build([row(1, { status: 'pending', total_amount: null }), row(2)]);
    const buttons = t.el.querySelectorAll<HTMLButtonElement>('[data-test="confirm"]');
    expect(buttons).toHaveLength(1);
    const ask = vi.spyOn(window, 'confirm').mockClear().mockReturnValue(false);
    buttons[0].click();
    expect(t.booking.confirmPendingReservation).not.toHaveBeenCalled();
    expect(ask.mock.calls[0][0]).toContain('01/01/2999 al 03/01/2999');
    expect(ask.mock.calls[0][0]).toContain('No tiene precio capturado');
    ask.mockReturnValue(true);
    buttons[0].click();
    await t.f.whenStable();
    expect(t.booking.confirmPendingReservation).toHaveBeenCalledWith(1);
  });

  it('a booking with a balance offers "Abonar" and shows what is owed', async () => {
    const t = await build([row(1, { status: 'pending', amount_paid: '100' })]);
    expect(t.el.querySelector('[data-test="confirm"]')).toBeNull();
    expect(t.el.querySelector('tbody')!.textContent).toContain('Prerreserva');
    expect(t.el.querySelector('[data-test="owed"]')!.textContent).toContain('400.00');
    t.el.querySelector<HTMLButtonElement>('[data-test="pay"]')!.click();
    expect(t.c.groupPay()).toMatchObject({ ids: [1], paid: 100, balance: 400 });
  });

  it('prints a pre-reservation with what was paid, a quote without payments and a receipt when paid', async () => {
    const t = await build([row(1, { status: 'pending', amount_paid: '100' }), row(2, { status: 'pending' }), row(3, { amount_paid: '500' })]);
    const generate = vi.fn();
    (TestBed.inject(PdfExportService) as any).generate = generate;
    const print = (id: number) => { t.c.selectedIds.set(new Set([id])); t.c.printSelected(); return generate.mock.lastCall![0]; };
    expect(print(1)).toMatchObject({ title: 'PRERRESERVA DE HOSPEDAJE', amountPaid: 100, showValidity: false });
    expect(print(2)).toMatchObject({ title: 'PRESUPUESTO DE HOSPEDAJE', showValidity: true });
    expect(generate.mock.lastCall![0].amountPaid).toBeUndefined();
    expect(print(3)).toMatchObject({ title: 'COMPROBANTE DE RESERVA', showValidity: false });
    expect(generate.mock.lastCall![0].amountPaid).toBeUndefined();
  });

  it('keeps the actions for selected rows in the list header, enabled and pinned only with a selection', async () => {
    const t = await build([row(1), row(2)]);
    const header = t.el.querySelector<HTMLElement>('#res-list .card-header')!;
    const buttons = () => [...header.querySelectorAll<HTMLButtonElement>('[data-test="bulk-pay"], [data-test="bulk-pdf"]')];
    expect(buttons().map(b => b.disabled)).toEqual([true, true]);
    expect(header.classList).not.toContain('res-list-header--pinned');
    t.c.selectedIds.set(new Set([1, 2]));
    t.f.detectChanges();
    expect(buttons().map(b => b.disabled)).toEqual([false, false]);
    expect(buttons()[0].textContent).toContain('(2)');
    expect(header.classList).toContain('res-list-header--pinned');
  });

  it('searches the list, shows the count and clears the filter; statuses are in Spanish', async () => {
    const t = await build([row(1), row(2, { status: 'pending' }), row(3, { status: 'checked_in' })]);
    expect(t.el.textContent).not.toMatch(/checked_in|confirmed|pending/);
    expect(t.el.querySelectorAll('[data-test="cancel-mobile"]')).toHaveLength(3);
    const input = t.el.querySelector<HTMLInputElement>('[id="res-search"]')!;
    input.value = 'huesped 3';
    input.dispatchEvent(new Event('input'));
    t.f.detectChanges();
    expect(t.el.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(t.el.textContent).toContain('1 de 3 reservas');
    input.value = 'nadie';
    input.dispatchEvent(new Event('input'));
    t.f.detectChanges();
    expect(t.el.textContent).toContain('Ninguna reserva coincide');
    t.c.clearListFilter();
    t.f.detectChanges();
    expect(t.el.querySelectorAll('tbody tr')).toHaveLength(3);
  });
});

describe('ReservationManagerComponent: requests of the public site and WhatsApp', () => {
  beforeAll(() => registerLocaleData(localeEsMx, 'es-MX'));
  const base = { room_id: 5, id_company: 1, total_amount: '900.00', amount_paid: '0', check_in: '2999-01-01', check_out: '2999-01-03' };
  const rows = [
    { ...base, id: 1, status: 'pending', notes: 'Web Lead: 2 | Teléfono en la web: 000 000 0009', hotel_guests_data: { full_name: 'Ana', phone: '0000000001' } },
    { ...base, id: 2, status: 'confirmed', amount_paid: '900.00', payment_status: 'paid', hotel_guests_data: { full_name: 'Eva', phone: '0000000002' } },
    { ...base, id: 3, status: 'confirmed', hotel_guests_data: { full_name: 'Luis', phone: '123' } },
    { ...base, id: 4, status: 'checked_in', hotel_guests_data: { full_name: 'Sol', phone: '0000000004' } }
  ];
  async function build(estado: string | null, list: any[] = rows) {
    TestBed.configureTestingModule({
      imports: [ReservationManagerComponent],
      providers: [
        { provide: AdminService, useValue: { guestToBook: signal(null), guests: signal([]), loadGuests: vi.fn(), reservations: signal(list), reservationsError: signal(false), loadReservations: vi.fn(async () => undefined) } },
        { provide: HotelService, useValue: { selectedRoom: signal(null), selectRoom: vi.fn(), clearSelection: vi.fn() } },
        { provide: BookingService, useValue: { rooms: () => [{ id: 5, room_number: '105', type: 'DOBLE' }], loadRooms: vi.fn() } },
        { provide: PdfExportService, useValue: {} },
        { provide: TenantService, useValue: { activeTenantId: () => 1 } },
        { provide: AuthService, useValue: { currentUser: () => ({ role: 'EDITOR' }) } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: (k: string) => (k === 'estado' ? estado : null) } } } }
      ]
    });
    const f = TestBed.createComponent(ReservationManagerComponent);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  }

  it('opens with the web filter from the panel, and with no filter for an unknown value', async () => {
    const f = await build('web');
    expect(f.componentInstance.visibleReservations().map((r: any) => r.id)).toEqual([1]);
    expect(f.nativeElement.querySelector('[data-test="web"]').textContent).toContain('2 personas');
    TestBed.resetTestingModule();
    expect((await build('nada')).componentInstance.filter().status).toBe('all');
  });

  it('offers WhatsApp only with a usable phone and before the stay, to the phone typed on the site first', async () => {
    const { componentInstance: c } = await build(null);
    expect(c.whatsapp(rows[0])).toMatch(/^https:\/\/wa\.me\/520000000009\?text=/);
    expect(c.whatsapp({ ...rows[0], notes: 'Web Lead: 2 | Teléfono en la web: 12' })).toMatch(/^https:\/\/wa\.me\/520000000001\?/);
    expect(decodeURIComponent(c.whatsapp(rows[1]))).toContain('*Habitación:* doble');
    expect(c.whatsapp(rows[2])).toBe('');
    expect(c.whatsapp(rows[3])).toBe('');
  });

  it('sends reminders from the list of tomorrow arrivals and marks the ones already opened', async () => {
    const today = todayInMexico();
    const mine = [
      { ...rows[1], id: 21, check_in: addDays(today, 1), check_out: addDays(today, 2) },
      { ...rows[0], id: 22, check_in: addDays(today, 1), check_out: addDays(today, 2) },
      { ...rows[1], id: 23, check_in: addDays(today, 2), check_out: addDays(today, 3) }
    ];
    const f = await build('tomorrow', mine);
    const c = f.componentInstance;
    expect(c.visibleReservations().map((r: any) => r.id)).toEqual([21, 22]);
    expect(decodeURIComponent(c.whatsapp(mine[0]))).toContain('Le recordamos su reserva para mañana');
    expect(c.isReminder(mine[1])).toBe(false); // a web request nobody has attended keeps its own message
    expect(c.whatsappLabel(mine[0])).toBe('Enviar recordatorio');
    c.onWhatsapp(mine[0]);
    expect(c.whatsappLabel(mine[0])).toBe('Recordatorio abierto');
  });
});
