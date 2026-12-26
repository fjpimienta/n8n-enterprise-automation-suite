import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AdminService } from '@features/admin/services/admin.service';
import { AssetService } from '@features/admin/services/asset.service';
import { BookingService } from '@features/booking/services/booking.service';
import { GatewayError } from '@features/finance/logic/gateway-error';
import { ExpenseService } from '@features/finance/services/expense.service';
import { AuthService, TenantService } from 'core-auth';
import { TicketResolutionService } from '../../../next/maintenance/ticket-resolution.service';
import { HotelService } from './hotel.service';
import { MaintenanceService } from './maintenance.service';

/** The gateway reports failures as HTTP 200, with `error: true` or with no body: no write may take them as success. */
describe('writes reject a failed gateway answer', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } },
        { provide: BookingService, useValue: {} },
        { provide: AuthService, useValue: { currentUser: () => null } },
        { provide: TenantService, useValue: { activeTenantId: () => 1 } }
      ]
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const hotel = () => TestBed.inject(HotelService);
  const maintenance = () => TestBed.inject(MaintenanceService);
  const writes: [string, () => Promise<unknown>][] = [
    ['createTicket', () => maintenance().createTicket({ room_id: 1 })],
    ['updateTicket', () => maintenance().updateTicket(1, { status: 'RESOLVED' })],
    ['updateRoomMaintenance', () => hotel().updateRoomMaintenance(1)],
    ['finishMaintenance', () => hotel().finishMaintenance(1)],
    ['updateRoomStatus', () => firstValueFrom(hotel().updateRoomStatus(1, 'clean'))],
    ['saveChecklist', () => firstValueFrom(hotel().saveChecklist(1, {}, ''))],
    ['updateChecklist', () => firstValueFrom(hotel().updateChecklist(1, {}, ''))],
    ['saveAsset', () => TestBed.inject(AssetService).saveAsset({ name: 'TV' }, 1)]
  ];

  for (const [name, write] of writes) {
    it(`${name}: error, empty answer and success`, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      let check = expect(write()).rejects.toThrow('Sin permiso');
      http.expectOne(() => true).flush({ error: true, message: 'Sin permiso' });
      await check;
      check = expect(write()).rejects.toBeInstanceOf(GatewayError);
      http.expectOne(() => true).flush(null);
      await check;
      const ok = expect(write()).resolves.toBeDefined();
      http.expectOne(() => true).flush({ data: [{ id: 1 }] });
      await ok;
    });
  }

  const reads: [string, () => Promise<unknown>][] = [
    ['tickets', () => maintenance().getTickets({ room_id: 1 })],
    ['tickets before freeing a room', () => TestBed.inject(TicketResolutionService).loadRoomTickets(1)],
    ['inventory', () => TestBed.inject(AssetService).getAssets()],
    ['inventory of a room', () => TestBed.inject(AssetService).getAssetsByRoom(1)],
    ['expenses of a room', () => TestBed.inject(ExpenseService).getExpensesByRoom(1)]
  ];

  for (const [name, read] of reads) {
    it(`${name}: a failed read is never an empty list`, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      for (const body of [null, { error: true, message: 'Sin permiso' }, { data: null }]) {
        const check = expect(read()).rejects.toThrow();
        http.expectOne(() => true).flush(body);
        await check;
      }
      const empty = expect(read()).resolves.toEqual([]);
      http.expectOne(() => true).flush({ error: false, data: [{}] });
      await empty;
    });
  }

  it("today's round: a failed read is an error and can be retried, no round is null", async () => {
    const read = () => firstValueFrom(hotel().getTodayChecklist(1));
    let check: Promise<void> = expect(read()).rejects.toBeInstanceOf(GatewayError);
    http.expectOne(() => true).flush(null);
    await check;
    check = expect(read()).resolves.toBeNull();
    http.expectOne(() => true).flush({ error: false, data: [{}] });
    await check;
  });
});
