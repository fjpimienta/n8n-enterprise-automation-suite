import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AdminService } from '@features/admin/services/admin.service';
import { TenantService } from 'core-auth';
import { PeriodCloseService } from './period-close.service';

describe('PeriodCloseService', () => {
  let service: PeriodCloseService;
  let http: HttpTestingController;
  let company: number | null;

  beforeEach(() => {
    company = 12;
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(),
        { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } },
        { provide: TenantService, useValue: { activeTenantId: () => company } }],
    });
    service = TestBed.inject(PeriodCloseService);
    http = TestBed.inject(HttpTestingController);
  });

  const url = (r: any) => r.url.endsWith('/hotel_period_closes');

  it('reads with getall and never sends a company', async () => {
    const p = service.load();
    const req = http.expectOne(url);
    expect(req.request.body.operation).toBe('getall');
    expect(JSON.stringify(req.request.body)).not.toContain('id_company');
    req.flush({ data: [{}] });
    expect(await p).toEqual({ status: 'ok', entries: [] });
  });

  it('fails closed without an active company: no request at all', async () => {
    company = null;
    expect(await service.load()).toEqual({ status: 'no_tenant' });
    expect((await service.submit({ action: 'CLOSE', closed_through: '2026-10-31', reason: null })).status).toBe('refused');
    http.expectNone(url);
  });

  it('refuses rows of another company', async () => {
    const p = service.load();
    http.expectOne(url).flush({ data: [{ id: 1, id_company: 1, action: 'CLOSE' }] });
    expect((await p).status).toBe('mixed_companies');
  });

  it('maps not-served and 403 to explicit states', async () => {
    let p = service.load();
    http.expectOne(url).flush({ error: true, code: 'MODEL_NOT_ALLOWED' });
    expect((await p).status).toBe('unavailable');
    p = service.load();
    http.expectOne(url).flush({ error: true, status: 403, message: 'Acceso denegado' });
    expect((await p).status).toBe('forbidden');
  });

  it('inserts only action, closed_through and reason', async () => {
    const p = service.submit({ action: 'REOPEN', closed_through: '2026-09-30', reason: 'Corregir gasto' });
    const req = http.expectOne(url);
    expect(req.request.body).toEqual({ operation: 'insert', fields: { action: 'REOPEN', closed_through: '2026-09-30', reason: 'Corregir gasto' } });
    req.flush({ error: false, data: { id: 3 } });
    expect(await p).toEqual({ status: 'done' });
  });

  it('turns a database refusal (HTTP 200, error: true) into a safe message, never a success', async () => {
    const p = service.submit({ action: 'CLOSE', closed_through: '2026-10-31', reason: null });
    http.expectOne(url).flush({ error: true, code: 'PERIOD_ADMIN_ONLY', message: 'x' });
    const r: any = await p;
    expect(r.status).toBe('refused');
    expect(r.message).toContain('administrador');
  });
});
