import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from 'core-auth';
import { AdminService } from '@features/admin/services/admin.service';
import { BookingService } from '@features/booking/services/booking.service';
import { GUESTS_PER_PAGE, GuestListComponent } from './guest-list.component';

const guest = (id: number, full_name: string, extra = {}): any => ({ id, full_name, id_company: 1, email: `no-email-${id}@hosting3m.com`, doc_id: `INT-${id}`, ...extra });

describe('GuestListComponent', () => {
  let fixture: ComponentFixture<GuestListComponent>;
  let admin: any, booking: any, role: string;
  const el = () => fixture.nativeElement as HTMLElement;
  const cards = () => el().querySelectorAll('[data-test=guest]').length;
  const click = (sel: string) => { (el().querySelector(sel) as HTMLElement).click(); fixture.detectChanges(); };

  async function setup(guests: any[], bookings: any[] = []) {
    admin = {
      guests: signal(guests), reservations: signal(bookings), guestsError: signal(false), reservationsError: signal(false), loadingGuests: signal(false),
      guestToBook: signal(null), loadGuests: vi.fn(async () => {}), loadReservations: vi.fn(async () => {}), createGuest: vi.fn(), updateGuest: vi.fn()
    };
    booking = { rooms: signal([{ id: 1, room_number: '101' }]), loadRooms: vi.fn(), mergeGuests: vi.fn(async () => 1) };
    TestBed.configureTestingModule({
      imports: [GuestListComponent],
      providers: [{ provide: AdminService, useValue: admin }, { provide: BookingService, useValue: booking },
        { provide: AuthService, useValue: { currentUser: () => ({ role }) } }, { provide: Router, useValue: { navigateByUrl: vi.fn() } }]
    });
    fixture = TestBed.createComponent(GuestListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  beforeEach(() => { role = 'ADMIN'; vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => vi.restoreAllMocks());

  it('shows the first page, the rest on demand, and filters while typing', async () => {
    await setup([...Array(40)].map((_, i) => guest(i + 1, `Persona ${i + 1}`)));
    expect(cards()).toBe(GUESTS_PER_PAGE);
    click('[data-test=more]');
    expect(cards()).toBe(40);
    const input = el().querySelector('#guest-search') as HTMLInputElement;
    input.value = 'persona 40'; input.dispatchEvent(new Event('input')); fixture.detectChanges();
    expect(cards()).toBe(1);
  });

  it('a failed load says so instead of "no guests"', async () => {
    await setup([]);
    admin.guestsError.set(true); fixture.detectChanges();
    expect(el().textContent).toContain('No se pudieron cargar los huéspedes');
    expect(el().textContent).not.toContain('Aún no hay huéspedes');
  });

  it('opens the history and starts a reservation with that guest', async () => {
    await setup([guest(1, 'Ana Prueba')], [{ id: 9, guest_id: 1, room_id: 1, status: 'checked_out', check_in: '2026-11-01T00:00:00Z', check_out: '2026-11-02T00:00:00Z', total_amount: '500', amount_paid: '500', payment_status: 'paid' }]);
    click('[data-test=guest]');
    expect(el().querySelector('[data-test=detail]')?.textContent).toMatch(/Hab\. 101[\s\S]*Finalizada/);
    click('[data-test=book]');
    expect(admin.guestToBook().id).toBe(1);
    expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith('/dashboard/reservas');
  });

  it('merges only after confirming, keeping the chosen record', async () => {
    await setup([guest(1, 'Ana Prueba'), guest(2, 'Ana Prueba')]);
    click('[data-test=duplicates]');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const c = fixture.componentInstance, [group] = c.duplicates();
    c.setKeep(group, 2);
    await c.merge(group, group.cards[0]);
    expect(booking.mergeGuests).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await c.merge(group, group.cards[0]);
    expect(booking.mergeGuests).toHaveBeenCalledWith(2, 1);
  });

  it('reception does not see the merge tool, and nobody does while the reservations failed to load', async () => {
    role = 'EDITOR';
    await setup([guest(1, 'Ana Prueba'), guest(2, 'Ana Prueba')]);
    expect(el().querySelector('[data-test=duplicates]')).toBeNull();
    role = 'ADMIN'; TestBed.resetTestingModule();
    await setup([guest(1, 'Ana Prueba'), guest(2, 'Ana Prueba')]);
    admin.reservationsError.set(true);
    await fixture.componentInstance.reload(); fixture.detectChanges();
    expect(el().querySelector('[data-test=duplicates]')).toBeNull();
  });

  it('keeps the form open with the reason when saving fails, and refuses an empty name', async () => {
    await setup([guest(1, 'Ana Prueba')]);
    click('[data-test=new]');
    (el().querySelector('app-guest-form-modal form') as HTMLFormElement).dispatchEvent(new Event('submit')); fixture.detectChanges();
    expect(admin.createGuest).not.toHaveBeenCalled();
    expect(el().textContent).toContain('Escribe el nombre');
    admin.createGuest.mockRejectedValue(new Error('No se guardó'));
    fixture.componentInstance.formData.set({ full_name: 'Ana Prue' }); fixture.detectChanges();
    expect(el().querySelector('[data-test=similar]')?.textContent).toContain('Ana Prueba');
    (el().querySelector('app-guest-form-modal form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await new Promise(r => setTimeout(r)); fixture.detectChanges();
    expect(fixture.componentInstance.formOpen()).toBe(true);
    expect(el().textContent).toContain('No se guardó');
  });
});
