import { Injectable } from '@angular/core';

export const PROBE_TIMEOUT_MS = 6000;

/**
 * `navigator.onLine` stays true with bars but no data, common in the field. A small GET to our own site before sending tells
 * "certainly not sent" apart from "sent, answer lost". `ngsw-bypass` keeps the service worker from answering it.
 */
@Injectable({ providedIn: 'root' })
export class ConnectionProbeService {
  async isReachable(): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      await fetch(`/manifest.webmanifest?ngsw-bypass=1&t=${Date.now()}`, {
        method: 'GET', cache: 'no-store', credentials: 'omit', signal: controller.signal,
      });
      return true; // any HTTP answer proves there is a connection
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
