import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { environment } from '@env/environment';
import { AuthService } from 'core-auth';
import { accessRevokedInterceptor } from './access-revoked.interceptor';

describe('accessRevokedInterceptor', () => {
  let logouts: number;
  let routes: unknown[];
  let failed: unknown;

  beforeEach(() => {
    logouts = 0; routes = []; failed = undefined;
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(withInterceptors([accessRevokedInterceptor])), provideHttpClientTesting(),
      { provide: AuthService, useValue: { logout: () => { logouts++; } } },
      { provide: Router, useValue: { navigate: (...args: unknown[]) => { routes.push(args); return Promise.resolve(true); } } },
    ] });
  });

  const answer = (url: string, body: object, status: number) => {
    TestBed.inject(HttpClient).post(url, {}).subscribe({ error: e => { failed = e; } });
    TestBed.inject(HttpTestingController).expectOne(url).flush(body, { status, statusText: 'x' });
  };
  const crud = `${environment.apiUrl_crud}/hotel_rooms`;

  it.each(['ACCESS_REVOKED', 'TENANT_FORBIDDEN'])('closes the session on %s and explains why, and the caller still gets the error', (code) => {
    answer(crud, { code, message: 'x' }, 403);
    expect(logouts).toBe(1);
    expect(routes).toEqual([[['/login'], { queryParams: { motivo: 'acceso-retirado' } }]]);
    expect(failed).toBeTruthy();
  });

  it('keeps the session on any other refusal and on other services', () => {
    answer(crud, { code: 'SECURITY_VALIDATION' }, 403);
    answer(crud, { code: 'ACCESS_REVOKED' }, 401);
    answer('https://other.example.test/x', { code: 'ACCESS_REVOKED' }, 403);
    expect(logouts).toBe(0);
    expect(routes).toEqual([]);
  });
});
