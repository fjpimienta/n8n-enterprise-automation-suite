import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '@features/admin/services/admin.service';
import { TenantService } from 'core-auth';
import { ShiftCutService } from './shift-cut.service';

const open = {
  id_company: 12, previous_id: null, opened_at: null, opening_cash: 0, cash_in: 0, cash_in_count: 0, cash_out: 0, cash_out_count: 0, cancelled_cash: 0, late_cash: 0, expected_cash: null,
};
const request = { previous_id: null, expected_cash: null, counted_cash: 500, withdrawn_cash: 0, note: null };

describe('ShiftCutService', () => {
  let service: ShiftCutService;
  let http: HttpTestingController;
  let company: number | null;

  beforeEach(() => {
    company = 12;
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(),
        { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } },
        { provide: TenantService, useValue: { activeTenantId: () => company } }],
    });
    service = TestBed.inject(ShiftCutService);
    http = TestBed.inject(HttpTestingController);
  });

  const at = (model: string) => http.expectOne(r => r.url.endsWith(`/${model}`));

  it('reads the open shift and the history without sending a company', async () => {
    const p = service.load();
    const a = at('hotel_shift_open'); const b = at('hotel_shift_cuts');
    expect(JSON.stringify([a.request.body, b.request.body])).not.toContain('id_company');
    a.flush({ data: [open] }); b.flush({ data: [{}] });
    expect(await p).toMatchObject({ status: 'ok', cuts: [], shift: { expected: null } });
  });

  it('says it is not enabled when the gateway does not serve the model', async () => {
    const p = service.load();
    at('hotel_shift_open').flush({ error: true, code: 'MODEL_NOT_ALLOWED' }, { status: 404, statusText: 'x' });
    at('hotel_shift_cuts').flush({ data: [{}] });
    expect(await p).toEqual({ status: 'unavailable' });
  });

  it('refuses rows of another company, no company and gateway errors', async () => {
    let p: Promise<unknown> = service.load();
    at('hotel_shift_open').flush({ data: [{ ...open, id_company: 13 }] }); at('hotel_shift_cuts').flush({ data: [{}] });
    expect(await p).toEqual({ status: 'mixed_companies' });
    p = service.load();
    at('hotel_shift_open').flush(null); at('hotel_shift_cuts').flush({ data: [{}] });
    await expect(p).rejects.toThrow('No se pudo leer');
    company = null;
    expect(await service.load()).toEqual({ status: 'no_tenant' });
  });

  it('saves, and tells a stale cut from a refusal; an empty answer is never a success', async () => {
    const cases: [any, string][] = [[{ data: { id: 1 } }, 'done'], [{ error: true, code: 'SHIFT_CHANGED', message: 'Hubo movimientos nuevos.' }, 'changed'],
      [{ error: true, code: 'SHIFT_NOTE_REQUIRED', message: 'Hay una diferencia.' }, 'refused'], [null, 'refused']];
    for (const [answer, status] of cases) {
      const p = service.save(request);
      const req = at('hotel_shift_cuts');
      expect(req.request.body).toEqual({ operation: 'insert', fields: request });
      req.flush(answer);
      expect((await p).status).toBe(status);
    }
  });
});
