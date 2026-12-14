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
      { provide: AdminService, useValue: { reservations: signal([]), loadReservations: vi.fn() } },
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
        { provide: AdminService, useValue: { reservations, loadReservations: vi.fn() } },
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
