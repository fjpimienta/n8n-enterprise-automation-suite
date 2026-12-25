import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AUTH_ENV_CONFIG, AuthService, TenantService } from 'core-auth';
import { CattleApiService, UNCONFIRMED_EXPENSE_MESSAGE } from './cattle-api.service';

describe('CattleApiService.createExpense', () => {
  function send(body: object | null) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AUTH_ENV_CONFIG, useValue: { apiUrl_crud: 'https://example.invalid/crud' } },
        { provide: AuthService, useValue: {} },
        { provide: TenantService, useValue: { activeTenantId: () => '5' } }
      ]
    });
    const result = TestBed.inject(CattleApiService).createExpense({ amount: 10 });
    const req = TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/cattle_expenses'));
    expect(req.request.body.fields.tenant_id).toBe(5);
    req.flush(body);
    return result;
  }

  it('does not take an empty HTTP 200 as saved', async () => {
    await expect(send(null)).rejects.toThrow(UNCONFIRMED_EXPENSE_MESSAGE);
  });

  it('throws the gateway message of an error:true answer', async () => {
    await expect(send({ error: true, message: 'Monto inválido' })).rejects.toThrow('Monto inválido');
  });

  it('resolves when the gateway confirms the insert', async () => {
    await expect(send({ error: false, data: [{ id: 'e1' }] })).resolves.toBeUndefined();
  });
});
