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

  it('merges the marked records only after confirming, into the chosen one', async () => {
    await setup([guest(1, 'Ana Prueba'), guest(2, 'Ana Prueba'), guest(3, 'Ana Prueba')]);
    click('[data-test=duplicates]');
    const c = fixture.componentInstance;
    expect(c.markedTotal()).toBe(0); // two words: the person decides
    c.setKeep(c.review()[0], 2);
    fixture.detectChanges();
    click('[data-test=mark-all]');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await c.mergeMarked(c.review());
    expect(booking.mergeGuests).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await c.mergeMarked(c.review());
    expect(booking.mergeGuests.mock.calls).toEqual([[2, 1], [2, 3]]);
  });

  it('one button merges the safe records of every group and leaves the unmarked ones', async () => {
    await setup([guest(1, 'Ana Prueba Demo'), guest(2, 'Ana Prueba Demo'), guest(3, 'Ana Prueba Demo'), guest(4, 'Luz Ejemplo Demo'), guest(5, 'Luz Ejemplo Demo')]);
    click('[data-test=duplicates]');
    (el().querySelectorAll('[data-test=mark]')[0] as HTMLInputElement).click(); // #2 is another person
    fixture.detectChanges();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    click('[data-test=merge-all]');
    await vi.waitFor(() => expect(fixture.componentInstance.progress()).toBeNull());
    expect(booking.mergeGuests.mock.calls).toEqual([[1, 3], [4, 5]]);
    expect(admin.loadGuests).toHaveBeenCalledTimes(2); // on open and once at the end
  });

  it('stops at the first failure, says where, and keeps the choice of record', async () => {
    await setup([1, 2, 3, 4].map(id => guest(id, 'Ana Prueba Demo')));
    click('[data-test=duplicates]');
    const c = fixture.componentInstance;
    c.setKeep(c.review()[0], 4);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    booking.mergeGuests.mockResolvedValueOnce(1).mockRejectedValueOnce(new Error('No se movió'));
    await c.mergeMarked(c.review());
    fixture.detectChanges();
    expect(booking.mergeGuests).toHaveBeenCalledTimes(2);
    expect(c.mergeError()).toContain('#2');
    expect(c.notice()).toContain('1 de 3');
    expect(c.review()[0].keep.id).toBe(4);
    expect(c.reviewing()).toBe(true);
  });

  it('"Detener" and leaving the screen finish the record in progress and go no further', async () => {
    for (const stop of [() => click('[data-test=stop]'), () => fixture.destroy()]) {
      TestBed.resetTestingModule();
      await setup([1, 2, 3].map(id => guest(id, 'Ana Prueba Demo')));
      click('[data-test=duplicates]');
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      let finish!: (n: number) => void;
      booking.mergeGuests.mockImplementation(() => new Promise<number>(r => (finish = r)));
      const p = fixture.componentInstance.mergeMarked(fixture.componentInstance.review());
      fixture.detectChanges();
      stop();
      finish(1);
      await p;
      expect(booking.mergeGuests).toHaveBeenCalledTimes(1);
    }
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
