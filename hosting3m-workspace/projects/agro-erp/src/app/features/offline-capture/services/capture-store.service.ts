import { Injectable, OnDestroy, inject } from '@angular/core';
import { IDBPDatabase, openDB } from 'idb';
import { SessionScope } from 'core-auth';
import { LoggerService } from '@core/services/logger.service';
import {
  CAPTURE_MAX_ITEMS, CAPTURE_SCHEMA_VERSION, CAPTURE_SENDING_STALE_MS, CaptureDraft, CaptureItem, CaptureNotice, CaptureQuestion, CaptureStatus,
} from '../models/capture.model';

/** Apart from `agroerp-offline`, which is wiped on logout and when the session ends: records not sent yet must survive both. */
export const CAPTURE_DB_NAME = 'agroerp-capture-outbox';
export const CAPTURE_STORE = 'captures';

export type CaptureAddResult = { ok: true; item: CaptureItem } | { ok: false; reason: 'full' | 'unavailable' };

/**
 * Counts and expenses waiting to be sent. Every operation takes the scope and only touches records of that user AND company.
 * Plaintext IndexedDB. Never throws; logs carry the error name only, never data, user or company.
 */
@Injectable({ providedIn: 'root' })
export class CaptureStoreService implements OnDestroy {
  private readonly logger = inject(LoggerService);
  private dbPromise: Promise<IDBPDatabase> | null = null;

  /** Oldest first. An interrupted send is reported as `unconfirmed`. `null` when the storage cannot be read. */
  async list(scope: SessionScope, now: Date = new Date()): Promise<CaptureItem[] | null> {
    try {
      const rows: unknown[] = await (await this.open()).getAll(CAPTURE_STORE);
      return rows
        .filter((row): row is CaptureItem => isOwn(row, scope))
        .map(item => ({ ...item, status: effectiveStatus(item, now) }))
        .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
    } catch (err) {
      this.logFailure('list', err);
      return null;
    }
  }

  async add(scope: SessionScope, draft: CaptureDraft, status: 'pending' | 'sending', now: Date = new Date()): Promise<CaptureAddResult> {
    const item: CaptureItem = {
      ...draft, id: crypto.randomUUID(), user: scope.user, id_company: scope.id_company, capturedAt: now.toISOString(),
      status, sendingAt: status === 'sending' ? now.toISOString() : null, accepted: [], notice: null, schemaVersion: CAPTURE_SCHEMA_VERSION,
    };
    try {
      const tx = (await this.open()).transaction(CAPTURE_STORE, 'readwrite', { durability: 'strict' });
      const own = (await tx.store.getAll()).filter((row): row is CaptureItem => isOwn(row, scope));
      const full = own.length >= CAPTURE_MAX_ITEMS;
      // The list is ordered by this time: two records of the same millisecond would swap places, because the id is random.
      const taken = new Set(own.map(row => row.capturedAt));
      for (let at = now.getTime(); taken.has(item.capturedAt);) item.capturedAt = new Date(++at).toISOString();
      await Promise.all([full ? undefined : tx.store.put(item), tx.done]);
      return full ? { ok: false, reason: 'full' } : { ok: true, item };
    } catch (err) {
      this.logFailure('add', err);
      return { ok: false, reason: 'unavailable' };
    }
  }

  /** Takes a record for sending, in ONE transaction: two tabs can never take the same one. Returns what to send, or null. */
  async claim(scope: SessionScope, id: string, accept?: CaptureQuestion, now: Date = new Date()): Promise<CaptureItem | null> {
    let claimed: CaptureItem | null = null;
    const ok = await this.change('claim', scope, id, ['pending', 'unconfirmed'], item => (claimed = {
      ...item, status: 'sending', sendingAt: now.toISOString(),
      accepted: accept && !item.accepted.includes(accept) ? [...item.accepted, accept] : item.accepted,
    }), now);
    return ok ? claimed : null;
  }

  /** Ends an attempt that did not record anything for sure. */
  release(scope: SessionScope, id: string, to: 'pending' | 'unconfirmed', notice: CaptureNotice | null): Promise<boolean> {
    return this.change('release', scope, id, ['sending'], item => ({ ...item, status: to, sendingAt: null, notice }));
  }

  /** New data keeps the id: if an earlier attempt was recorded, the server says so instead of recording it twice. */
  update(scope: SessionScope, id: string, draft: CaptureDraft): Promise<boolean> {
    return this.change('update', scope, id, ['pending', 'unconfirmed'], item => ({ ...item, ...draft, accepted: [], notice: null }));
  }

  remove(scope: SessionScope, id: string, expected: CaptureStatus): Promise<boolean> {
    return this.change('remove', scope, id, [expected], () => null);
  }

  ngOnDestroy(): void {
    this.dropConnection();
  }

  private async change(
    op: string, scope: SessionScope, id: string, expected: readonly CaptureStatus[], next: (item: CaptureItem) => CaptureItem | null, now = new Date(),
  ): Promise<boolean> {
    try {
      const tx = (await this.open()).transaction(CAPTURE_STORE, 'readwrite', { durability: 'strict' });
      const row: unknown = await tx.store.get(id);
      if (!isOwn(row, scope) || !expected.includes(effectiveStatus(row, now))) {
        await tx.done;
        return false;
      }
      const updated = next(row);
      await Promise.all([updated ? tx.store.put(updated) : tx.store.delete(id), tx.done]);
      return true;
    } catch (err) {
      this.logFailure(op, err);
      return false;
    }
  }

  private open(): Promise<IDBPDatabase> {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDBUnavailable'));
    this.dbPromise ??= openDB(CAPTURE_DB_NAME, 1, {
      upgrade: db => {
        if (!db.objectStoreNames.contains(CAPTURE_STORE)) db.createObjectStore(CAPTURE_STORE, { keyPath: 'id' });
      },
      blocking: () => this.dropConnection(),
      terminated: () => this.dropConnection(),
    }).catch(err => {
      this.dbPromise = null;
      throw err;
    });
    return this.dbPromise;
  }

  private dropConnection(): void {
    const pending = this.dbPromise;
    this.dbPromise = null;
    pending?.then(db => db.close()).catch(() => undefined);
  }

  private logFailure(op: string, err: unknown): void {
    this.logger.warn(`CaptureOutbox: ${op} failed`, err instanceof Error ? err.name : 'UnknownError');
  }
}

function isOwn(row: unknown, scope: SessionScope): row is CaptureItem {
  if (!row || typeof row !== 'object') return false;
  const item = row as Partial<CaptureItem>;
  return item.schemaVersion === CAPTURE_SCHEMA_VERSION && item.user === scope.user && item.id_company === scope.id_company
    && typeof item.id === 'string' && typeof item.capturedAt === 'string' && !!item.payload && !!item.input;
}

function effectiveStatus(item: CaptureItem, now: Date): CaptureStatus {
  if (item.status !== 'sending') return item.status;
  const since = Date.parse(item.sendingAt ?? '');
  return !Number.isFinite(since) || now.getTime() - since > CAPTURE_SENDING_STALE_MS ? 'unconfirmed' : 'sending';
}
