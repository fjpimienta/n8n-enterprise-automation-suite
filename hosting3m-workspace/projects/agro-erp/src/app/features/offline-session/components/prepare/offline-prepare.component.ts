import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AUTH_ENV_CONFIG, TenantService } from 'core-auth';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { PinLockService } from '@core/services/pin-lock.service';
import { graceMsOf, readStoredTokenExpiry } from '@core/utils/stored-token-expiry.util';
import { AppShellCheckService, AppShellState } from '../../services/app-shell-check.service';
import { OfflineCopyInfo, OfflinePrepareService } from '../../services/offline-prepare.service';

/** While the app is still downloading, how often it is checked again. */
const APP_CHECK_MS = 3_000;

/** Checklist to run with signal before going to the field: session, PIN, data and the app itself (#1087, phase 3). */
@Component({
  selector: 'app-offline-prepare',
  standalone: true,
  imports: [DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './offline-prepare.component.html',
})
export class OfflinePrepareComponent implements OnInit {
  private readonly prepare = inject(OfflinePrepareService);
  private readonly pinLock = inject(PinLockService);
  private readonly session = inject(OfflineSessionService);
  private readonly config = inject(AUTH_ENV_CONFIG);
  private readonly appShell = inject(AppShellCheckService);
  private appCheckTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;

  readonly company = inject(TenantService).activeTenant;
  readonly online = this.session.online;
  /** Epoch ms: end of the session without PIN, and end of the whole window. */
  readonly sessionEnds = signal<number | null>(null);
  readonly windowEnds = signal<number | null>(null);
  /** `null` while it is being checked. */
  readonly hasPin = signal<boolean | null>(null);
  /** `null` while it is being checked. */
  readonly appState = signal<AppShellState | null>(null);
  readonly copy = signal<OfflineCopyInfo | null>(null);
  readonly downloading = signal(false);
  readonly error = signal<string | null>(null);
  readonly downloaded = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.appCheckTimer);
    });
  }

  async ngOnInit(): Promise<void> {
    const expiry = readStoredTokenExpiry();
    if (expiry.kind === 'expiry') {
      this.sessionEnds.set(expiry.exp * 1000);
      this.windowEnds.set(expiry.exp * 1000 + graceMsOf(this.config));
    }
    void this.appShell.requestUpdate();
    void this.checkApp();
    this.hasPin.set(await this.pinLock.hasRecord());
    this.copy.set(await this.prepare.copyInfo());
  }

  /** Repeats until the app is saved, so the user sees it change without leaving the screen. */
  private async checkApp(): Promise<void> {
    const state = await this.appShell.check();
    if (this.destroyed) return;
    this.appState.set(state);
    if (state !== 'ready') this.appCheckTimer = setTimeout(() => void this.checkApp(), APP_CHECK_MS);
  }

  async download(): Promise<void> {
    if (this.downloading() || !this.online()) return;
    this.downloading.set(true);
    this.error.set(null);
    this.downloaded.set(false);
    // Best effort: asks the browser not to delete the data when space runs low.
    void navigator.storage?.persist?.().catch(() => undefined);
    const result = await this.prepare.download();
    this.copy.set(await this.prepare.copyInfo());
    this.downloading.set(false);
    if (result.ok) this.downloaded.set(true);
    else this.error.set(result.message);
  }
}
