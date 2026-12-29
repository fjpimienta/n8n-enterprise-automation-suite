import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from 'core-auth';
import { OfflineSessionService } from './offline-session.service';

/**
 * Logging out deletes the offline copy and the PIN, and without a connection nobody can sign in again. Where the offline window
 * is on, a logout without connection asks first (the modal lives in the main layout).
 */
@Injectable({ providedIn: 'root' })
export class LogoutService {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly session = inject(OfflineSessionService);

  private readonly _confirming = signal(false);
  readonly confirming = this._confirming.asReadonly();

  request(): void {
    if (this.session.graceEnabled && !this.session.online()) this._confirming.set(true);
    else this.confirm();
  }

  cancel(): void {
    this._confirming.set(false);
  }

  confirm(): void {
    this._confirming.set(false);
    this.auth.logout();
    void this.router.navigate(['/login']);
  }
}
