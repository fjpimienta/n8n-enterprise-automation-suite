import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AdminService } from '@features/admin/services/admin.service';
import { TenantService } from 'core-auth';
import { GatewayError } from '../logic/gateway-error';
import { ExpenseService } from './expense.service';

describe('ExpenseService.correctPaymentMethod (H016)', () => {
  let service: ExpenseService;
  let http: HttpTestingController;
  let company: number | null;
  const good = { expenseId: 7, newMethod: 'Transferencia', reason: 'Se pagó por transferencia' };
  const model = (r: any) => r.url.endsWith('/hotel_expense_method_corrections');
  const tick = () => new Promise(r => setTimeout(r, 0));

  beforeEach(() => {
    company = 1;
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(),
        { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } },
        { provide: TenantService, useValue: { activeTenantId: () => company } }],
    });
    service = TestBed.inject(ExpenseService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('sends ONLY expense_id, new_method and reason (never a company, an actor or the old method)', async () => {
    const p = service.correctPaymentMethod(good, 'Efectivo');
    const req = http.expectOne(model);
    expect(req.request.body).toEqual({ operation: 'insert', fields: { expense_id: 7, new_method: 'Transferencia', reason: 'Se pagó por transferencia' } });
    expect(JSON.stringify(req.request.body)).not.toMatch(/id_company|old_method|corrected_by|actor/);
    req.flush({ error: false, data: [{ id: 1 }] });
    await expect(p).resolves.toBeUndefined();
  });

  it('rejects a missing or short reason BEFORE any request, with a Spanish message', async () => {
    for (const reason of [undefined, '', '   ', 'abcd']) {
      const e: any = await service.correctPaymentMethod({ ...good, reason }, 'Efectivo').catch(x => x);
      expect(e).toBeInstanceOf(GatewayError);
      expect(e.message).toBe('El motivo es obligatorio (mínimo 5 caracteres).');
    }
    http.expectNone(() => true);
  });

  it('rejects an unknown method and a no-op before any request', async () => {
    expect((await service.correctPaymentMethod({ ...good, newMethod: 'cash' }, 'Efectivo').catch(x => x)).message).toBe('Elige el método correcto.');
    expect((await service.correctPaymentMethod({ ...good, newMethod: 'Efectivo' }, 'Efectivo').catch(x => x)).message).toBe('El gasto ya tiene ese método de pago.');
    http.expectNone(() => true);
  });

  it('fails closed without an active company: no request at all', async () => {
    company = null;
    await expect(service.correctPaymentMethod(good, 'Efectivo')).rejects.toBeInstanceOf(GatewayError);
    http.expectNone(() => true);
  });

  it('shows a refusal answered as HTTP 200 with error: true as an error, never as success (reason rule at the database)', async () => {
    const p = service.correctPaymentMethod(good, 'Efectivo');
    http.expectOne(model).flush({ error: true, code: 'EXPENSE_METHOD_REASON_REQUIRED', message: 'El motivo es obligatorio (mínimo 5 caracteres).', data: null });
    const e: any = await p.catch(x => x);
    expect(e).toBeInstanceOf(GatewayError);
    expect(e.message).toBe('El motivo es obligatorio (mínimo 5 caracteres).');
  });

  it('keeps PERIOD_CLOSED for a correction in a closed period', async () => {
    const p = service.correctPaymentMethod(good, 'Efectivo');
    http.expectOne(model).flush({ error: true, code: 'PERIOD_CLOSED', closed_through: '2026-10-31', message: 'x', data: null });
    const e: any = await p.catch(x => x);
    expect(e).toBeInstanceOf(GatewayError);
    expect(e.code).toBe('PERIOD_CLOSED');
    expect(e.message).toBe('El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.');
  });

  it('maps a 403 and a model that is not served to clear Spanish messages', async () => {
    let p = service.correctPaymentMethod(good, 'Efectivo');
    http.expectOne(model).flush({ error: true, status: 403, message: 'Rol no autorizado' });
    expect(((await p.catch(x => x)) as Error).message).toBe('Solo el administrador puede corregir el método de pago.');
    p = service.correctPaymentMethod(good, 'Efectivo');
    http.expectOne(model).flush({ error: true, status: 404, code: 'MODEL_NOT_ALLOWED', message: 'Modelo no disponible.' });
    expect(((await p.catch(x => x)) as Error).message).toBe('Esta función aún no está habilitada en el servidor.');
    p = service.correctPaymentMethod(good, 'Efectivo');
    http.expectOne(model).flush({ message: 'forbidden' }, { status: 403, statusText: 'Forbidden' });
    const e: any = await p.catch(x => x);
    expect(e).toBeInstanceOf(GatewayError);
    expect(e).not.toBeInstanceOf(HttpErrorResponse);
    expect(e.message).toBe('Solo el administrador puede corregir el método de pago.');
  });

  it('never shows SQL from an older gateway', async () => {
    const p = service.correctPaymentMethod(good, 'Efectivo');
    http.expectOne(model).flush({ error: true, message: 'Failed query: INSERT INTO hotel_expense_method_corrections (a) VALUES ($1)' });
    expect(((await p.catch(x => x)) as Error).message).toBe('No se pudo corregir el método de pago.');
  });

  it('turns the loading flag off after a failure', async () => {
    const p = service.correctPaymentMethod(good, 'Efectivo');
    await tick();
    expect(service.loading()).toBe(true);
    http.expectOne(model).flush({ error: true, message: 'x' });
    await p.catch(() => undefined);
    expect(service.loading()).toBe(false);
  });

  it('does not change how an expense is created or its other edits (no method correction involved)', async () => {
    const p = service.createExpense({ description: 'Laundry', amount: 10 } as any);
    const req = http.expectOne(r => r.url.endsWith('/hotel_expenses'));
    expect(req.request.body.operation).toBe('insert');
    req.flush({ error: false, data: [{ id: 1 }] });
    await expect(p).resolves.toBeUndefined();
  });
});
