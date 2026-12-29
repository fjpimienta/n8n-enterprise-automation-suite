import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { TenantService } from 'core-auth';
import { CattleApiService } from '@core/services/cattle-api.service';
import { CattleEventLogComponent } from './cattle-event-log.component';

const row = { id: 'e1', tenant_id: 1, livestock_id: 'A1', event_type: 'PESO', event_date: '2026-12-01T10:00:00' };

describe('CattleEventLogComponent across a company change (#1115)', () => {
  async function setup() {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const activeTenantId = signal<number | null>(1);
    const getCattleEventLog = vi.fn().mockResolvedValue([row]);
    TestBed.configureTestingModule({
      providers: [
        { provide: TenantService, useValue: { activeTenantId } },
        { provide: CattleApiService, useValue: { getCattleEventLog } }
      ]
    });
    const fixture = TestBed.createComponent(CattleEventLogComponent);
    // The herd input is kept on purpose: the log must be empty by itself, not only because of the herd filter.
    const animals = [{ id: 'A1', rfid_siniiga: 'A1' } as any];
    fixture.componentRef.setInput('cattleData', animals);
    fixture.componentRef.setInput('moduleCattleData', animals);
    const settle = async () => { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };
    await settle();
    expect(fixture.componentInstance.entries().length).toBe(1);
    expect(getCattleEventLog).toHaveBeenCalledTimes(1);
    return { fixture, activeTenantId, getCattleEventLog, settle };
  }

  afterEach(() => vi.restoreAllMocks());

  it('keeps nothing of the previous company when its own load fails', async () => {
    const { fixture, activeTenantId, getCattleEventLog, settle } = await setup();
    getCattleEventLog.mockRejectedValue(new Error('down'));
    activeTenantId.set(2);
    await settle();
    expect(fixture.componentInstance.entries()).toEqual([]);
    expect(fixture.componentInstance.loadError()).toBe('down');
    expect(getCattleEventLog).toHaveBeenCalledTimes(2);
  });

  it('is empty without an active company', async () => {
    const { fixture, activeTenantId, settle } = await setup();
    activeTenantId.set(null);
    await settle();
    expect(fixture.componentInstance.entries()).toEqual([]);
  });

  it('keeps the last good log when a refresh of the same company fails', async () => {
    const { fixture, getCattleEventLog, settle } = await setup();
    getCattleEventLog.mockRejectedValue(new Error('down'));
    fixture.componentRef.setInput('refreshToken', 1);
    await settle();
    expect(fixture.componentInstance.entries().length).toBe(1);
  });
});
