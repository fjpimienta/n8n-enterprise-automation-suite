import { DestroyRef, inject } from '@angular/core';
import { AUTH_ENV_CONFIG, AuthService } from 'core-auth';
import { noteClock, resetClock } from './clock-guard.util';
import { isOfflineGraceConfigured } from './offline-grace-config.util';

export const CLOCK_NOTE_MS = 60_000;

/** Records the device time while the app is in use, and restarts it on every login. Dormant when no company uses the window. */
export function startClockGuard(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!isOfflineGraceConfigured(inject(AUTH_ENV_CONFIG, { optional: true }))) return;
  const note = () => noteClock();
  const subscription = inject(AuthService).sessionEvents$.subscribe(event => {
    if (event.type === 'login') resetClock();
  });
  document.addEventListener('visibilitychange', note);
  const timer = setInterval(note, CLOCK_NOTE_MS);
  inject(DestroyRef).onDestroy(() => {
    document.removeEventListener('visibilitychange', note);
    clearInterval(timer);
    subscription.unsubscribe();
  });
  note();
}
