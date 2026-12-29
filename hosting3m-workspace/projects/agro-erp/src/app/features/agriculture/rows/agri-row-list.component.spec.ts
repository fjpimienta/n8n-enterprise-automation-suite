import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { TenantService } from 'core-auth';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { OfflineCaptureService } from '@features/offline-capture/services/offline-capture.service';
import { AgriApiService } from '../services/agri-api.service';
import { PlantationContextService } from '../services/plantation-context.service';
import { AgriRowListComponent } from './agri-row-list.component';

const row = { id: 'r1', idCompany: 10, lotId: 'l1', rowNumber: 3, plantingPositions: 20, alivePlants: 20, lastCensusDate: null, isActive: true, notes: null };

describe('AgriRowListComponent: counts without a connection', () => {
  let fixture: ComponentFixture<AgriRowListComponent>;
  const api = { getLotSummary: vi.fn(), getRows: vi.fn(), recordCensus: vi.fn() };
  const captures = { enabled: signal(true), items: signal<unknown[]>([]), submit: vi.fn() };

  async function open(savedAt?: string, role = 'ADMIN'): Promise<void> {
    api.getLotSummary.mockResolvedValue({ id: 'l1', plantationId: 'p1', code: 'L1', isActive: true, productiveStage: 'SIN_FECHA' });
    api.getRows.mockResolvedValue({ items: [row], possiblyTruncated: false, savedAt });
    TestBed.configureTestingModule({
      imports: [AgriRowListComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ lotId: 'l1' })) } },
        { provide: AgriApiService, useValue: api },
        { provide: OfflineCaptureService, useValue: captures },
        { provide: OfflineSessionService, useValue: { state: signal('valid'), online: signal(false) } },
        { provide: TenantService, useValue: { activeTenant: signal({ id_company: 10, role }) } },
        { provide: PlantationContextService, useValue: { activePlantationId: signal('p1'), activePlantation: signal({ name: 'Norte' }), status: signal('ready') } },
      ],
    });
    fixture = TestBed.createComponent(AgriRowListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const text = () => { fixture.detectChanges(); return (fixture.nativeElement as HTMLElement).textContent ?? ''; };
  const count = async (alive: string) => {
    fixture.componentInstance.openCensus(row as never);
    fixture.componentInstance.setCensus('alive', alive);
    await fixture.componentInstance.submitCensus();
  };

  beforeEach(() => { vi.resetAllMocks(); captures.enabled.set(true); captures.items.set([]); });

  it('on the saved copy a count is kept to send later, and nothing else can be changed', async () => {
    await open('2026-12-29T10:00:00Z');
    expect(text()).toContain('se guardan en «Pendientes»');
    expect(text()).not.toContain('Alta masiva');
    captures.submit.mockResolvedValue({ kind: 'saved', reason: 'offline', message: 'quedó en «Pendientes»' });
    await count('18');
    expect(captures.submit).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'PALM_CENSUS', title: 'Fila 3 · Lote L1 · Norte', payload: expect.objectContaining({ row_id: 'r1', alive_plants: 18, base_alive: 20, planting_positions: null }),
    }));
    expect(text()).toContain('quedó en «Pendientes»');
    expect(api.recordCensus).not.toHaveBeenCalled();
  });

  it('a row with a pending count shows it and does not take a second one', async () => {
    captures.items.set([{ kind: 'PALM_CENSUS', input: { rowId: 'r1', alive: '18' } }]);
    await open('2026-12-29T10:00:00Z');
    expect(text()).toContain('Pendiente: 18');
    await count('17');
    expect(captures.submit).not.toHaveBeenCalled();
  });

  it('a refusal keeps the form open with its reason', async () => {
    await open();
    captures.submit.mockResolvedValue({ kind: 'refused', message: 'El lote está inactivo' });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await count('18');
    expect(fixture.componentInstance.censusRow()).not.toBeNull();
    expect(text()).toContain('El lote está inactivo');
  });

  it('where it is off, the copy is read only and the online count goes the usual way', async () => {
    captures.enabled.set(false);
    await open('2026-12-29T10:00:00Z');
    expect(fixture.componentInstance.canCount()).toBe(false);
    fixture.componentInstance.savedAt.set(null);
    api.recordCensus.mockResolvedValue({ changed: true });
    await count('18');
    expect(api.recordCensus).toHaveBeenCalledWith('r1', expect.objectContaining({ alivePlants: 18 }));
    expect(captures.submit).not.toHaveBeenCalled();
  });

  it('a read-only role never counts', async () => {
    await open('2026-12-29T10:00:00Z', 'CUSTOMER');
    expect(fixture.componentInstance.canCount()).toBe(false);
  });
});
