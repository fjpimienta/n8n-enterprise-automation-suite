import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AdminService } from '@features/admin/services/admin.service';
import { EMPTY_FILTERS } from '../logic/audit-log';
import { AuditLogService } from './audit-log.service';

describe('AuditLogService', () => {
  let service: AuditLogService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } }],
    });
    service = TestBed.inject(AuditLogService);
    http = TestBed.inject(HttpTestingController);
  });

  const answer = async (f: any, body: any) => {
    const p = service.load(f);
    const req = http.expectOne(r => r.url.endsWith('/hotel_audit_log'));
    const sent = req.request.body;
    req.flush(body);
    return { result: await p, sent };
  };

  it('reads only: getall, sorted by occurred_at, never sending a company', async () => {
    const { result, sent } = await answer({ ...EMPTY_FILTERS, table: 'hotel_expenses', from: '2026-10-01' }, { data: [{}] });
    expect(sent.operation).toBe('getall');
    expect(sent.sort_by).toBe('occurred_at');
    expect(JSON.stringify(sent)).not.toContain('id_company');
    expect(sent.filters).toEqual({ table_name: 'hotel_expenses', occurred_at: { _gte: '2026-09-30' } });
    expect(result).toEqual({ status: 'ok', entries: [] });
  });

  it('refuses a response that mixes companies', async () => {
    const { result } = await answer(EMPTY_FILTERS, { data: [{ id: 1, id_company: 1 }, { id: 2, id_company: 2 }] });
    expect(result.status).toBe('mixed_companies');
  });

  it('maps a not-served model and a 403 to explicit states', async () => {
    expect((await answer(EMPTY_FILTERS, { error: true, code: 'MODEL_NOT_ALLOWED' })).result.status).toBe('unavailable');
    expect((await answer(EMPTY_FILTERS, { error: true, status: 403, message: 'Acceso denegado' })).result.status).toBe('forbidden');
  });

  it('throws a gateway error carried by HTTP 200', async () => {
    const p = service.load(EMPTY_FILTERS);
    http.expectOne(r => r.url.endsWith('/hotel_audit_log')).flush({ error: true, message: 'boom' });
    await expect(p).rejects.toThrow('boom');
  });
});
