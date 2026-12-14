import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TenantService } from 'core-auth';
import { AdminService } from '@features/admin/services/admin.service';
import { CalendarService } from './calendar.service';

describe('CalendarService', () => {
  let service: CalendarService;
  let http: HttpTestingController;
  let tenant: number | null;
  const row = (o: Record<string, unknown> = {}) => ({ id: 1, id_company: 1, room_id: 10, status: 'confirmed', check_in: '2026-12-16', check_out: '2026-12-18', ...o });

  beforeEach(() => {
    tenant = 1;
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(),
        { provide: TenantService, useValue: { activeTenantId: () => tenant } },
        { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } }]
    });
    service = TestBed.inject(CalendarService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const flush = async (cond: (b: any) => boolean, body: any) => {
    for (let i = 0; i < 20; i++) {
      const m = http.match(r => cond(r.body));
      if (m.length) { m[0].flush(body); return m[0].request.body; }
      await Promise.resolve(); await new Promise(r => setTimeout(r));
    }
    throw new Error('request not seen');
  };

  it('sends the date range and the in-house filter, both with id_company, and merges them', async () => {
    const p = service.load('2026-12-14', 14);
    const range: any = await flush(b => b.filters.check_in, { data: [row(), row({ id: 2, id_company: 2 })] });
    expect(range.filters).toEqual({ check_in: { _lte: '2026-12-28' }, check_out: { _gte: '2026-12-13' }, id_company: 1 });
    expect(range).toMatchObject({ operation: 'getall', sort_by: 'id', limit: 2000, offset: 0 });
    const house: any = await flush(b => b.filters.status === 'checked_in', { data: [row({ id: 3, status: 'checked_in', check_in: '2026-12-10', check_out: '2026-12-15' }), row()] });
    expect(house.filters).toEqual({ status: 'checked_in', id_company: 1 });
    await p;
    expect(service.state()).toBe('ok');
    expect(service.bookings().map(b => b.id).sort()).toEqual([1, 3]); // company 2 dropped, duplicate merged
  });

  it('drops rows of another company and rows without id_company', async () => {
    const p = service.load('2026-12-14', 14);
    await flush(b => b.filters.check_in, { data: [row({ id: 2, id_company: 2 }), row({ id: 3, id_company: undefined })] });
    await flush(b => b.filters.status, { data: [{}] });
    await p;
    expect(service.bookings()).toEqual([]);
  });

  it('without an active company it reads nothing', async () => {
    tenant = null;
    await service.load('2026-12-14', 14);
    expect(service.state()).toBe('no_tenant');
    http.expectNone(() => true);
  });

  it('an error:true answer is an error, not an empty calendar', async () => {
    const p = service.load('2026-12-14', 14);
    await flush(b => b.filters.check_in, { error: true, message: 'boom' });
    await p;
    expect(service.state()).toBe('error');
    expect(service.errorMessage()).toBe('boom');
    expect(service.bookings()).toEqual([]);
  });

  it('a stale answer from a previous window is ignored', async () => {
    const first = service.load('2026-12-14', 14);
    const second = service.load('2026-12-28', 14);
    await flush(b => b.filters.check_in?._lte === '2026-12-28', { data: [row()] });
    await flush(b => b.filters.status, { data: [{}] });
    await flush(b => b.filters.check_in?._lte === '2027-01-11', { data: [row({ id: 9, check_in: '2026-12-30', check_out: '2027-01-01' })] });
    await flush(b => b.filters.status, { data: [{}] });
    await Promise.all([first, second]);
    expect(service.bookings().map(b => b.id)).toEqual([9]);
  });
});
