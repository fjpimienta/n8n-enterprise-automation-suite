import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { AuthService, TenantService } from 'core-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminService } from '@features/admin/services/admin.service';
import { BookingService } from '../../services/booking.service';
import { BackfillCaptureComponent } from './backfill-capture.component';

const ANA: any = { id: 33, id_company: 1, full_name: 'Ana Prueba', phone: '0000000001' };

describe('BackfillCaptureComponent: registered guests', () => {
  let capture: ReturnType<typeof vi.fn>;
  let loadGuests: ReturnType<typeof vi.fn>;
  let fixture: any;
  let cmp: BackfillCaptureComponent;

  beforeEach(async () => {
    capture = vi.fn().mockResolvedValue(91);
    loadGuests = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      imports: [BackfillCaptureComponent],
      providers: [
        { provide: AuthService, useValue: { currentUser: signal({ role: 'ADMIN' }) } },
        { provide: TenantService, useValue: { activeTenantId: signal(1) } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
        { provide: AdminService, useValue: { guests: signal([ANA]), reservations: signal([]), loadGuests, loadReservations: vi.fn().mockResolvedValue(undefined) } },
        { provide: BookingService, useValue: { rooms: signal([{ id: 5, room_number: '5' }]), loadRooms: vi.fn(), captureCompletedStay: capture } }
      ]
    });
    fixture = TestBed.createComponent(BackfillCaptureComponent);
    cmp = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    cmp.setDay('2026-01-10'); // a stay that ended, whatever the hour the test runs
    cmp.addRow();
    cmp.patchRow(0, { roomId: '5', guestName: 'ana', total: '800' });
    fixture.detectChanges();
    loadGuests.mockClear();
  });

  const button = (selector: string): HTMLButtonElement => fixture.nativeElement.querySelector(selector);

  it('suggests the registered guest and saves the stay with that id', async () => {
    button('[data-test="suggestion"]').click();
    fixture.detectChanges();
    expect(cmp.rows()[0].guestName).toBe('Ana Prueba');
    expect(button('[data-test="picked"]')).toBeTruthy();
    await cmp.saveRows();
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({ guestId: 33, guestName: 'Ana Prueba' }));
    expect(cmp.rows()[0].state).toBe('saved');
    expect(loadGuests).not.toHaveBeenCalled();
  });

  it('registers a new guest when none is picked and reads the list again', async () => {
    await cmp.saveRows();
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({ guestId: null, guestName: 'ana' }));
    expect(loadGuests).toHaveBeenCalledTimes(1);
  });

  it('a stay and a reservation that arrived yesterday are suggested a departure after the arrival, or none', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (const [now, expected] of [['2026-01-11T19:00:00Z', '2026-01-11T11:00'], ['2026-01-11T15:00:00Z', '']]) { // 13:00 and 09:00 in Mexico City
        vi.setSystemTime(new Date(now));
        const c = TestBed.createComponent(BackfillCaptureComponent).componentInstance;
        expect(c.day()).toBe('2026-01-10');
        for (const b of [{ id: 1, status: 'checked_in', check_in: '2026-01-10T21:00:00Z' }, { id: 2, status: 'confirmed', check_in: '2026-01-10T00:00:00Z' }]) {
          expect(c.st(b).departure).toBe(expected);
        }
      }
    } finally { vi.useRealTimers(); }
  });

  it('"Cambiar" unlinks the guest and empties the name', () => {
    cmp.pickGuest(0, ANA);
    cmp.clearGuest(0);
    expect(cmp.rows()[0]).toMatchObject({ guest: null, guestName: '' });
  });

  it('a retry reuses the guest registered by the failed attempt, unless the name changes', async () => {
    capture.mockImplementation(async (v: any) => { v.guestId ??= 34; throw new Error('falló'); });
    await cmp.saveRows();
    expect(cmp.rows()[0]).toMatchObject({ state: 'error', message: 'falló', createdGuestId: 34, guest: null });
    await cmp.saveRows();
    expect(capture.mock.calls[1][0].guestId).toBe(34);
    cmp.patchRow(0, { guestName: 'Otra Persona', createdGuestId: null });
    capture.mockResolvedValue(92);
    await cmp.saveRows();
    expect(capture.mock.calls[2][0].guestId).toBeNull();
  });
});

describe('BackfillCaptureComponent: guests who never arrived', () => {
  const row = (id: number, o: Record<string, unknown> = {}) => ({
    id, id_company: 1, room_id: 5, status: 'pending', payment_status: 'pending', check_in: '2026-01-10', check_out: '2026-01-11',
    total_amount: '900', amount_paid: '0', hotel_guests_data: { full_name: `Huésped ${id}` }, ...o
  });
  let closeNoShow: ReturnType<typeof vi.fn>;
  let loadReservations: ReturnType<typeof vi.fn>;
  let fixture: any;
  const all = (t: string): HTMLButtonElement[] => [...fixture.nativeElement.querySelectorAll(`[data-test="${t}"]`)];

  beforeEach(async () => {
    closeNoShow = vi.fn().mockResolvedValue(undefined);
    loadReservations = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      imports: [BackfillCaptureComponent],
      providers: [
        { provide: AuthService, useValue: { currentUser: signal({ role: 'ADMIN' }) } },
        { provide: TenantService, useValue: { activeTenantId: signal(1) } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
        { provide: AdminService, useValue: {
          guests: signal([]), loadGuests: vi.fn(), loadReservations,
          reservations: signal([row(1), row(2), row(3, { status: 'confirmed', payment_status: 'paid', amount_paid: '900' })])
        } },
        { provide: BookingService, useValue: { rooms: signal([{ id: 5, room_number: '5' }]), loadRooms: vi.fn(), closeNoShow } }
      ]
    });
    fixture = TestBed.createComponent(BackfillCaptureComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    loadReservations.mockClear();
  });

  it('offers "No llegó" to each one, says when a payment is kept, and leaves the paid ones out of the group', () => {
    expect(all('no-show').map(x => x.textContent)).toEqual(['No llegó', 'No llegó', 'No llegó, conservar pago']);
    expect(all('no-show-all')[0].textContent).toContain('cerrar las 2 sin pagos');
    expect(fixture.nativeElement.textContent).toContain('pagado $900.00');
  });

  it('a booking marked paid owes nothing, even when the amount was never recorded', () => {
    const legacy = row(4, { payment_status: 'paid', amount_paid: '0' });
    expect(fixture.componentInstance.balance(legacy)).toBe(0);
    expect(fixture.componentInstance.paid(legacy)).toBe(900);
  });

  it('closing a paid one says how much is kept and sends that amount', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    all('no-show')[2].click();
    await fixture.whenStable();
    expect(ask.mock.calls[0][0]).toMatch(/conserva \$900\.00 como penalización/);
    expect(closeNoShow).toHaveBeenCalledWith(3, 900);
  });

  it('writes nothing when the confirmation is declined', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    all('no-show')[0].click();
    all('no-show-all')[0].click();
    expect(closeNoShow).not.toHaveBeenCalled();
  });

  it('closes all the unpaid ones; a failure keeps its message and the rest continue', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    closeNoShow.mockRejectedValueOnce(new Error('falló'));
    await fixture.componentInstance.closeAllNoShows();
    fixture.detectChanges();
    expect(closeNoShow.mock.calls.map((c: unknown[]) => c[0])).toEqual([1, 2]);
    expect(fixture.nativeElement.textContent).toContain('falló');
    expect(all('no-show-result')[0].textContent).toMatch(/no llegaron: 1\. No se pudieron cerrar: 1/);
    expect(loadReservations).toHaveBeenCalledTimes(1);
  });
});
