import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TenantService } from 'core-auth';

import { AdminService } from './admin.service';

const rows = (from: number, n: number, company: number | null = 1) =>
  Array.from({ length: n }, (_, i) => (company === null ? { id: from + i } : { id: from + i, id_company: company }));

describe('AdminService', () => {
  let service: AdminService;
  let http: HttpTestingController;
  let tenant: number | null;

  beforeEach(() => {
    tenant = 1;
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: TenantService, useValue: { activeTenantId: () => tenant } }]
    });
    service = TestBed.inject(AdminService);
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(window, 'alert').mockImplementation(() => {});
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  /** Answers the next getall of hotel_bookings (waits for the service to send it). */
  const answer = async (body: any): Promise<any> => {
    for (let i = 0; i < 50; i++) {
      const hit = http.match(r => r.url.endsWith('/hotel_bookings'));
      if (hit.length) { hit[0].flush(body); return hit[0].request.body; }
      await new Promise(r => setTimeout(r));
    }
    throw new Error('no request');
  };

  describe('loadReservations (pagination)', () => {
    it('single page: sends limit 2000, offset 0, sort by id and the company filter', async () => {
      const done = service.loadReservations();
      const body = await answer({ data: rows(1, 50) });
      await done;
      expect(body).toMatchObject({ operation: 'getall', limit: 2000, offset: 0, sort_by: 'id', filters: { id_company: 1 } });
      expect(service.reservations()).toHaveLength(50);
      expect(service.loadingReservations()).toBe(false);
    });

    it('multiple pages: keeps asking with offset 2000 until a short page, then merges (1609 > cap case)', async () => {
      const done = service.loadReservations();
      const first = await answer({ data: rows(1, 2000) });
      const second = await answer({ data: rows(2001, 1609) });
      await done;
      expect([first.offset, second.offset]).toEqual([0, 2000]);
      expect(service.reservations()).toHaveLength(3609);
    });

    it('exact multiple of the limit: one more (empty) request, nothing duplicated', async () => {
      const done = service.loadReservations();
      await answer({ data: rows(1, 2000) });
      const last = await answer({ data: [{}] }); // the gateway answers an empty page as [{}]
      await done;
      expect(last.offset).toBe(2000);
      expect(service.reservations()).toHaveLength(2000);
    });

    it('ceiling: stops after 20 pages, keeps the rows and logs a clear warning', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const done = service.loadReservations();
      for (let p = 0; p < 20; p++) await answer({ data: rows(p * 2000 + 1, 2000) });
      await done;
      http.expectNone(() => true);
      expect(service.reservations()).toHaveLength(40000);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('tope de 20 páginas'));
    });

    it('drops rows of another tenant, rows without company and the empty marker', async () => {
      const done = service.loadReservations();
      await answer({ data: [...rows(1, 3), ...rows(10, 2, 2), ...rows(20, 1, null), {}] });
      await done;
      expect(service.reservations().map(r => r.id)).toEqual([1, 2, 3]);
    });

    it('a failed page keeps the previous list and warns (no partial list)', async () => {
      service.reservations.set([{ id: 99, id_company: 1 }]);
      const done = service.loadReservations();
      await answer({ data: rows(1, 2000) });
      await answer({ error: true, message: 'db down' });
      await done;
      expect(service.reservations()).toEqual([{ id: 99, id_company: 1 }]);
      expect(window.alert).toHaveBeenCalled();
      expect(service.loadingReservations()).toBe(false);
      expect(service.reservationsError()).toBe(true);

      const again = service.loadReservations();
      await answer({ data: rows(1, 1) });
      await again;
      expect(service.reservationsError()).toBe(false);
    });

    it('an empty body (failed n8n run) is an error, not an empty list', async () => {
      service.reservations.set([{ id: 99, id_company: 1 }]);
      const done = service.loadReservations();
      await answer(null);
      await done;
      expect(service.reservationsError()).toBe(true);
      expect(service.reservations()).toHaveLength(1);
    });

    it('without an active company nothing is requested and the list is emptied (fail-closed)', async () => {
      tenant = null;
      service.reservations.set([{ id: 1, id_company: 1 }]);
      await service.loadReservations();
      http.expectNone(() => true);
      expect(service.reservations()).toEqual([]);
    });
  });
});
