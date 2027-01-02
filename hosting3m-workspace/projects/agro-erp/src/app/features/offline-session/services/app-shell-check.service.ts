import { Injectable, inject } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';

/** `unknown`: it cannot be checked now (no connection, or the browser has no service worker). */
export type AppShellState = 'ready' | 'downloading' | 'unknown';

const SHELL_GROUP = 'app-shell';
/** Name Angular's worker gives to the cache of the shell of each version: `ngsw:<scope>:<version>:assets:app-shell:cache`. */
const SHELL_CACHE = new RegExp(`^ngsw:.*:assets:${SHELL_GROUP}:cache$`);

/**
 * Tells whether the published version of the app is completely saved on the device. An active worker is not enough: it takes control
 * before its files finish downloading, and going offline in between leaves an app that answers 504 when it is opened.
 */
@Injectable({ providedIn: 'root' })
export class AppShellCheckService {
  private readonly updates = inject(SwUpdate, { optional: true });

  /** Asks the worker to download the published version now instead of waiting for its idle check. Never throws. */
  async requestUpdate(): Promise<void> {
    if (!this.updates?.isEnabled) return;
    await this.updates.checkForUpdate().catch(() => false);
  }

  async check(): Promise<AppShellState> {
    try {
      if (!navigator.serviceWorker || typeof caches === 'undefined') return 'unknown';
      const response = await fetch(`/ngsw.json?ngsw-cache-bust=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) return 'unknown';
      const files = shellFiles(await response.json());
      if (!files.length) return 'unknown';
      return navigator.serviceWorker.controller && await this.isSaved(files) ? 'ready' : 'downloading';
    } catch {
      return 'unknown';
    }
  }

  /** All the files in ONE cache: files spread over two versions do not make a version that can open. */
  private async isSaved(files: string[]): Promise<boolean> {
    for (const name of (await caches.keys()).filter(key => SHELL_CACHE.test(key))) {
      const saved = new Set((await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname));
      if (files.every(file => saved.has(file))) return true;
    }
    return false;
  }
}

function shellFiles(manifest: unknown): string[] {
  const groups = (manifest as { assetGroups?: { name?: string; urls?: string[] }[] } | null)?.assetGroups;
  return groups?.find(group => group.name === SHELL_GROUP)?.urls ?? [];
}
