import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService, SessionScope, TenantService } from 'core-auth';
import { CattleApiService } from './cattle-api.service';
import { CattleDataService } from './cattle-data.service';
import { OfflineStoreService } from './offline-store.service';

const S1: SessionScope = { user: 'ana', id_company: 1 };
const S2: SessionScope = { user: 'ana', id_company: 2 };
const SAVED = '2026-11-16T10:00:00.000Z';

const liveRow = (tenant = 1) => ({
  id: 'a1', tenant_id: tenant, rfid_siniiga: '1234567890',
  metadata: { purchase_price: 100, seller_name: 'Z', purchase_date: 'd', nota_venta: 'n', registered_by: 'r',
    venta_registrada_solo_en_libreta: true, notes: 'n', note: 'n', observaciones: 'o', nota_transcripcion: 't', caracteristicas: 'c', other: 1 }
});

describe('CattleDataService offline read-through', () => {
  let scope: SessionScope | null;
  let state: 'valid' | 'grace' | 'expired';
  let tenantId: ReturnType<typeof signal<string | null>>;
  let available: ReturnType<typeof signal<unknown[]>>;
  let api: { getAllLivestock: ReturnType<typeof vi.fn> };
  let store: { put: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> };
  let svc: CattleDataService;

  let tenantChanges: Subject<number | null>;
  let sessionEvents: Subject<{ type: string }>;

  /** Mirrors TenantService.setActiveTenant()/clearContext(): the signal is set before the emission. */
  function switchTenant(id: string | null): void {
    tenantId.set(id);
    tenantChanges.next(id as unknown as number | null);
  }

  async function init(): Promise<void> {
    TestBed.resetTestingModule();
    tenantChanges = new Subject();
    sessionEvents = new Subject();
    TestBed.configureTestingModule({
      providers: [
        { provide: CattleApiService, useValue: api },
        { provide: TenantService, useValue: { activeTenantId: tenantId, availableTenants: available, activeTenantChanges$: tenantChanges } },
        { provide: AuthService, useValue: {
          // Mirrors the real AuthService: scope/state reads touch TenantService.availableTenants().
          getSessionScope: () => { available(); return scope; },
          getSessionState: () => { available(); return state; },
          sessionEvents$: sessionEvents
        } },
        { provide: OfflineStoreService, useValue: store }
      ]
    });
    svc = TestBed.inject(CattleDataService);
  }

  async function load(): Promise<void> {
    api.getAllLivestock.mockClear();
    store.put.mockClear();
    store.get.mockClear();
    await svc.loadCattleData();
  }

  beforeEach(async () => {
    scope = S1;
    state = 'valid';
    available = signal<unknown[]>([]);
    tenantId = signal<string | null>(null); // keep the constructor effect idle
    api = { getAllLivestock: vi.fn().mockResolvedValue([liveRow()]) };
    store = { put: vi.fn().mockResolvedValue(true), get: vi.fn().mockResolvedValue(null) };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await init();
  });

  afterEach(() => vi.restoreAllMocks());

  it('valid + success stores sanitized data under the scope captured at start', async () => {
    await load();
    expect(svc.cattleList().length).toBe(1);
    expect(svc.servedFromCache()).toBe(false);
    expect(store.put).toHaveBeenCalledTimes(1);
    const [dataset, data, usedScope] = store.put.mock.calls[0];
    expect(dataset).toBe('livestock');
    expect(usedScope).toEqual(S1);
    expect(data).toEqual([{ id: 'a1', tenant_id: 1, rfid_siniiga: '1234567890', metadata: null }]);
  });

  it('no metadata key (denylisted or not) ever reaches offlineStore.put', async () => {
    await load();
    const stored = JSON.stringify(store.put.mock.calls);
    for (const key of ['purchase_price', 'seller_name', 'purchase_date', 'nota_venta', 'registered_by',
      'venta_registrada_solo_en_libreta', 'notes', 'note', 'observaciones', 'nota_transcripcion', 'caracteristicas', 'other']) {
      expect(stored).not.toContain(key);
    }
  });

  it('a null session scope fails closed: no HTTP, no cache read or write, nothing shown, an error instead (#1111)', async () => {
    scope = null;
    await load();
    expect(api.getAllLivestock).not.toHaveBeenCalled();
    expect(store.get).not.toHaveBeenCalled();
    expect(store.put).not.toHaveBeenCalled();
    expect(svc.cattleList()).toEqual([]);
    expect(svc.servedFromCache()).toBe(false);
    expect(svc.loadError()).not.toBeNull();
  });

  it('a null session scope never serves the cache, in grace or after a network failure (#1111)', async () => {
    scope = null;
    store.get.mockResolvedValue({ data: [liveRow()], savedAt: SAVED });
    state = 'grace';
    await load();
    expect(svc.cattleList()).toEqual([]);
    expect(svc.servedFromCache()).toBe(false);
    expect(store.get).not.toHaveBeenCalled();

    state = 'valid';
    api.getAllLivestock.mockRejectedValue(new HttpErrorResponse({ status: 0 }));
    await load();
    expect(svc.cattleList()).toEqual([]);
    expect(svc.servedFromCache()).toBe(false);
    expect(store.get).not.toHaveBeenCalled();
    expect(svc.loadError()).not.toBeNull();
  });

  it('a null session scope clears a list left from an earlier valid session (#1111)', async () => {
    await load();
    expect(svc.cattleList().length).toBe(1);
    scope = null;
    await load();
    expect(svc.cattleList()).toEqual([]);
  });

  it('a failed or rejected put is silent', async () => {
    store.put.mockRejectedValue(new Error('idb'));
    await load();
    expect(svc.loadError()).toBeNull();
    expect(svc.cattleList().length).toBe(1);
    store.put.mockImplementation(() => { throw new Error('sync'); });
    await load();
    expect(svc.loadError()).toBeNull();
  });

  it('tenant switch between request and response stores nothing and shows nothing stale', async () => {
    let resolve!: (v: any[]) => void;
    api.getAllLivestock.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    store.put.mockClear();
    const p = svc.loadCattleData();
    scope = S2; // switch while in flight
    resolve([liveRow(1)]);
    await p;
    expect(svc.cattleList()).toEqual([]);
    expect(store.put).not.toHaveBeenCalled();
  });

  it('latest wins: an older response never overwrites or is stored after a newer call', async () => {
    let resolveOld!: (v: any[]) => void;
    api.getAllLivestock
      .mockImplementationOnce(() => new Promise(r => { resolveOld = r; }))
      .mockResolvedValueOnce([{ id: 'new', tenant_id: 1 }]);
    store.put.mockClear();
    const old = svc.loadCattleData();
    await svc.loadCattleData();
    resolveOld([{ id: 'old', tenant_id: 1 }]);
    await old;
    expect(svc.cattleList()[0].id).toBe('new');
    expect(store.put).toHaveBeenCalledTimes(1);
  });

  it('valid + network failure (status 0) serves the cache', async () => {
    api.getAllLivestock.mockRejectedValue(new HttpErrorResponse({ status: 0 }));
    store.get.mockResolvedValue({ data: [{ id: 'c1', tenant_id: 1, metadata: null }], savedAt: SAVED });
    await load();
    expect(svc.cattleList()[0].id).toBe('c1');
    expect(svc.servedFromCache()).toBe(true);
    expect(svc.cacheSavedAt()).toBe(SAVED);
    expect(svc.loadError()).toBeNull();
  });

  it('valid + network failure on the first load without snapshot says there is no saved copy', async () => {
    api.getAllLivestock.mockRejectedValue(new HttpErrorResponse({ status: 0 }));
    await load();
    expect(svc.loadError()).toContain('sin datos guardados');
    expect(svc.hasLoadedOnce()).toBe(false);
  });

  it('valid + network failure without snapshot keeps today\'s error behavior', async () => {
    await load(); // good data first
    api.getAllLivestock.mockRejectedValue(new HttpErrorResponse({ status: 0 }));
    await load();
    expect(svc.loadError()).toBeTruthy();
    expect(svc.cattleList().length).toBe(1);
    expect(svc.servedFromCache()).toBe(false);
  });

  it('a successful live load resets the cache flags', async () => {
    api.getAllLivestock.mockRejectedValueOnce(new HttpErrorResponse({ status: 0 }));
    store.get.mockResolvedValue({ data: [{ id: 'c1', tenant_id: 1 }], savedAt: SAVED });
    await load();
    expect(svc.servedFromCache()).toBe(true);
    await load();
    expect(svc.servedFromCache()).toBe(false);
    expect(svc.cacheSavedAt()).toBeNull();
  });

  it('valid + gateway error:true does NOT serve the cache', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    api.getAllLivestock.mockRejectedValue(new Error('gateway error'));
    store.get.mockResolvedValue({ data: [{ id: 'c1', tenant_id: 1 }], savedAt: SAVED });
    await load();
    expect(store.get).not.toHaveBeenCalled();
    expect(svc.servedFromCache()).toBe(false);
    expect(svc.loadError()).toBe('gateway error');
  });

  it('valid + HTTP 500 does NOT serve the cache', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    api.getAllLivestock.mockRejectedValue(new HttpErrorResponse({ status: 500 }));
    store.get.mockResolvedValue({ data: [{ id: 'c1', tenant_id: 1 }], savedAt: SAVED });
    await load();
    expect(store.get).not.toHaveBeenCalled();
    expect(svc.servedFromCache()).toBe(false);
    expect(svc.loadError()).toBeTruthy();
  });

  it('grace makes zero HTTP calls and serves the cache', async () => {
    state = 'grace';
    store.get.mockResolvedValue({ data: [{ id: 'c1', tenant_id: 1 }], savedAt: SAVED });
    await load();
    expect(api.getAllLivestock).not.toHaveBeenCalled();
    expect(svc.cattleList()[0].id).toBe('c1');
    expect(svc.servedFromCache()).toBe(true);
    expect(store.put).not.toHaveBeenCalled();
  });

  it('grace without snapshot sets a clear error and an empty list, with zero HTTP', async () => {
    state = 'grace';
    await load();
    expect(api.getAllLivestock).not.toHaveBeenCalled();
    expect(svc.cattleList()).toEqual([]);
    expect(svc.loadError()).toContain('Sin conexión');
    expect(svc.servedFromCache()).toBe(false);
  });

  it('expired uses the HTTP path and never reads or writes the cache', async () => {
    state = 'expired';
    await load();
    expect(api.getAllLivestock).toHaveBeenCalledTimes(1);
    expect(store.get).not.toHaveBeenCalled();
    expect(store.put).not.toHaveBeenCalled();
    api.getAllLivestock.mockRejectedValue(new HttpErrorResponse({ status: 0 }));
    await load();
    expect(store.get).not.toHaveBeenCalled();
    expect(svc.servedFromCache()).toBe(false);
  });

  it('a snapshot with any row from another tenant is discarded whole', async () => {
    state = 'grace';
    store.get.mockResolvedValue({ data: [{ id: 'ok', tenant_id: 1 }, { id: 'bad', tenant_id: 2 }], savedAt: SAVED });
    await load();
    expect(svc.cattleList()).toEqual([]);
    expect(svc.servedFromCache()).toBe(false);
    expect(svc.loadError()).toBeTruthy();
  });

  it('a tenant mismatch log carries no data contents', async () => {
    const warn = vi.spyOn(console, 'warn');
    state = 'grace';
    store.get.mockResolvedValue({ data: [{ id: 'SECRET-ID', tenant_id: 2, rfid_siniiga: 'SECRET-RFID' }], savedAt: SAVED });
    await load();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('SECRET');
  });

  it('changing only the available tenants does not trigger a load; switching the active tenant triggers exactly one', async () => {
    tenantId.set('1');
    await init();
    TestBed.tick();
    await Promise.resolve();
    expect(api.getAllLivestock).toHaveBeenCalledTimes(1);
    api.getAllLivestock.mockClear();

    available.set([{ id: 'x' }]);
    TestBed.tick();
    await Promise.resolve();
    expect(api.getAllLivestock).not.toHaveBeenCalled();

    switchTenant('2');
    TestBed.tick();
    await Promise.resolve();
    expect(api.getAllLivestock).toHaveBeenCalledTimes(1);
  });

  it('logs financial-looking column names once per distinct set per instance', async () => {
    const warn = vi.spyOn(console, 'warn');
    const flaggedCalls = () => warn.mock.calls.filter(c => String(c[1] ?? c[0]).includes('financial-looking')).length;
    api.getAllLivestock.mockResolvedValue([{ ...liveRow(), precio_compra: 1 }]);
    await load();
    await load();
    expect(flaggedCalls()).toBe(1);
    api.getAllLivestock.mockResolvedValue([{ ...liveRow(), precio_compra: 1, costo_total: 2 }]);
    await load();
    expect(flaggedCalls()).toBe(2);
  });
});
