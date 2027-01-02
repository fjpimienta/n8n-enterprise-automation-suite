import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';
import { AuthService, TenantService } from 'core-auth';
import { ConnectionProbeService } from '@features/offline-chat/services/connection-probe.service';
import { emptyExpenseInput } from '@features/agriculture/utils/expense.util';
import { OFFLINE_CAPTURE_COMPANIES } from '../offline-capture.config';
import { CAPTURE_MAX_ITEMS, CAPTURE_SENDING_STALE_MS } from '../models/capture.model';
import { censusDraft, expenseDraft } from '../utils/palm-capture.util';
import { CaptureStoreService } from './capture-store.service';
import { OfflineCaptureService } from './offline-capture.service';

const expense = (amount = '1,500.50') => expenseDraft({ ...emptyExpenseInput('p', '2026-12-29'), categoryId: 'c', amount }, 'Fertilizante · Norte');
const count = (rowId = 'r') => censusDraft({ rowId, alive: '18', reason: 'CENSO', censusDate: '2026-12-29', notes: ' ', baseAlive: 20, basePositions: 20, positions: null }, 'Fila 1');
const answer = (data: object) => of({ error: false, data });

describe('OfflineCaptureService', () => {
  let service: OfflineCaptureService;
  let store: CaptureStoreService;
  let scope: { user: string; id_company: number };
  let state: string;
  const tenantId = signal<number | null>(10);
  const http = { post: vi.fn() };
  const probe = { isReachable: vi.fn() };
  const sessionEvents$ = new Subject<unknown>();
  const activeTenantChanges$ = new Subject<unknown>();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('indexedDB', new IDBFactory());
    scope = { user: 'ana', id_company: 10 };
    state = 'valid';
    tenantId.set(10);
    probe.isReachable.mockResolvedValue(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: http },
        { provide: ConnectionProbeService, useValue: probe },
        { provide: OFFLINE_CAPTURE_COMPANIES, useValue: [10] },
        { provide: AuthService, useValue: { sessionEvents$, getSessionScope: () => scope, getSessionState: () => state } },
        { provide: TenantService, useValue: { activeTenantId: tenantId, activeTenantChanges$ } },
      ],
    });
    service = TestBed.inject(OfflineCaptureService);
    store = TestBed.inject(CaptureStoreService);
  });
  afterEach(() => vi.unstubAllGlobals());

  const sent = (call = 0) => http.post.mock.calls[call][1];
  const saveOffline = async (draft = expense()) => {
    probe.isReachable.mockResolvedValue(false);
    await service.submit(draft);
    probe.isReachable.mockResolvedValue(true);
    return service.items().at(-1)!;
  };

  it('the livestock forms need their own list too', () => {
    expect(service.enabled()).toBe(true);
    expect(service.livestockEnabled()).toBe(false);
    tenantId.set(3);
    expect(service.livestockEnabled()).toBe(false);
  });

  it('online: records it and leaves nothing on the device', async () => {
    http.post.mockReturnValue(answer({ status: 'recorded', changed: true }));
    expect(await service.submit(count())).toEqual({ kind: 'recorded', changed: true });
    expect(http.post.mock.calls[0][0]).toMatch(/\/offline_capture$/);
    expect(sent()).toMatchObject({ operation: 'call_sp', fields: { kind: 'PALM_CENSUS', accept: '', payload: { row_id: 'r', alive_plants: 18, base_alive: 20, notes: null } } });
    expect(JSON.stringify(sent())).not.toMatch(/ana|id_company|tenant/);
    expect(service.items()).toEqual([]);
  });

  it('without a connection or with an expired session it stays on the device and nothing is sent', async () => {
    probe.isReachable.mockResolvedValue(false);
    expect(await service.submit(expense())).toMatchObject({ kind: 'saved', reason: 'offline' });
    state = 'grace';
    expect(await service.submit(count())).toMatchObject({ kind: 'saved', reason: 'session' });
    expect(service.items().map(i => [i.status, i.payload['amount']])).toEqual([['pending', '1500.50'], ['pending', undefined]]);
    expect(await service.send(service.items()[0].id)).toMatchObject({ kind: 'refused' });
    expect(http.post).not.toHaveBeenCalled();
  });

  it('records saved in the same millisecond keep the order in which they were captured', async () => {
    const now = new Date('2026-12-29T12:00:00.000Z');
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      const added = await store.add(scope, count(`r${i}`), 'pending', now);
      if (added.ok) ids.push(added.item.id);
    }
    expect((await store.list(scope, now))?.map(i => i.id)).toEqual(ids);
    expect(ids).toHaveLength(12);
  });

  it('a lost answer is retried with the same id and the same data', async () => {
    http.post.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    expect(await service.submit(expense())).toMatchObject({ kind: 'saved', reason: 'unconfirmed' });
    const [item] = service.items();
    expect(item.status).toBe('unconfirmed');
    http.post.mockReturnValue(answer({ status: 'recorded', repeated: true }));
    expect(await service.send(item.id)).toMatchObject({ kind: 'recorded' });
    expect(sent(1)).toEqual(sent(0));
    expect(service.items()).toEqual([]);
  });

  it('a question stays on the record and is sent again only with the accepted answer', async () => {
    const item = await saveOffline();
    http.post.mockReturnValue(answer({ status: 'confirm', code: 'POSSIBLE_DUPLICATE', message: '¿Otro?' }));
    expect(await service.send(item.id)).toMatchObject({ kind: 'saved', reason: 'question' });
    expect(service.items()[0].notice).toEqual({ message: '¿Otro?', question: 'POSSIBLE_DUPLICATE' });
    expect(service.readyItems()).toEqual([]);
    http.post.mockReturnValue(answer({ status: 'recorded' }));
    await service.send(item.id, 'POSSIBLE_DUPLICATE');
    expect(sent(1).fields).toMatchObject({ capture_id: item.id, accept: 'POSSIBLE_DUPLICATE' });
  });

  it('editing keeps the id and forgets what was accepted', async () => {
    const item = await saveOffline();
    http.post.mockReturnValue(answer({ status: 'confirm', code: 'OLD_DATE', message: 'm' }));
    await service.send(item.id, 'POSSIBLE_DUPLICATE');
    expect(await service.update(item.id, expense('9'))).toBe(true);
    expect(service.items()[0]).toMatchObject({ id: item.id, accepted: [], notice: null, payload: { amount: '9.00' } });
  });

  it('online, a refusal goes back to the open form and leaves nothing on the device', async () => {
    http.post.mockReturnValue(answer({ status: 'rejected', message: 'Lote inactivo' }));
    expect(await service.submit(expense())).toEqual({ kind: 'refused', message: 'Lote inactivo' });
    http.post.mockReturnValue(of({ error: true, message: 'Detenido' }));
    expect(await service.submit(expense())).toEqual({ kind: 'refused', message: 'Detenido' });
    expect(service.items()).toEqual([]);
  });

  it('a gateway error on a saved record keeps it, ready to send again', async () => {
    const item = await saveOffline();
    http.post.mockReturnValue(of({ error: true, message: 'Detenido' }));
    expect(await service.send(item.id)).toMatchObject({ kind: 'saved', reason: 'failed', message: 'Detenido' });
    expect(service.readyItems().map(i => i.id)).toEqual([item.id]);
  });

  it('never shows or sends the records of another user or company', async () => {
    const item = await saveOffline();
    scope = { user: 'ana', id_company: 11 };
    activeTenantChanges$.next({});
    expect(service.items()).toEqual([]);
    expect(await service.send(item.id)).toMatchObject({ kind: 'refused' });
    scope = { user: 'beto', id_company: 10 };
    expect(await service.send(item.id)).toMatchObject({ kind: 'refused' });
    expect(await service.discard(item.id)).toBe(false);
    expect(http.post).not.toHaveBeenCalled();
    scope = { user: 'ana', id_company: 10 };
    await service.refresh();
    expect(service.items()).toHaveLength(1);
  });

  it('a company change while checking the connection sends and saves nothing', async () => {
    probe.isReachable.mockImplementation(async () => { scope = { user: 'ana', id_company: 11 }; return true; });
    expect(await service.submit(expense())).toMatchObject({ kind: 'refused' });
    expect(http.post).not.toHaveBeenCalled();
    scope = { user: 'ana', id_company: 10 };
    expect(await store.list(scope)).toEqual([]);
  });

  it('off for a company outside the rollout', async () => {
    tenantId.set(11);
    expect(service.enabled()).toBe(false);
    expect(await service.submit(expense())).toMatchObject({ kind: 'refused' });
    expect(http.post).not.toHaveBeenCalled();
  });

  it('sends all: a question about one does not stop the rest, a lost connection does', async () => {
    for (const row of ['a', 'b', 'c', 'd']) await saveOffline(count(row));
    http.post
      .mockReturnValueOnce(answer({ status: 'confirm', code: 'COUNT_CHANGED', message: 'm' }))
      .mockReturnValueOnce(answer({ status: 'recorded' }))
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })));
    expect(await service.sendAll()).toEqual({ recorded: 1, stopped: expect.stringContaining('No llegó la respuesta') });
    expect(http.post).toHaveBeenCalledTimes(3);
    expect(service.items().map(i => i.status)).toEqual(['pending', 'unconfirmed', 'pending']);
  });

  it('a device that cannot save still records online and refuses offline', async () => {
    vi.spyOn(store, 'add').mockResolvedValue({ ok: false, reason: 'unavailable' });
    http.post.mockReturnValue(answer({ status: 'recorded' }));
    expect(await service.submit(expense())).toMatchObject({ kind: 'recorded' });
    probe.isReachable.mockResolvedValue(false);
    expect(await service.submit(expense())).toMatchObject({ kind: 'refused' });
  });

  it('store: one of two simultaneous claims wins, an interrupted send becomes unconfirmed, and there is a limit', async () => {
    const start = new Date('2026-12-29T15:00:00Z');
    const added = await store.add(scope, expense(), 'pending', start);
    if (!added.ok) throw new Error(added.reason);
    const claims = await Promise.all([store.claim(scope, added.item.id, undefined, start), store.claim(scope, added.item.id, undefined, start)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await store.update(scope, added.item.id, expense('1'))).toBe(true); // the send of 15:00 is stale by now
    await store.claim(scope, added.item.id, undefined, start);
    expect((await store.list(scope, start))?.[0].status).toBe('sending');
    expect((await store.list(scope, new Date(start.getTime() + CAPTURE_SENDING_STALE_MS + 1)))?.[0].status).toBe('unconfirmed');
    for (let i = 1; i < CAPTURE_MAX_ITEMS; i++) await store.add(scope, expense(), 'pending');
    expect(await store.add(scope, expense(), 'pending')).toEqual({ ok: false, reason: 'full' });
    expect((await store.add({ user: 'beto', id_company: 10 }, expense(), 'pending')).ok).toBe(true);
  });
});
