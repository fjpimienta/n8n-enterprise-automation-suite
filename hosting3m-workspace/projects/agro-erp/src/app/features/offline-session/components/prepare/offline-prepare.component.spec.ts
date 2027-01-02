import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AUTH_ENV_CONFIG, TenantService } from 'core-auth';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { PinLockService } from '@core/services/pin-lock.service';
import { AppShellCheckService, AppShellState } from '../../services/app-shell-check.service';
import { OfflinePrepareService } from '../../services/offline-prepare.service';
import { OfflinePrepareComponent } from './offline-prepare.component';

describe('OfflinePrepareComponent — app state', () => {
  let state: AppShellState;
  const check = vi.fn(() => Promise.resolve(state));

  beforeEach(() => {
    vi.useFakeTimers();
    check.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AppShellCheckService, useValue: { check, requestUpdate: () => Promise.resolve() } },
        { provide: OfflinePrepareService, useValue: { copyInfo: () => Promise.resolve(null) } },
        { provide: PinLockService, useValue: { hasRecord: () => Promise.resolve(true) } },
        { provide: OfflineSessionService, useValue: { online: signal(true) } },
        { provide: TenantService, useValue: { activeTenant: signal({ company_name: 'Demo' }) } },
        { provide: AUTH_ENV_CONFIG, useValue: {} },
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  it('says the app is ready only after the download ends, and then stops checking', async () => {
    state = 'downloading';
    const fixture = TestBed.createComponent(OfflinePrepareComponent);
    const text = () => fixture.nativeElement.querySelector('[data-testid="app-state"]').textContent;
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(text()).toContain('Descargando la app');
    expect(text()).not.toContain('ya puede abrir');

    state = 'ready';
    await vi.advanceTimersByTimeAsync(3_000);
    fixture.detectChanges();
    expect(text()).toContain('La app ya puede abrir sin señal.');
    const calls = check.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(check.mock.calls.length).toBe(calls);
  });

  it('stops checking when the screen is closed', async () => {
    state = 'downloading';
    const fixture = TestBed.createComponent(OfflinePrepareComponent);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.destroy();
    const calls = check.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(check.mock.calls.length).toBe(calls);
  });
});
