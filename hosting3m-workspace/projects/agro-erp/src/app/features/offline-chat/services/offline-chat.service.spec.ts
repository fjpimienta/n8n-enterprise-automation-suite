import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AUTH_ENV_CONFIG, AuthService, TenantContext, TenantService, tenantInterceptor } from 'core-auth';
import { AiService, CHAT_CONFIG_TOKEN } from 'ui-chat';
import { OFFLINE_CHAT_COMPANIES, OfflineChatCompanies } from '../offline-chat.config';
import { ConnectionProbeService } from './connection-probe.service';
import { ChatOutboxStoreService } from './chat-outbox-store.service';
import { OfflineChatService } from './offline-chat.service';

const API = 'https://api.example.test';
const AI = `${API}/ai`;
const company = (id: number): TenantContext => ({ id_company: id, company_name: `C${id}`, role: 'ADMIN', industry: 'x', business_type: 'LIVESTOCK' });
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '');
const token = (user: string, expiresIn = 3600) => `${b64({ alg: 'x' })}.${b64({ user, id_company: 7, exp: Math.floor(Date.now() / 1000) + expiresIn })}.s`;

describe('OfflineChatService', () => {
  let chat: OfflineChatService;
  let http: HttpTestingController;
  let reachable: ReturnType<typeof vi.fn>;

  function setup(companies: OfflineChatCompanies = [7, 8]) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([tenantInterceptor])), provideHttpClientTesting(),
        { provide: AUTH_ENV_CONFIG, useValue: { apiUrl_crud: `${API}/crud`, apiUrl_token: `${API}/token`, apiUrl_ai: AI, system_id: 'x' } },
        { provide: CHAT_CONFIG_TOKEN, useValue: { apiUrl_ai: AI, logoUrl: '', title: 'Asistente', primaryColor: '#000', attachments: { enabled: true } } },
        { provide: OFFLINE_CHAT_COMPANIES, useValue: companies },
        { provide: ConnectionProbeService, useValue: { isReachable: reachable } },
        { provide: AiService, useExisting: OfflineChatService },
      ],
    });
    chat = TestBed.inject(OfflineChatService);
    http = TestBed.inject(HttpTestingController);
  }

  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.clear();
    localStorage.setItem('authToken', token('ana'));
    localStorage.setItem('user_tenants', JSON.stringify([company(7), company(8)]));
    localStorage.setItem('active_tenant_context', JSON.stringify(company(7)));
    reachable = vi.fn().mockResolvedValue(true);
    setup();
  });

  afterEach(() => {
    http.verify(); // no request beyond the ones each test expects
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const nextRequest = () => vi.waitFor(() => http.expectOne(AI));
  const lastText = () => chat.messages().at(-1)?.text ?? '';
  async function saveOffline(text = 'La 12 pesa 300') {
    reachable.mockResolvedValue(false);
    expect(await chat.sendMessage(text)).toBe(true);
    reachable.mockResolvedValue(true);
    return chat.items().at(-1)!;
  }

  it('turned off: same request as the library, no probe and no database', async () => {
    const open = vi.spyOn(indexedDB, 'open');
    setup([]);
    expect(await chat.sendMessage('hola')).toBe(true);
    http.expectOne(AI).flush({ output: 'ok' });
    expect(lastText()).toBe('ok');
    expect(reachable).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(chat.items()).toEqual([]);
  });

  it('without a connection it saves the message, sends nothing and says so', async () => {
    const item = await saveOffline();
    expect(item).toMatchObject({ text: 'La 12 pesa 300', status: 'pending', user: 'ana', id_company: 7 });
    expect(lastText()).toContain('Guardé tu mensaje');
    expect(chat.messages().some(m => m.sender === 'user')).toBe(false);
  });

  it('returns the draft when it could neither send nor save', async () => {
    vi.stubGlobal('indexedDB', undefined);
    setup();
    reachable.mockResolvedValue(false);
    expect(await chat.sendMessage('hola')).toBe(false);
    expect(lastText()).toContain('no permitió guardar');
  });

  it('online: answers as always and leaves nothing saved', async () => {
    const sent = chat.sendMessage('hola');
    const req = await nextRequest();
    expect(req.request.body).toMatchObject({ chatInput: 'hola', tenant_id: 7 });
    expect(req.request.headers.get('x-tenant-id')).toBe('7');
    req.flush({ output: 'qué tal' });
    expect(await sent).toBe(true);
    expect(chat.messages().slice(-2).map(m => m.text)).toEqual(['hola', 'qué tal']);
    expect(chat.items()).toEqual([]);
  });

  it('online with an unusable storage: the chat still works', async () => {
    vi.stubGlobal('indexedDB', undefined);
    setup();
    const sent = chat.sendMessage('hola');
    (await nextRequest()).flush({ output: 'ok' });
    expect(await sent).toBe(true);
    expect(lastText()).toBe('ok');
  });

  it('a lost answer becomes unconfirmed and is never resent by itself', async () => {
    const sent = chat.sendMessage('hola');
    (await nextRequest()).error(new ProgressEvent('error'));
    await sent;
    expect(chat.items().map(i => i.status)).toEqual(['unconfirmed']);
    expect(lastText()).toContain('No pude confirmar');
    window.dispatchEvent(new Event('online'));
    await chat.refresh();
    http.expectNone(AI);
  });

  it('an error answered as HTTP 200 is shown and kept as unconfirmed', async () => {
    const sent = chat.sendMessage('hola');
    (await nextRequest()).flush({ output: '⚠️ Falló', code: 'CHAT_ERROR' });
    await sent;
    expect(chat.messages().some(m => m.text === '⚠️ Falló')).toBe(true);
    expect(chat.items()[0].status).toBe('unconfirmed');
  });

  it('coming back online sends nothing until the user asks; then it sends once and removes it', async () => {
    const item = await saveOffline();
    window.dispatchEvent(new Event('online'));
    await chat.refresh();
    http.expectNone(AI);
    const sent = chat.sendSaved(item.id);
    expect(await chat.sendSaved(item.id)).toBe(false); // double tap
    const req = await nextRequest();
    expect(req.request.body.chatInput).toBe('La 12 pesa 300');
    req.flush({ output: 'Registrado' });
    expect(await sent).toBe(true);
    expect(chat.items()).toEqual([]);
  });

  it('uses one conversation for saved, direct and attachment messages', async () => {
    const item = await saveOffline();
    const saved = chat.sendSaved(item.id);
    const first = await nextRequest();
    first.flush({ output: '¿Confirmas?' });
    await saved;
    const xml = new File(['<a/>'], 'a.xml', { type: 'text/xml' });
    Object.defineProperty(xml, 'arrayBuffer', { value: async () => new Uint8Array([60]).buffer }); // missing in jsdom
    const file = chat.sendMessage('factura', xml);
    const second = await nextRequest();
    second.flush({ output: 'ok' });
    await file;
    expect(first.request.body.sessionId).toMatch(/^web-/);
    expect(second.request.body.sessionId).toBe(first.request.body.sessionId);
  });

  it('hides messages of another company and never sends them there', async () => {
    const item = await saveOffline();
    TestBed.inject(TenantService).setActiveTenant(company(8));
    expect(chat.items()).toEqual([]);
    expect(await chat.sendSaved(item.id)).toBe(false);
    TestBed.inject(TenantService).setActiveTenant(company(7));
    await vi.waitFor(() => expect(chat.items()).toHaveLength(1));
  });

  it('a company switch while checking the connection cancels the send', async () => {
    const item = await saveOffline();
    reachable.mockImplementation(async () => { TestBed.inject(TenantService).setActiveTenant(company(8)); return true; });
    expect(await chat.sendSaved(item.id)).toBe(false);
    expect((await TestBed.inject(ChatOutboxStoreService).list({ user: 'ana', id_company: 7 }))?.[0].status).toBe('pending');
  });

  it('messages survive logout, stay hidden from another user and come back to their author', async () => {
    await saveOffline();
    TestBed.inject(AuthService).logout();
    expect(chat.items()).toEqual([]);
    const login = async (user: string) => {
      localStorage.setItem('authToken', token(user));
      TestBed.inject(TenantService).setAvailableTenants([company(7)]);
      TestBed.inject(TenantService).setActiveTenant(company(7));
      await chat.refresh();
    };
    await login('beto');
    expect(chat.items()).toEqual([]);
    await login('ana');
    expect(chat.items()).toHaveLength(1);
  });

  it('with an expired session it saves the message and makes no request', async () => {
    localStorage.setItem('authToken', token('ana', -60));
    expect(await chat.sendMessage('hola')).toBe(true);
    expect(chat.items().map(i => i.status)).toEqual(['pending']);
    expect(lastText()).toContain('sesión venció');
    expect(await chat.sendSaved(chat.items()[0].id)).toBe(false);
    expect(localStorage.getItem('authToken')).not.toBeNull();
  });

  it('a refused resend of an unconfirmed message stays unconfirmed', async () => {
    const sent = chat.sendMessage('hola');
    (await nextRequest()).error(new ProgressEvent('error'));
    await sent;
    const again = chat.sendSaved(chat.items()[0].id);
    (await nextRequest()).flush('', { status: 404, statusText: 'x' });
    await again;
    expect(chat.items()[0].status).toBe('unconfirmed');
  });

  it('adds the captured date to the text once', async () => {
    const item = await saveOffline('Hoy nació una becerra');
    expect(await chat.addCapturedDate(item.id)).toBe(true);
    expect(chat.items()[0]).toMatchObject({ dateAdded: true });
    expect(chat.items()[0].text).toContain(item.capturedDay);
    expect(await chat.addCapturedDate(item.id)).toBe(false);
  });
});
