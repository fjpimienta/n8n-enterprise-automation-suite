import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TenantService } from 'core-auth';
import { BookingService } from '@features/booking/services/booking.service';
import { StayDraftService } from '@features/booking/services/stay-draft.service';
import { HotelService } from '@features/dashboard/services/hotel.service';
import { addDays, todayInMexico } from '@features/finance/logic/cash-ledger';
import { AvailabilityNextComponent } from './availability-next.component';

const room = (id: number, id_company = 1) => ({ id, id_company, room_number: `10${id}`, type: 'DOBLE', status: 'available', cleaning_status: 'clean', price_night: '850.00' });

async function setup(options: { rooms?: any[]; check?: any } = {}) {
  const rooms = signal<any[]>(options.rooms ?? [room(1), room(2), room(3, 2)]);
  const check = options.check ?? vi.fn(async (_s: string, _e: string, all: any[]) => all.filter(r => r.id !== 2));
  const selectRoom = vi.fn(), navigate = vi.fn(async () => true);
  TestBed.configureTestingModule({
    imports: [AvailabilityNextComponent],
    providers: [
      { provide: BookingService, useValue: { rooms, loadingRooms: signal(false), loadRooms: vi.fn(), checkAvailability: check } },
      { provide: HotelService, useValue: { selectRoom } }, { provide: Router, useValue: { navigate } },
      { provide: TenantService, useValue: { activeTenantId: () => 1 } }
    ]
  });
  const f = TestBed.createComponent(AvailabilityNextComponent);
  const settle = async () => { f.detectChanges(); await f.whenStable(); f.detectChanges(); };
  await settle();
  return { f, check, selectRoom, navigate, settle, text: () => f.nativeElement.textContent as string };
}

describe('AvailabilityNextComponent', () => {
  const today = todayInMexico();

  it('searches tonight on arrival and leaves out rooms of another company', async () => {
    const { check, text } = await setup();
    expect(check.mock.calls[0].slice(0, 2)).toEqual([today, addDays(today, 1)]);
    expect(text()).toContain('1 libre de 2');
    expect(text()).toContain('Hab. 101');
    expect(text()).not.toContain('Hab. 103');
  });

  it('searches again when the dates change and shows the total of the stay', async () => {
    const { f, check, settle, text } = await setup();
    f.componentInstance.end.set(addDays(today, 3));
    await settle();
    expect(check).toHaveBeenLastCalledWith(today, addDays(today, 3), expect.anything());
    expect(text()).toContain('$2,550.00');
  });

  it('does not search with invalid dates nor keep the previous result', async () => {
    const { f, check, settle, text } = await setup();
    f.componentInstance.end.set(today);
    await settle();
    expect(check).toHaveBeenCalledTimes(1);
    expect(text()).toContain('La salida debe ser posterior');
    expect(text()).not.toContain('Hab. 101');
  });

  it('a late answer for other dates does not replace the current one', async () => {
    const answers: ((r: any[]) => void)[] = [];
    const { f, settle, text } = await setup({ check: vi.fn(() => new Promise(r => answers.push(r))) });
    f.componentInstance.end.set(addDays(today, 2));
    f.detectChanges();
    answers[1]([room(1)]);
    await settle();
    answers[0]([]);
    await settle();
    expect(text()).toContain('1 libre de 2');
  });

  it('a failed search says so instead of showing free or full rooms', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { text } = await setup({ check: vi.fn(async () => { throw new Error('down'); }) });
    expect(text()).toContain('No se pudo consultar la disponibilidad');
    expect(text()).not.toContain('libre');
  });

  it('says when the rooms could not be read', async () => {
    const { text, check } = await setup({ rooms: [] });
    expect(text()).toContain('No se pudieron leer las habitaciones');
    expect(check).not.toHaveBeenCalled();
  });

  it('"Reservar" hands the room and the dates to the reservation form', async () => {
    const { f, selectRoom, navigate } = await setup();
    f.nativeElement.querySelector('[data-test=free-room] button').click();
    await f.whenStable();
    expect(selectRoom).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    expect(TestBed.inject(StayDraftService).dates()).toEqual({ start: today, end: addDays(today, 1) });
    expect(navigate).toHaveBeenCalledWith(['/dashboard/reservas']);
  });
});
