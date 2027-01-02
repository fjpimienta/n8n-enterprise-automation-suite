import { OfflineSessionService } from '@core/services/offline-session.service';
import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TenantService } from 'core-auth';
import { CattleApiService } from '@core/services/cattle-api.service';
import { CattleDataService } from '@core/services/cattle-data.service';
import { CattleListComponent } from './cattle-list.component';

describe('CattleListComponent — "Nuevo Registro" entry point', () => {
  let fixture: ComponentFixture<CattleListComponent>;
  const role = signal<string>('ADMIN');
  const tenant = signal<string>('3');
  const herd = signal<any[]>([]);
  const loadError = signal<string | null>(null);
  const hasLoadedOnce = signal(true);

  function create() {
    fixture = TestBed.createComponent(CattleListComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  }
  const button = () => fixture.nativeElement.querySelector('[data-testid="new-record"]') as HTMLElement | null;

  beforeEach(() => {
    role.set('ADMIN');
    tenant.set('3');
    herd.set([]);
    loadError.set(null);
    hasLoadedOnce.set(true);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: CattleDataService,
          useValue: { cattleList: herd, servedFromCache: signal(false), cacheSavedAt: signal<string | null>(null), isLoading: signal(false), loadError, hasLoadedOnce, loadCattleData: () => Promise.resolve() }
        },
        { provide: CattleApiService, useValue: { getCattleLotHistory: () => Promise.resolve([]) } },
        { provide: OfflineSessionService, useValue: { state: signal('valid') } },
        { provide: TenantService, useValue: { activeTenant: computed(() => ({ role: role(), company_name: 'Demo' })), activeTenantId: computed(() => tenant()) } }
      ]
    });
  });

  it.each(['ADMIN', 'EDITOR'])('tenant 3: %s sees the entry point', r => {
    role.set(r);
    create();
    expect(button()).not.toBeNull();
  });

  it.each(['OWNER', 'CUSTOMER'])('tenant 3: %s does not see the entry point and cannot open it', r => {
    role.set(r);
    const c = create();
    expect(button()).toBeNull();
    c.openModal('ALTA');
    expect(c.isModalOpen).toBe(false);
  });

  it.each(['ADMIN', 'EDITOR', 'OWNER', 'CUSTOMER'])('tenant 5 (legacy): %s still sees the entry point', r => {
    tenant.set('5');
    role.set(r);
    const c = create();
    expect(button()).not.toBeNull();
    c.openModal('ALTA');
    expect(c.isModalOpen).toBe(true);
  });

  describe('direct sale (truck button)', () => {
    const truck = () => fixture.nativeElement.querySelector('[data-testid="direct-sale"]') as HTMLElement | null;
    const animal = { id: 'a1', rfid_siniiga: '9999999999', electronic_rfid: '482000000000001', category: 'VACA',
      business_model: 'CRIA', species: 'BOVINO', current_status: 'ACTIVO', current_weight_kg: '400' };

    it('ADMIN of the active company sees it and can open it', () => {
      herd.set([animal]);
      const c = create();
      expect(truck()).not.toBeNull();
      c.openModal('SALIDA', animal.electronic_rfid, animal.id, animal);
      expect(c.isModalOpen).toBe(true);
    });

    it.each(['EDITOR', 'OWNER', 'CUSTOMER', ''])('role "%s" does not see it and cannot open it', r => {
      role.set(r);
      herd.set([animal]);
      const c = create();
      expect(fixture.nativeElement.textContent).toContain('9999999999');
      expect(truck()).toBeNull();
      c.openModal('SALIDA', animal.electronic_rfid, animal.id, animal);
      expect(c.isModalOpen).toBe(false);
    });
  });

  it('shows the entry point on phones and offers no Excel download', () => {
    create();
    expect(button()?.classList.contains('d-none')).toBe(false);
    expect(fixture.nativeElement.textContent).not.toContain('Descargar Excel');
  });

  it('says why the herd could not be shown instead of "no animals"', () => {
    hasLoadedOnce.set(false);
    loadError.set('Sin conexión y sin datos guardados');
    create();
    const text = fixture.nativeElement.textContent;
    expect(fixture.nativeElement.querySelector('[data-testid="herd-load-error"]')?.textContent).toContain('sin datos guardados');
    expect(text).not.toContain('No hay cabezas');
    expect(text).not.toContain('Total de Cabezas: 0');
  });

  it('an empty ranch that did load still says it has no animals', () => {
    create();
    expect(fixture.nativeElement.querySelector('[data-testid="herd-load-error"]')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('No hay cabezas de ganado registradas');
  });

  it('follows an active-tenant change in the same session', () => {
    role.set('OWNER');
    tenant.set('5');
    const c = create();
    expect(c.canRegisterAnimal()).toBe(true);
    tenant.set('3');
    expect(c.canRegisterAnimal()).toBe(false);
    tenant.set('5');
    expect(c.canRegisterAnimal()).toBe(true);
  });

  it('shows the success notice after a saved panel ALTA (tenant 3)', () => {
    const c = create();
    c.openModal('ALTA');
    c.onModalClose(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="registered-notice"]')?.textContent).toContain('Animal registrado.');
  });

  it('shows no notice after a saved legacy ALTA (tenant 5)', () => {
    tenant.set('5');
    const c = create();
    c.openModal('ALTA');
    c.onModalClose(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="registered-notice"]')).toBeNull();
  });
});
