import { TestBed } from '@angular/core/testing';
import { AuthService } from 'core-auth';
import { ReservationFormComponent } from './reservation-form.component';
import { BookingService } from '@features/booking/services/booking.service';
import { DateUtilsService } from '@shared/services/data-utils.service';

function setup(role: string | null, edit: Record<string, unknown> | null = null) {
  TestBed.configureTestingModule({
    imports: [ReservationFormComponent],
    providers: [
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
  it('picking the entry date defaults the check-out to the next day and shows the 12:00 hint', () => {
    const f = setup('ADMIN');
    f.componentInstance.setStart('2026-12-14');
    f.detectChanges();
    expect(f.componentInstance.dates.end).toBe('2026-12-15');
    expect(f.nativeElement.textContent).toContain('Salida a las 12:00');
    expect(f.componentInstance.dateError).toBe('');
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
});
