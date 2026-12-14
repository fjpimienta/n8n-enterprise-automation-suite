import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService, TenantService } from 'core-auth';
import { BookingService } from '@features/booking/services/booking.service';
import { PeriodCloseService } from '@features/period-close/services/period-close.service';
import { CalendarService } from '../../services/calendar.service';
import { CalendarComponent } from './calendar.component';

const b = (o: Record<string, unknown> = {}) => ({ id: 1, id_company: 1, room_id: 10, status: 'confirmed', total_amount: 1000, amount_paid: 1000, check_in: '2999-03-10', check_out: '2999-03-12', hotel_guests_data: { full_name: 'Ana' }, ...o });

function setup(role: string | null, bookings: any[]) {
  const booking = { rooms: signal<any[]>([{ id: 10, id_company: 1, room_number: '101', type: 'KING', price_night: 800 }, { id: 11, id_company: 1, room_number: '102', type: 'KING', price_night: 800 }]), loadRooms: vi.fn(), moveReservation: vi.fn(async (..._a: unknown[]): Promise<void> => undefined) };
  const svc = { bookings: signal(bookings), state: signal<'ok' | 'loading'>('ok'), errorMessage: signal(''), truncated: signal(false), load: vi.fn(async () => undefined) };
  const router = { navigate: vi.fn() };
  TestBed.configureTestingModule({
    imports: [CalendarComponent],
    providers: [
      { provide: BookingService, useValue: booking }, { provide: CalendarService, useValue: svc }, { provide: Router, useValue: router },
      { provide: TenantService, useValue: { activeTenantId: () => 1 } },
      { provide: AuthService, useValue: { currentUser: () => (role ? { role } : null) } },
      { provide: PeriodCloseService, useValue: { load: vi.fn(async () => ({ status: 'ok', entries: [] })) } }
    ]
  });
  const f = TestBed.createComponent(CalendarComponent);
  const c = f.componentInstance;
  c.start.set('2999-03-08');
  f.detectChanges();
  return { f, c, booking, svc, router, el: f.nativeElement as HTMLElement };
}
const tick = () => new Promise(r => setTimeout(r));

describe('CalendarComponent', () => {
  it('loads the window and draws one bar per reservation with the guest and the balance marker', () => {
    const { el, svc } = setup('EDITOR', [b(), b({ id: 2, room_id: 11, amount_paid: 0, hotel_guests_data: { full_name: 'Luis' } })]);
    expect(svc.load).toHaveBeenCalledWith('2999-03-08', 14);
    const bars = el.querySelectorAll('.cal-bar');
    expect(bars).toHaveLength(2);
    expect(bars[0].textContent).toContain('Ana');
    expect(bars[0].querySelector('.cal-balance')).toBeNull();
    expect(bars[1].querySelector('.cal-balance')).not.toBeNull();
    expect(bars[0].classList.contains('st-confirmed')).toBe(true);
  });

  it('draws nothing for a row of another company', () => {
    const { el } = setup('EDITOR', [b({ id_company: 2 }), b({ id: 3, id_company: undefined })]);
    expect(el.querySelectorAll('.cal-bar')).toHaveLength(0);
  });

  it('clicking a bar opens its actions; "Ver reserva" opens the existing reservation view', async () => {
    const { el, f, router } = setup('EDITOR', [b()]);
    (el.querySelector('.cal-bar') as HTMLElement).click(); f.detectChanges();
    expect(el.querySelector('[data-test=bar-dialog]')).not.toBeNull();
    (el.querySelector('[data-test=bar-dialog] .btn-primary') as HTMLElement).click();
    expect(router.navigate).toHaveBeenCalledWith(['/dashboard/reservas'], { queryParams: { res: 1 } });
  });

  it('a checked_in stay is not draggable and offers no "Mover"', () => {
    const { el, f } = setup('ADMIN', [b({ status: 'checked_in' })]);
    expect(el.querySelector('.cal-bar')!.getAttribute('draggable')).toBeNull();
    (el.querySelector('.cal-bar') as HTMLElement).click(); f.detectChanges();
    expect(el.querySelector('[data-test=move-btn]')).toBeNull();
  });

  it('moves to another room through the dialog, with explicit submitting and success states', async () => {
    const { c, el, f, booking, svc } = setup('EDITOR', [b()]);
    c.startMove(c.rows()[0].bars[0]); f.detectChanges();
    c.setMoveRoom(11); f.detectChanges();
    expect(el.querySelector('[data-test=plan]')).not.toBeNull();
    let release!: () => void;
    booking.moveReservation.mockImplementationOnce(() => new Promise<void>(r => { release = r; }));
    const p = c.confirmMove(); f.detectChanges();
    expect(c.isSubmitting()).toBe(true);
    expect((el.querySelector('[data-test=confirm-move]') as HTMLButtonElement).disabled).toBe(true);
    release(); await p; f.detectChanges();
    expect(booking.moveReservation).toHaveBeenCalledWith(1, { room_id: 11, check_in: '2999-03-10', check_out: '2999-03-12' });
    expect(c.isSubmitting()).toBe(false);
    expect(c.move()).toBeNull();
    expect(el.querySelector('[data-test=success]')!.textContent).toContain('102');
    expect(svc.load).toHaveBeenCalledTimes(2); // reloaded after the move
  });

  it('shows the error and keeps the dialog open when the service refuses', async () => {
    const { c, el, f, booking } = setup('EDITOR', [b()]);
    c.startMove(c.rows()[0].bars[0]); c.setMoveRoom(11); f.detectChanges();
    booking.moveReservation.mockRejectedValueOnce(new Error('La habitación ya tiene la reserva #9'));
    await c.confirmMove(); f.detectChanges();
    expect(el.querySelector('[data-test=move-error]')!.textContent).toContain('#9');
    expect(c.move()).not.toBeNull();
    expect(c.isSubmitting()).toBe(false);
  });

  it('does not allow confirming a move onto a busy room (shared overlap rule)', () => {
    const { c, el, f, booking } = setup('EDITOR', [b(), b({ id: 2, room_id: 11, check_in: '2999-03-11', check_out: '2999-03-13' })]);
    c.startMove(c.rows()[0].bars[0]); c.setMoveRoom(11); f.detectChanges();
    expect(el.querySelector('[data-test=plan-error]')!.textContent).toContain('#2');
    expect((el.querySelector('[data-test=confirm-move]') as HTMLButtonElement).disabled).toBe(true);
    void c.confirmMove();
    expect(booking.moveReservation).not.toHaveBeenCalled();
  });

  it('warns about a different price without blocking', () => {
    const { c, el, f, booking } = setup('EDITOR', [b()]);
    booking.rooms.set([{ id: 10, id_company: 1, room_number: '101', price_night: 800 }, { id: 11, id_company: 1, room_number: '102', price_night: 1500 }]);
    f.detectChanges();
    c.startMove(c.rows()[0].bars[0]); c.setMoveRoom(11); f.detectChanges();
    expect(el.querySelector('[data-test=warning]')!.textContent).toContain('otra tarifa');
    expect(c.canConfirm()).toBe(true);
  });

  it('an ADMIN waits for the closed-period read and is refused when it is closed', async () => {
    const { c, f, el } = setup('ADMIN', [b()]);
    const pc = TestBed.inject(PeriodCloseService) as any;
    pc.load.mockResolvedValueOnce({ status: 'ok', entries: [{ id: 1, action: 'CLOSE', closed_through: '3000-01-31' }] });
    c.startMove(c.rows()[0].bars[0]); c.setMoveRoom(11);
    expect(c.canConfirm()).toBe(false); // not read yet
    await tick(); f.detectChanges();
    expect(el.querySelector('[data-test=plan-error]')!.textContent).toContain('periodo cerrado');
    expect(c.canConfirm()).toBe(false);
  });

  it('drop opens the confirmation dialog and writes nothing by itself', () => {
    const { c, f, booking } = setup('EDITOR', [b()]);
    const bar = c.rows()[0].bars[0];
    c.onDragStart({ dataTransfer: { setData: vi.fn() }, preventDefault: vi.fn() } as any, bar);
    c.onDrop({ preventDefault: vi.fn() } as any, 11, '2999-03-15'); f.detectChanges();
    expect(c.move()).toMatchObject({ roomId: 11, day: '2999-03-15' });
    expect(booking.moveReservation).not.toHaveBeenCalled();
    expect(c.dragging()).toBeNull();
  });

  it('a non-permitted role cannot drag or start a move', () => {
    const { c } = setup(null, [b()]);
    expect(c.canDrag(c.rows()[0].bars[0])).toBe(false);
    expect(c.canMoveRole()).toBe(false);
  });

  it('navigation moves the window and reloads it', () => {
    const { c, svc, f } = setup('EDITOR', [b()]);
    c.shift(7); f.detectChanges();
    expect(c.start()).toBe('2999-03-15');
    c.setDays(7); f.detectChanges();
    expect(svc.load).toHaveBeenLastCalledWith('2999-03-15', 7);
  });
});
