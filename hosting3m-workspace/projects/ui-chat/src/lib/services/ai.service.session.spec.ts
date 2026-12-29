import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AUTH_ENV_CONFIG, AuthService, TenantContext, TenantService } from 'core-auth';
import { AiService } from './ai.service';
import { CHAT_CONFIG_TOKEN } from '../tokens/chat.token';

const URL_AI = 'http://localhost:test/chat';
const company = (id: number): TenantContext => ({ id_company: id, company_name: `C${id}`, role: 'ADMIN', industry: 'x', business_type: 'ADMIN' });
const token = (user: string) => `h.${btoa(JSON.stringify({ user, id_company: 7, exp: Math.floor(Date.now() / 1000) + 3600 }))}.s`;

/** Real `core-auth` services over `localStorage`, as after a page load. */
function load(withAuth = true, texts = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      AiService, provideHttpClient(), provideHttpClientTesting(),
      ...(withAuth ? [{ provide: AUTH_ENV_CONFIG, useValue: { apiUrl_crud: 'x', apiUrl_token: 'x', apiUrl_ai: URL_AI, system_id: 'x' } }] : []),
      { provide: CHAT_CONFIG_TOKEN, useValue: { apiUrl_ai: URL_AI, title: 'T', logoUrl: '', primaryColor: '', texts } },
    ],
  });
  const service = TestBed.inject(AiService);
  return {
    service,
    tenants: TestBed.inject(TenantService),
    http: TestBed.inject(HttpTestingController),
    id: () => (service as unknown as { sessionId: string }).sessionId,
  };
}

function signIn(user: string, id = 7) {
  localStorage.setItem('authToken', token(user));
  localStorage.setItem('active_tenant_context', JSON.stringify(company(id)));
}

describe('AiService conversation (#1038)', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); signIn('ana'); });
  afterEach(() => { localStorage.clear(); sessionStorage.clear(); });

  it('continues after a reload with the same user and company, and stores no message', () => {
    const first = load();
    void first.service.sendMessage('dato privado');
    const id = first.id();
    expect(load().id()).toBe(id);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('dato privado');
  });

  it('does not continue for another user or another company', () => {
    const id = load().id();
    signIn('beto');
    const beto = load().id();
    expect(beto).not.toBe(id);
    signIn('beto', 8);
    expect(load().id()).not.toBe(beto);
  });

  it('ignores a malformed stored value', () => {
    for (const bad of ['{', 'null', JSON.stringify({ user: 'ana', id_company: 7, id: 'x' })]) {
      sessionStorage.setItem('ui-chat.session', bad);
      expect(load().id()).toMatch(/^web-[0-9a-f-]{36}$/);
    }
  });

  it('without core-auth configuration nothing is stored', () => {
    const chat = load(false);
    expect(chat.id()).toMatch(/^web-/);
    expect(sessionStorage.length).toBe(0);
  });

  it('a company change clears the messages, changes the id and drops the late answer', () => {
    const { service, tenants, http, id } = load();
    void service.sendMessage('de C7');
    const before = id();
    tenants.setActiveTenant(company(8));
    expect(service.messages()).toHaveLength(1);
    expect(id()).not.toBe(before);
    http.expectOne(URL_AI).flush({ output: 'respuesta de C7' });
    expect(service.messages()).toHaveLength(1);
    expect(service.isLoading()).toBe(false);
  });

  it('logout clears the messages and the stored id', () => {
    const { service } = load();
    void service.sendMessage('de ana');
    TestBed.inject(AuthService).logout();
    expect(service.messages()).toHaveLength(1);
    expect(sessionStorage.length).toBe(0);
  });

  it('setting the same company again (renamed) keeps the conversation', () => {
    const { service, tenants, id } = load();
    void service.sendMessage('hola');
    const before = id();
    tenants.setActiveTenant({ ...company(7), company_name: 'Otro' });
    expect(id()).toBe(before);
    expect(service.messages()).toHaveLength(2);
  });

  it('uses the id chosen by the host and the texts of the configuration', () => {
    const { service, http } = load(true, { welcome: 'Soy {title}', emptyResponse: 'nada' });
    expect(service.messages()[0].text).toBe('Soy T');
    service.useSession('host-1');
    void service.sendMessage('hola');
    const req = http.expectOne(URL_AI);
    expect(req.request.body.sessionId).toBe('host-1');
    req.flush(null);
    expect(service.messages().at(-1)?.text).toBe('nada');
  });
});
