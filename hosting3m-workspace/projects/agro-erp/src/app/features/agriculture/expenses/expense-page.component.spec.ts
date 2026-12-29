import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TenantService } from 'core-auth';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { OfflineCaptureService } from '@features/offline-capture/services/offline-capture.service';
import { AgriApiService } from '../services/agri-api.service';
import { PlantationContextService } from '../services/plantation-context.service';
import { ExpensePageComponent } from './expense-page.component';

describe('ExpensePageComponent: capture without a connection', () => {
  let fixture: ComponentFixture<ExpensePageComponent>;
  const api = { getExpenseCategories: vi.fn(), getExpenseUnits: vi.fn(), getLotSummaries: vi.fn(), recordExpense: vi.fn() };
  const captures = { enabled: signal(true), items: signal([]), submit: vi.fn() };

  async function open(): Promise<void> {
    api.getExpenseCategories.mockResolvedValue({ items: [{ id: 'c', name: 'Fertilizante', isActive: true }], savedAt: '2026-12-29T10:00:00Z' });
    api.getExpenseUnits.mockResolvedValue({ items: [] });
    api.getLotSummaries.mockResolvedValue({ items: [{ id: 'l1', code: 'L1', name: null, isActive: true }, { id: 'l2', code: 'L2', isActive: false }] });
    TestBed.configureTestingModule({
      imports: [ExpensePageComponent],
      providers: [
        provideRouter([]),
        { provide: AgriApiService, useValue: api },
        { provide: OfflineCaptureService, useValue: captures },
        { provide: OfflineSessionService, useValue: { state: signal('valid'), online: signal(false) } },
        { provide: TenantService, useValue: { activeTenant: signal({ id_company: 10, role: 'EDITOR' }), activeTenantId: signal(10) } },
        { provide: PlantationContextService, useValue: { activePlantationId: signal('p1'), availablePlantations: signal([{ id: 'p1', code: 'P', name: 'Norte' }]) } },
      ],
    });
    fixture = TestBed.createComponent(ExpensePageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const save = async () => {
    const page = fixture.componentInstance;
    page.openCapture();
    await fixture.whenStable();
    page.formData.update(d => ({ ...d, categoryId: 'c', lotId: 'l1', amount: '1,500.50' }));
    await page.saveCapture();
    fixture.detectChanges();
  };

  beforeEach(() => { vi.resetAllMocks(); captures.enabled.set(true); });

  it('uses the saved catalogs and keeps the expense on the device, without showing the amount', async () => {
    await open();
    captures.submit.mockResolvedValue({ kind: 'saved', reason: 'offline', message: 'Sin conexión: quedó en «Pendientes».' });
    await save();
    expect(fixture.componentInstance.formLots().map(l => l.id)).toEqual(['l1']);
    expect(captures.submit).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'PALM_EXPENSE', title: 'Fertilizante · Norte · Lote L1', payload: expect.objectContaining({ amount: '1500.50', lot_id: 'l1' }),
    }));
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('quedó en «Pendientes»');
    expect(text).not.toContain('1,500');
    expect(api.recordExpense).not.toHaveBeenCalled();
  });

  it('where it is off, nothing is captured on the saved copy', async () => {
    captures.enabled.set(false);
    await open();
    fixture.componentInstance.openCapture();
    expect(fixture.componentInstance.isModalOpen()).toBe(false);
  });
});
