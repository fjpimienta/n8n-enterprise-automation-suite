import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AdminService } from '@features/admin/services/admin.service';
import { AssetService } from '@features/admin/services/asset.service';
import { BookingService } from '@features/booking/services/booking.service';
import { GatewayError } from '@features/finance/logic/gateway-error';
import { TenantService } from 'core-auth';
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
});
