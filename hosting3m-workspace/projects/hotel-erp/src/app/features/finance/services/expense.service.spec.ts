import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AdminService } from '@features/admin/services/admin.service';
import { TenantService } from 'core-auth';
import { GatewayError } from '../logic/gateway-error';
import { ExpenseService } from './expense.service';

describe('ExpenseService', () => {
  let service: ExpenseService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } },
        { provide: TenantService, useValue: { activeTenantId: () => 1 } },
      ],
    });
    service = TestBed.inject(ExpenseService);
    http = TestBed.inject(HttpTestingController);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('resolves when the gateway saves the expense', async () => {
    const p = service.createExpense({ description: 'Laundry', amount: 10 } as any);
    http.expectOne(r => r.url.endsWith('/hotel_expenses')).flush({ error: false, data: { id: 1 } });
    await expect(p).resolves.toBeUndefined();
  });

  it('rejects with the safe closed-period message when the gateway answers HTTP 200 with error: true', async () => {
    const p = service.createExpense({ description: 'Laundry', amount: 10 } as any);
    http.expectOne(r => r.url.endsWith('/hotel_expenses')).flush({ error: true, code: 'PERIOD_CLOSED', closed_through: '2026-10-31', message: 'x', data: null });
    await expect(p).rejects.toBeInstanceOf(GatewayError);
    await expect(Promise.reject(await p.catch(e => e))).rejects.toMatchObject({ message: 'El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.', code: 'PERIOD_CLOSED' });
  });

  it('never surfaces SQL text from an older gateway', async () => {
    const p = service.createExpense({ description: 'x', amount: 1 } as any);
    http.expectOne(r => r.url.endsWith('/hotel_expenses')).flush({ error: true, message: 'Failed query: INSERT INTO hotel_expenses (a) VALUES ($1)' });
    const e: any = await p.catch(err => err);
    expect(e.message).toBe('No se pudo guardar el gasto.');
  });
});
