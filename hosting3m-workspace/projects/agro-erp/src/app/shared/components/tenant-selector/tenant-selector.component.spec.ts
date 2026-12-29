import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TenantService } from 'core-auth';
import { OFFLINE_GRACE_COMPANIES } from '@core/config/offline-grace.config';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { TenantSelectorComponent } from './tenant-selector.component';

describe('TenantSelectorComponent', () => {
  const state = signal<'valid' | 'grace'>('valid');
  const tenants = [3, 5].map(id_company => ({ id_company, company_name: `C${id_company}`, role: 'ADMIN', industry: 'Ganadería', business_type: 'LIVESTOCK' }));
  const setActiveTenant = vi.fn();

  function create(): HTMLElement & { select: (id: number) => void } {
    setActiveTenant.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: TenantService, useValue: { availableTenants: () => tenants, activeTenantId: () => 3, setActiveTenant } },
        { provide: OfflineSessionService, useValue: { state } },
        { provide: OFFLINE_GRACE_COMPANIES, useValue: [3] },
        { provide: Router, useValue: { navigate: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(TenantSelectorComponent);
    fixture.detectChanges();
    return Object.assign(fixture.nativeElement as HTMLElement, { select: (id: number) => fixture.componentInstance.onSelect(id) });
  }

  it('lists every company of the user in a valid session', () => {
    state.set('valid');
    const el = create();
    expect(el.querySelectorAll('option')).toHaveLength(2);
    el.select(5);
    expect(setActiveTenant).toHaveBeenCalledWith(tenants[1]);
  });

  it('in the offline window only offers companies that use it', () => {
    state.set('grace');
    const el = create();
    expect(el.querySelectorAll('option')).toHaveLength(1);
    el.select(5);
    expect(setActiveTenant).not.toHaveBeenCalled();
  });
});
