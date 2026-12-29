import { Injectable, OnDestroy, inject } from '@angular/core';
import { IDBPDatabase, openDB } from 'idb';
import { SessionScope } from 'core-auth';
import { LoggerService } from '@core/services/logger.service';
import { todayInMexicoCity } from '@features/livestock/panel-livestock.util';
import {
  CHAT_OUTBOX_MAX_ITEMS, CHAT_OUTBOX_MAX_TEXT, CHAT_OUTBOX_SCHEMA_VERSION, CHAT_SENDING_STALE_MS, ChatOutboxItem, ChatOutboxStatus
} from '../models/chat-outbox.model';

/**
 * Separate database on purpose: `agroerp-offline` is wiped on logout and when the token expires, and a message the
 * user has not sent yet must survive both. Items stay parked until the same user and company come back.
 */
export const CHAT_OUTBOX_DB_NAME = 'agroerp-chat-outbox';
export const CHAT_OUTBOX_STORE = 'messages';

export type ChatOutboxAddResult = { ok: true; item: ChatOutboxItem } | { ok: false; reason: 'full' | 'too-long' | 'unavailable' };

/**
 * Chat messages waiting to be sent. Every operation takes the scope and only touches rows of that user AND company.
 * Plaintext IndexedDB. Never throws; logs carry the error name only, never text, user or company.
 */
@Injectable({ providedIn: 'root' })
export class ChatOutboxStoreService implements OnDestroy {
  private readonly logger = inject(LoggerService);
  private dbPromise: Promise<IDBPDatabase> | null = null;

  /** Oldest first. A stale `sending` row is reported as `unconfirmed`. `null` when the storage cannot be read. */
  async list(scope: SessionScope, now: Date = new Date()): Promise<ChatOutboxItem[] | null> {
    try {
      const rows: unknown[] = await (await this.open()).getAll(CHAT_OUTBOX_STORE);
      return rows
        .filter((row): row is ChatOutboxItem => isOwnItem(row, scope))
        .map(item => (isStaleSending(item, now) ? { ...item, status: 'unconfirmed' as const } : item))
        .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
    } catch (err) {
      this.logFailure('list', err);
      return null;
    }
  }

  async add(scope: SessionScope, text: string, status: 'pending' | 'sending', now: Date = new Date()): Promise<ChatOutboxAddResult> {
    if (text.length > CHAT_OUTBOX_MAX_TEXT) return { ok: false, reason: 'too-long' };
    const item: ChatOutboxItem = {
      id: crypto.randomUUID(),
      user: scope.user,
      id_company: scope.id_company,
      text,
      capturedAt: now.toISOString(),
      capturedDay: todayInMexicoCity(now),
      status,
      sendingAt: status === 'sending' ? now.toISOString() : null,
      safeRetry: status === 'sending',
      schemaVersion: CHAT_OUTBOX_SCHEMA_VERSION,
    };
    try {
      const tx = (await this.open()).transaction(CHAT_OUTBOX_STORE, 'readwrite', { durability: 'strict' });
      const own = (await tx.store.getAll()).filter(row => isOwnItem(row, scope));
      const full = own.length >= CHAT_OUTBOX_MAX_ITEMS;
      await Promise.all([full ? undefined : tx.store.put(item), tx.done]);
      return full ? { ok: false, reason: 'full' } : { ok: true, item };
    } catch (err) {
      this.logFailure('add', err);
      return { ok: false, reason: 'unavailable' };
    }
  }

  /**
   * Claims a message for sending. Compare-and-set in ONE transaction: it applies only when the stored status (stale rule included)
   * is `from`, so two tabs can never claim the same message. Returns the row to send, with a NEW id when the old one is not safe to repeat.
   */
  async claim(scope: SessionScope, id: string, from: 'pending' | 'unconfirmed', now: Date = new Date()): Promise<ChatOutboxItem | null> {
    let claimed: ChatOutboxItem | null = null;
    const ok = await this.change('claim', scope, id, from, now, item => (claimed = {
      ...item, id: from === 'pending' || item.safeRetry ? item.id : crypto.randomUUID(), status: 'sending', sendingAt: now.toISOString(), safeRetry: true,
    }));
    return ok ? claimed : null;
  }

  /** Ends an attempt. `safeRetry` says whether the server can recognize this id if it is sent again. */
  async release(scope: SessionScope, id: string, to: 'pending' | 'unconfirmed', safeRetry: boolean): Promise<boolean> {
    return this.change('release', scope, id, 'sending', new Date(), item => ({ ...item, status: to, sendingAt: null, safeRetry }));
  }

  /** Only a `pending` message can be edited. */
  async updateText(scope: SessionScope, id: string, text: string): Promise<boolean> {
    if (!text.trim() || text.length > CHAT_OUTBOX_MAX_TEXT) return false;
    return this.change('updateText', scope, id, 'pending', new Date(), item => ({ ...item, text }));
  }

  /** Deletes the message only if it still has the status the caller saw. */
  async remove(scope: SessionScope, id: string, expected: ChatOutboxStatus): Promise<boolean> {
    return this.change('remove', scope, id, expected, new Date(), () => null);
  }

  ngOnDestroy(): void {
    this.dropConnection();
  }

  private async change(
    op: string, scope: SessionScope, id: string, expected: ChatOutboxStatus, now: Date, next: (item: ChatOutboxItem) => ChatOutboxItem | null
  ): Promise<boolean> {
    try {
      const tx = (await this.open()).transaction(CHAT_OUTBOX_STORE, 'readwrite', { durability: 'strict' });
      const row: unknown = await tx.store.get(id);
      const current = isOwnItem(row, scope) ? (isStaleSending(row, now) ? 'unconfirmed' : row.status) : null;
      if (!isOwnItem(row, scope) || current !== expected) {
        await tx.done;
        return false;
      }
      const updated = next(row);
      await Promise.all([updated?.id === id ? undefined : tx.store.delete(id), updated ? tx.store.put(updated) : undefined, tx.done]);
      return true;
    } catch (err) {
      this.logFailure(op, err);
      return false;
    }
  }

  private open(): Promise<IDBPDatabase> {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDBUnavailable'));
    this.dbPromise ??= openDB(CHAT_OUTBOX_DB_NAME, 1, {
      upgrade: db => {
        if (!db.objectStoreNames.contains(CHAT_OUTBOX_STORE)) db.createObjectStore(CHAT_OUTBOX_STORE, { keyPath: 'id' });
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
    this.logger.warn(`ChatOutbox: ${op} failed`, err instanceof Error ? err.name : 'UnknownError');
  }
}

function isOwnItem(row: unknown, scope: SessionScope): row is ChatOutboxItem {
  if (!row || typeof row !== 'object') return false;
  const item = row as Partial<ChatOutboxItem>;
  return item.schemaVersion === CHAT_OUTBOX_SCHEMA_VERSION
    && item.user === scope.user && item.id_company === scope.id_company
    && typeof item.id === 'string' && typeof item.text === 'string' && typeof item.capturedAt === 'string';
}

function isStaleSending(item: ChatOutboxItem, now: Date): boolean {
  if (item.status !== 'sending') return false;
  const since = Date.parse(item.sendingAt ?? '');
  return !Number.isFinite(since) || now.getTime() - since > CHAT_SENDING_STALE_MS;
}
