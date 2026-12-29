import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { TenantService } from 'core-auth';
import { CattleApiService } from '@core/services/cattle-api.service';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { OfflineStoreService } from '@core/services/offline-store.service';
import { AgriApiService } from '@features/agriculture/services/agri-api.service';
import { PalmCopyService } from '@features/agriculture/services/palm-copy.service';
import { OfflinePrepareService } from './offline-prepare.service';

describe('OfflinePrepareService', () => {
  let scope: { user: string; id_company: number };
  let tenant: { business_type: string };
  let state: string;
  const session = { graceEnabled: true, readScope: () => scope, readState: () => state };
  const store = { put: vi.fn(), get: vi.fn() };
  const cattle = { getAllLivestock: vi.fn() };
  const palm = { getStructure: vi.fn() };
  const palmCopy = { save: vi.fn(), read: vi.fn() };
  let service: OfflinePrepareService;

  beforeEach(() => {
    vi.resetAllMocks();
    scope = { user: 'ana', id_company: 7 };
    tenant = { business_type: 'LIVESTOCK' };
    state = 'valid';
    session.graceEnabled = true;
    store.put.mockResolvedValue(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: TenantService, useValue: { activeTenant: () => tenant } },
        { provide: OfflineSessionService, useValue: session },
        { provide: OfflineStoreService, useValue: store },
        { provide: CattleApiService, useValue: cattle },
        { provide: AgriApiService, useValue: palm },
        { provide: PalmCopyService, useValue: palmCopy },
      ],
    });
    service = TestBed.inject(OfflinePrepareService);
  });

  it('livestock: saves the herd without metadata, under the scope it was requested for', async () => {
    cattle.getAllLivestock.mockResolvedValue([{ id: 'a', tenant_id: '7', metadata: { price: 1 } }]);
    expect(await service.download()).toEqual({ ok: true });
    expect(store.put).toHaveBeenCalledWith('livestock', [{ id: 'a', tenant_id: '7', metadata: null }], scope);
    expect(palm.getStructure).not.toHaveBeenCalled();
  });

  it('livestock: one animal of another company saves nothing', async () => {
    cattle.getAllLivestock.mockResolvedValue([{ id: 'a', tenant_id: '8' }]);
    expect((await service.download()).ok).toBe(false);
    expect(store.put).not.toHaveBeenCalled();
  });

  it('palm: saves the structure and does not touch the herd', async () => {
    tenant.business_type = 'AGRICULTURE';
    palm.getStructure.mockResolvedValue('structure');
    palmCopy.save.mockResolvedValue(true);
    expect(await service.download()).toEqual({ ok: true });
    expect(palmCopy.save).toHaveBeenCalledWith('structure', scope);
    expect(cattle.getAllLivestock).not.toHaveBeenCalled();
  });

  it('a company change during the download is reported', async () => {
    const before = scope;
    cattle.getAllLivestock.mockImplementation(async () => { scope = { user: 'ana', id_company: 9 }; return []; });
    expect(await service.download()).toMatchObject({ ok: false, message: expect.stringContaining('Cambió la empresa') });
    expect(store.put.mock.calls.every(call => call[2] === before)).toBe(true);
  });

  it('explains a lost connection, a device that cannot save and a gateway error', async () => {
    cattle.getAllLivestock.mockRejectedValueOnce(new HttpErrorResponse({ status: 0 }));
    expect(await service.download()).toMatchObject({ message: expect.stringContaining('conexión') });
    cattle.getAllLivestock.mockResolvedValueOnce([]);
    store.put.mockResolvedValueOnce(false);
    expect(await service.download()).toMatchObject({ message: expect.stringContaining('no pudo guardar') });
    cattle.getAllLivestock.mockRejectedValueOnce(new Error('Falla del servidor'));
    expect(await service.download()).toEqual({ ok: false, message: 'Falla del servidor' });
  });

  it('requests nothing where the window is off or the session is not valid', async () => {
    session.graceEnabled = false;
    expect((await service.download()).ok).toBe(false);
    session.graceEnabled = true;
    state = 'grace';
    expect((await service.download()).ok).toBe(false);
    expect(cattle.getAllLivestock).not.toHaveBeenCalled();
  });
});
