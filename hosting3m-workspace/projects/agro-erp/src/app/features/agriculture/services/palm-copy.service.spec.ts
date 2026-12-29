import { TestBed } from '@angular/core/testing';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { OfflineStoreService } from '@core/services/offline-store.service';
import { PalmCopyService, PalmStructure } from './palm-copy.service';

const scope = { user: 'ana', id_company: 7 };
const structure = (idCompany = 7) => ({
  plantations: [{ id: 'p', idCompany, name: 'Norte', notes: 'nota', lessorName: 'Arrendador', latitude: 1, longitude: 2 }],
  plantationSummaries: [{ id: 'p', idCompany: 7 }],
  lotSummaries: [{ id: 'l', idCompany: 7, effectiveLessorName: 'Arrendador' }],
  rows: [{ id: 'r', idCompany: 7, notes: 'nota', alivePlants: 9 }],
}) as unknown as PalmStructure;

describe('PalmCopyService', () => {
  const session = { graceEnabled: true, readScope: () => scope };
  let store: { put: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> };
  let service: PalmCopyService;

  beforeEach(() => {
    session.graceEnabled = true;
    store = { put: vi.fn().mockResolvedValue(true), get: vi.fn() };
    TestBed.configureTestingModule({
      providers: [{ provide: OfflineStoreService, useValue: store }, { provide: OfflineSessionService, useValue: session }],
    });
    service = TestBed.inject(PalmCopyService);
  });

  it('saves under the requested scope, without notes, lessors or coordinates', async () => {
    expect(await service.save(structure(), scope)).toBe(true);
    const [dataset, data, usedScope] = store.put.mock.calls[0];
    expect([dataset, usedScope]).toEqual(['palm', scope]);
    expect(JSON.stringify(data)).not.toMatch(/nota|Arrendador/);
    expect(data.plantations[0]).toMatchObject({ name: 'Norte', latitude: null, longitude: null });
    expect(data.rows[0].alivePlants).toBe(9);
  });

  it('one record of another company discards the whole copy, saving and reading', async () => {
    expect(await service.save(structure(8), scope)).toBe(false);
    expect(store.put).not.toHaveBeenCalled();
    store.get.mockResolvedValue({ data: structure(8), savedAt: 'x' });
    expect(await service.read()).toBeNull();
    store.get.mockResolvedValue({ data: structure(), savedAt: 'x' });
    expect(await service.read()).not.toBeNull();
  });

  it('keeps the expense catalogs, also checked by company, and still reads copies without them', async () => {
    const catalogs = (idCompany: number) => ({ ...structure(), expenseCategories: [{ id: 'c', idCompany }], expenseUnits: [{ code: 'KGM' }] }) as unknown as PalmStructure;
    expect(await service.save(catalogs(7), scope)).toBe(true);
    expect(store.put.mock.calls[0][1]).toMatchObject({ expenseCategories: [{ id: 'c' }], expenseUnits: [{ code: 'KGM' }] });
    expect(await service.save(catalogs(8), scope)).toBe(false);
    store.get.mockResolvedValue({ data: structure(), savedAt: 'x' });
    expect((await service.read())?.data.expenseCategories).toBeUndefined();
  });

  it('a copy with an unknown shape is discarded', async () => {
    store.get.mockResolvedValue({ data: { plantations: [] }, savedAt: 'x' });
    expect(await service.read()).toBeNull();
  });

  it('where the window is off nothing is saved or read', async () => {
    session.graceEnabled = false;
    expect(await service.save(structure(), scope)).toBe(false);
    expect(await service.read()).toBeNull();
    expect(store.put).not.toHaveBeenCalled();
    expect(store.get).not.toHaveBeenCalled();
  });
});
