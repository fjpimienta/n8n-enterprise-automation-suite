import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';
import { AUTH_ENV_CONFIG, AuthService, TenantContext, tenantInterceptor, TenantService } from 'core-auth';
import { environment } from '@env/environment';
import { AdminService } from './admin.service';

const company = (id_company: number): TenantContext => ({
  id_company, company_name: `Company ${id_company}`, role: 'ADMIN', industry: 'GANADERIA', business_type: 'LIVESTOCK'
});
const request = (id: string, id_company: number, estado: string) => ({ id, id_company, estado, fecha_solicitud: '2026-12-01T10:00:00' });
const member = (email: string, id_company: number) => ({ email, id_company, names: email });

describe('AdminService across a company change and logout (#1116)', () => {
  let service: AdminService;
  let tenants: TenantService;
  let http: HttpTestingController;
  let sessionEvents: Subject<{ type: string }>;

  const next = (model: string) => http.expectOne(r => r.url.endsWith(`/${model}`));
  const ok = (data: unknown[]) => ({ error: false, operation: 'getall', message: '', data });

  beforeEach(() => {
    localStorage.clear();
    sessionEvents = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([tenantInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getSessionState: () => 'valid', sessionEvents$: sessionEvents, currentUser: signal(null) } },
        {
          provide: AUTH_ENV_CONFIG,
          useValue: { apiUrl_crud: environment.apiUrl_crud, apiUrl_token: 'https://token.example.test', apiUrl_ai: '', system_id: 'agro_erp' }
        }
      ]
    });
    tenants = TestBed.inject(TenantService);
    tenants.setActiveTenant(company(1));
    service = TestBed.inject(AdminService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  function loadCompanyOne() {
    service.loadMembers();
    next('company_members').flush(ok([member('a@one.test', 1)]));
    service.loadAuthorizations();
    next('pending_authorizations').flush(ok([request('p1', 1, 'PENDIENTE'), request('h1', 1, 'APROBADO')]));
    expect([service.members().length, service.pendingAuthorizations().length, service.authorizationHistory().length]).toEqual([1, 1, 1]);
  }
  const expectEmpty = () => {
    expect(service.members()).toEqual([]);
    expect(service.pendingAuthorizations()).toEqual([]);
    expect(service.authorizationHistory()).toEqual([]);
  };

  it('clears every company list in the same call that changes the company', () => {
    loadCompanyOne();
    tenants.setActiveTenant(company(2));
    expectEmpty();
  });

  it('clears every list on logout, the company catalog included', () => {
    loadCompanyOne();
    service.companies.set([{ id_company: 1 } as any]);
    sessionEvents.next({ type: 'logout' });
    expectEmpty();
    expect(service.companies()).toEqual([]);
  });

  it('discards late answers of the previous company', () => {
    service.loadMembers();
    service.loadAuthorizations();
    const lateMembers = next('company_members');
    const lateRequests = next('pending_authorizations');
    expect(lateRequests.request.headers.get('x-tenant-id')).toBe('1');

    tenants.setActiveTenant(company(2));
    service.loadAuthorizations();
    const current = next('pending_authorizations');
    expect(current.request.headers.get('x-tenant-id')).toBe('2');
    current.flush(ok([request('h2', 2, 'RECHAZADO')]));

    lateMembers.flush(ok([member('a@one.test', 1)]));
    lateRequests.flush(ok([request('p1', 1, 'PENDIENTE'), request('h1', 1, 'APROBADO')]));

    expect(service.members()).toEqual([]);
    expect(service.pendingAuthorizations()).toEqual([]);
    expect(service.authorizationHistory().map(r => r.id)).toEqual(['h2']);
  });

  it('discards an answer that arrives after a round trip to another company', () => {
    service.loadAuthorizations();
    const late = next('pending_authorizations');
    tenants.setActiveTenant(company(2));
    tenants.setActiveTenant(company(1));
    late.flush(ok([request('h1', 1, 'APROBADO')]));
    expect(service.authorizationHistory()).toEqual([]);
  });

  it('shows the error and nothing of the previous company when the new load fails', () => {
    loadCompanyOne();
    tenants.setActiveTenant(company(2));
    service.loadMembers();
    next('company_members').flush('down', { status: 500, statusText: 'Server Error' });
    service.loadAuthorizations();
    next('pending_authorizations').flush('down', { status: 500, statusText: 'Server Error' });
    expectEmpty();
    expect(service.membersError()).toContain('No se pudo conectar');
    expect(service.authorizationError()).toContain('No se pudo conectar');
    expect([service.loadingMembers(), service.loadingAuthorizations()]).toEqual([false, false]);
  });
});
