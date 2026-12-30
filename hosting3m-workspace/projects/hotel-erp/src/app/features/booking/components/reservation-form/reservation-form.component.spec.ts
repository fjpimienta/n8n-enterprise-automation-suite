import { TestBed } from '@angular/core/testing';
import { AuthService } from 'core-auth';
import { ReservationFormComponent } from './reservation-form.component';
import { signal } from '@angular/core';
import { AdminService } from '@features/admin/services/admin.service';
import { BookingService } from '@features/booking/services/booking.service';
import { DateUtilsService } from '@shared/services/data-utils.service';
import { StayDraftService } from '../../services/stay-draft.service';

const guestToBook = signal<any>(null);

function setup(role: string | null, edit: Record<string, unknown> | null = null) {
  TestBed.configureTestingModule({
    imports: [ReservationFormComponent],
    providers: [
      { provide: AdminService, useValue: { guestToBook, guests: signal([]), reservations: signal([]), loadGuests: vi.fn() } },
      { provide: BookingService, useValue: { rooms: () => [], checkAvailability: vi.fn(async () => []), createFutureReservation: vi.fn(), updateReservation: vi.fn() } },
      { provide: AuthService, useValue: { currentUser: () => (role ? { role } : null) } },
      { provide: DateUtilsService, useValue: {} }
    ]
  });
  const f = TestBed.createComponent(ReservationFormComponent);
  f.componentRef.setInput('reservations', []);
  if (edit) f.componentRef.setInput('reservationToEdit', edit);
  f.detectChanges();
  return f;
}

describe('ReservationFormComponent validation', () => {
  it('picking the entry date defaults the check-out to the next day and shows the 11:00 hint', () => {
    const f = setup('ADMIN');
    f.componentInstance.setStart('2026-12-14');
    f.detectChanges();
    expect(f.componentInstance.dates.end).toBe('2026-12-15');
    expect(f.nativeElement.textContent).toContain('Salida a las 11:00');
    expect(f.componentInstance.dateError).toBe('');
  });

  it('shows the divider only when a step follows the dates', () => {
    const f = setup('ADMIN');
    f.detectChanges();
    expect(f.nativeElement.querySelector('[data-test="form-divider"]')).toBeNull();
    f.componentInstance.availableRooms = [{ id: 5, room_number: '101', type: 'king', price_night: 1 }] as any;
    f.componentRef.changeDetectorRef.markForCheck();
    f.detectChanges();
    expect(f.nativeElement.querySelector('[data-test="form-divider"]')).not.toBeNull();
  });

  it('a failed availability search shows an error in the form and stops searching', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const f = setup('ADMIN');
    (TestBed.inject(BookingService).checkAvailability as any).mockRejectedValueOnce(new Error('down'));
    f.componentInstance.setStart('2999-12-14');
    await f.componentInstance.searchRooms();
    f.detectChanges();
    expect(f.componentInstance.isSearching()).toBe(false);
    expect(f.nativeElement.querySelector('[role=alert]')?.textContent).toContain('No se pudo consultar la disponibilidad');
  });

  it('editing a guest who arrived in the evening shows the Mexico City day', () => {
    const f = setup('ADMIN', { id: 1, check_in: '2999-12-15T02:00:00.000Z', check_out: '2999-12-16T00:00:00.000Z' });
    expect(f.componentInstance.dates).toEqual({ start: '2999-12-14', end: '2999-12-16' });
  });

  it('moving the entry past the check-out moves the check-out too', () => {
    const f = setup('ADMIN');
    f.componentInstance.dates = { start: '2026-12-14', end: '2026-12-16' };
    f.componentInstance.setStart('2026-12-20');
    expect(f.componentInstance.dates.end).toBe('2026-12-21');
  });

  it('a check-out that is not after the entry shows an inline error and blocks saving', () => {
    const f = setup('ADMIN');
    f.componentInstance.dates = { start: '2026-12-14', end: '2026-12-14' };
    f.detectChanges();
    expect(f.componentInstance.dateError).toBe('La salida debe ser posterior a la entrada.');
    expect(f.componentInstance.canSubmitDates).toBe(false);
    expect(f.nativeElement.querySelector('[role=alert]')?.textContent).toContain('posterior a la entrada');
  });

  it('an EDITOR editing a reservation whose check-out already passed is blocked with a clear message', () => {
    const f = setup('EDITOR', { id: 1, room_id: 5, check_in: '2020-01-01', check_out: '2020-01-03', hotel_guests_data: { full_name: 'Ana' } });
    f.componentInstance.ngOnChanges({ reservationToEdit: {} as never });
    f.detectChanges();
    expect(f.componentInstance.modifyError).toContain('administrador');
    expect(f.componentInstance.canSubmitDates).toBe(false);
  });

  it('an ADMIN can edit that same reservation', () => {
    const f = setup('ADMIN', { id: 1, room_id: 5, check_in: '2020-01-01', check_out: '2020-01-03', hotel_guests_data: { full_name: 'Ana' } });
    f.componentInstance.ngOnChanges({ reservationToEdit: {} as never });
    expect(f.componentInstance.modifyError).toBe('');
    expect(f.componentInstance.canSubmitDates).toBe(true);
  });

  describe('guest correction', () => {
    const res = { id: 7, room_id: 5, check_in: '2999-01-01', check_out: '2999-01-03', hotel_guests_data: { full_name: 'Jaun Peres', phone: '55' } };
    function open(others: number) {
      const f = setup('ADMIN', res);
      const b: any = TestBed.inject(BookingService);
      b.countOtherBookingsOfGuest = vi.fn(async () => others);
      b.correctGuest = vi.fn(async () => undefined);
      f.componentInstance.ngOnChanges({ reservationToEdit: {} as never });
      const saved = vi.fn();
      f.componentInstance.saved.subscribe(saved);
      vi.spyOn(window, 'alert').mockImplementation(() => {});
      return { c: f.componentInstance, b, saved, ask: vi.spyOn(window, 'confirm').mockClear() };
    }

    it('saves the corrected name without touching the reservation', async () => {
      const t = open(0);
      expect(t.c.guestChanged).toBe(false);
      t.c.guestEdit.name = 'Juan Pérez';
      await t.c.saveGuestCorrection();
      expect(t.b.correctGuest).toHaveBeenCalledWith(7, { full_name: 'Juan Pérez', phone: '55' });
      expect(t.b.updateReservation).not.toHaveBeenCalled();
      expect(t.ask).not.toHaveBeenCalled();
      expect(t.saved).toHaveBeenCalled();
    });

    it('asks first when the guest has other reservations, and writes nothing if refused', async () => {
      const t = open(2);
      t.ask.mockReturnValue(false);
      t.c.guestEdit.name = 'Otra Persona';
      await t.c.saveGuestCorrection();
      expect(t.ask.mock.calls[0][0]).toContain('2 reserva(s) más');
      expect(t.b.correctGuest).not.toHaveBeenCalled();
      expect(t.c.guestEdit.name).toBe('Otra Persona');
    });

    it('"Actualizar Reserva" does not drop an unsaved correction', async () => {
      const t = open(0);
      t.c.selectedRoomForRes = { id: 5 } as any;
      t.c.guestEdit.name = 'Juan Pérez';
      await t.c.confirmReservation();
      expect(t.c.errorMessage()).toContain('Guarde primero');
      expect(t.b.updateReservation).not.toHaveBeenCalled();
    });
  });
});

describe('ReservationFormComponent with a registered guest', () => {
  const ana: any = { id: 5, full_name: 'Ana Prueba', phone: '', email: 'no-email-5@hosting3m.com', doc_id: 'INE5', id_company: 1 };
  const room = (id: number): any => ({ id, room_number: String(id), price_night: 100 });

  it('takes the guest chosen in the directory once, hiding the placeholders', () => {
    guestToBook.set(ana);
    const c = setup('ADMIN').componentInstance;
    expect(c.guest).toMatchObject({ name: 'Ana Prueba', email: '', doc_id: 'INE5' });
    expect([c.locked('full_name'), c.locked('doc_id'), c.locked('phone'), c.locked('email')]).toEqual([true, true, false, false]);
    expect(guestToBook()).toBeNull();
  });

  it('several rooms share one guest record, and the new phone travels once', async () => {
    const c = setup('ADMIN').componentInstance;
    c.pickGuest(ana);
    c.guest.phone = '9931234567';
    c.setStart('2999-12-14');
    c.isMultiBooking = true; c.selectedRooms = [room(1), room(2)]; c.customTotal = 200;
    const create = TestBed.inject(BookingService).createFutureReservation as any;
    create.mockResolvedValue(true);
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    await c.confirmReservation('pending');
    expect(create.mock.calls.map((x: any) => [x[0].guest_id, x[0].guest_patch])).toEqual([[5, { phone: '9931234567' }], [5, null]]);
  });
});

describe('ReservationFormComponent opened from "Disponibilidad"', () => {
  it('takes the dates once, searches them and keeps the chosen room with its total', async () => {
    setup('ADMIN').destroy();
    const room = { id: 7, room_number: '107', type: 'DOBLE', price_night: 850 };
    (TestBed.inject(BookingService).checkAvailability as any).mockResolvedValue([room]);
    TestBed.inject(StayDraftService).dates.set({ start: '2999-12-14', end: '2999-12-16' });
    const f = TestBed.createComponent(ReservationFormComponent);
    f.componentRef.setInput('reservations', []);
    f.componentRef.setInput('room', room);
    f.detectChanges();
    await f.whenStable();
    expect(f.componentInstance.dates).toEqual({ start: '2999-12-14', end: '2999-12-16' });
    expect(f.componentInstance.selectedRoomForRes?.id).toBe(7);
    expect(f.componentInstance.customTotal).toBe(1700);
    expect(TestBed.inject(StayDraftService).dates()).toBeNull();
  });
});
