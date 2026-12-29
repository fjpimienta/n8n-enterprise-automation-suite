import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { AUTH_ENV_CONFIG, AuthService, TenantContext, TenantService } from 'core-auth';
import { isOfflineGraceConfigured, isOfflineGraceEnabled } from '@core/utils/offline-grace-config.util';
import { CompanyRollout } from '@core/utils/company-rollout.util';
import { CLOCK_TOLERANCE_MS, isClockRolledBack, noteClock, resetClock } from '@core/utils/clock-guard.util';
import { OFFLINE_GRACE_ENABLED_COMPANIES, withOfflineGrace } from './offline-grace.config';

const NOW = Date.UTC(2026, 11, 30, 12, 0, 0);
const HOUR = 3_600_000;
const base = { apiUrl_crud: 'https://api.test/crud', apiUrl_token: 'https://api.test/token', apiUrl_ai: '' };
const company = (id_company: number): TenantContext =>
  ({ id_company, company_name: `C${id_company}`, role: 'ADMIN', industry: 'Ganadería', business_type: 'LIVESTOCK' });
const b64url = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

describe('offline window by company (real core-auth services)', () => {
  /** Signs in at `NOW` with an 8 h token, companies 3 and 5 available and `active` selected. */
  function setup(companies: CompanyRollout, active = 3) {
    localStorage.setItem('authToken', `${b64url({})}.${b64url({ user: 'ana', id_company: 3, exp: (NOW + 8 * HOUR) / 1000 })}.sig`);
    localStorage.setItem('user_tenants', JSON.stringify([company(3), company(5)]));
    localStorage.setItem('active_tenant_context', JSON.stringify(company(active)));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        {
          provide: AUTH_ENV_CONFIG,
          useFactory: (t: TenantService) => withOfflineGrace(base, companies, () => t.activeTenantId()),
          deps: [TenantService],
        },
      ],
    });
    return { auth: TestBed.inject(AuthService), tenants: TestBed.inject(TenantService), config: TestBed.inject(AUTH_ENV_CONFIG) };
  }
  const at = (hours: number, extraMs = 0) => vi.setSystemTime(NOW + hours * HOUR + extraMs);

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('is on only for the test companies', () => {
    expect(OFFLINE_GRACE_ENABLED_COMPANIES).toEqual([3, 10]);
  });

  it('company on: valid for 8 h, PIN until hour 24, expired after that', () => {
    const { auth } = setup([3]);
    at(8);
    expect(auth.getSessionState()).toBe('valid');
    at(8, 1000);
    expect(auth.getSessionState()).toBe('grace');
    at(24);
    expect(auth.getSessionState()).toBe('grace');
    at(24, 1000);
    expect(auth.getSessionState()).toBe('expired');
  });

  it('company off: expires at 8 h, as before', () => {
    const { auth, config } = setup([3], 5);
    at(8, 1000);
    expect(auth.getSessionState()).toBe('expired');
    expect(isOfflineGraceEnabled(config)).toBe(false);
    expect(isOfflineGraceConfigured(config)).toBe(true);
  });

  it('empty list: neither enabled nor configured, so nothing is wired', () => {
    const { config } = setup([]);
    expect(isOfflineGraceEnabled(config)).toBe(false);
    expect(isOfflineGraceConfigured(config)).toBe(false);
  });

  it('follows the active company, and is off without one', () => {
    const { auth, tenants, config } = setup([3], 5);
    at(9);
    tenants.setActiveTenant(company(3));
    expect(auth.getSessionState()).toBe('grace');
    tenants.clearContext();
    expect(isOfflineGraceEnabled(config)).toBe(false);
    expect(isOfflineGraceConfigured(config)).toBe(true);
  });

  it('setting the clock back closes the window', () => {
    const { auth } = setup([3]);
    at(20);
    noteClock();
    at(10);
    expect(auth.getSessionState()).toBe('expired');
  });
});

describe('clock guard', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('without a mark nothing is rolled back', () => expect(isClockRolledBack(NOW)).toBe(false));

  it('tolerates small corrections and the mark never moves back by itself', () => {
    noteClock(NOW);
    noteClock(NOW - HOUR);
    expect(isClockRolledBack(NOW - CLOCK_TOLERANCE_MS)).toBe(false);
    expect(isClockRolledBack(NOW - CLOCK_TOLERANCE_MS - 1)).toBe(true);
  });

  it('a login accepts a corrected clock', () => {
    noteClock(NOW);
    resetClock(NOW - HOUR);
    expect(isClockRolledBack(NOW - HOUR)).toBe(false);
  });
});
