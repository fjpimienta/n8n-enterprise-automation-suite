import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { TestBed } from '@angular/core/testing';
import { CHAT_OUTBOX_MAX_ITEMS, CHAT_OUTBOX_MAX_TEXT, CHAT_SENDING_STALE_MS } from '../models/chat-outbox.model';
import { ChatOutboxStoreService } from './chat-outbox-store.service';

const ana = { user: 'ana', id_company: 7 };

describe('ChatOutboxStoreService', () => {
  let store: ChatOutboxStoreService;

  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    TestBed.resetTestingModule();
    store = TestBed.inject(ChatOutboxStoreService);
  });
  afterEach(() => vi.unstubAllGlobals());

  async function add(text = 'hola', status: 'pending' | 'sending' = 'pending', now = new Date(), scope = ana) {
    const res = await store.add(scope, text, status, now);
    if (!res.ok) throw new Error(res.reason);
    return res.item;
  }

  it('keeps messages apart by user and by company, for reading and for writing', async () => {
    const item = await add();
    for (const other of [{ user: 'ana', id_company: 8 }, { user: 'beto', id_company: 7 }]) {
      expect(await store.list(other)).toEqual([]);
      expect(await store.remove(other, item.id, 'pending')).toBe(false);
      expect(await store.updateText(other, item.id, 'x')).toBe(false);
      expect(await store.claim(other, item.id, 'pending')).toBeNull();
    }
    expect((await store.list(ana))?.map(i => i.text)).toEqual(['hola']);
  });

  it('lists oldest first and stores the Mexico City day, not the UTC day', async () => {
    await add('b', 'pending', new Date('2026-12-29T03:00:00Z'));
    await add('a', 'pending', new Date('2026-12-28T15:00:00Z'));
    const rows = await store.list(ana);
    expect(rows?.map(i => i.text)).toEqual(['a', 'b']);
    expect(rows?.map(i => i.capturedDay)).toEqual(['2026-12-28', '2026-12-28']);
  });

  it('lets only one of two simultaneous claims win', async () => {
    const item = await add();
    const claims = await Promise.all([
      store.claim(ana, item.id, 'pending'), store.claim(ana, item.id, 'pending'),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it('reads an interrupted send as unconfirmed, never as pending', async () => {
    const start = new Date('2026-12-28T15:00:00Z');
    const item = await add('hola', 'sending', start);
    expect((await store.list(ana, new Date(start.getTime() + 1000)))?.[0].status).toBe('sending');
    const later = new Date(start.getTime() + CHAT_SENDING_STALE_MS + 1);
    expect((await store.list(ana, later))?.[0].status).toBe('unconfirmed');
    expect(await store.claim(ana, item.id, 'pending', later)).toBeNull();
    expect((await store.claim(ana, item.id, 'unconfirmed', later))?.id).toBe(item.id);
  });

  it('gives a new id, and only one row, to an unconfirmed message whose id is not safe to repeat', async () => {
    const item = await add('hola', 'sending');
    await store.release(ana, item.id, 'unconfirmed', false);
    const claimed = await store.claim(ana, item.id, 'unconfirmed');
    expect(claimed?.id).not.toBe(item.id);
    expect(await store.list(ana)).toEqual([claimed]);
    expect(claimed).toMatchObject({ text: 'hola', capturedAt: item.capturedAt, status: 'sending', safeRetry: true });
  });

  it('edits only pending messages', async () => {
    const item = await add('hola', 'sending');
    expect(await store.updateText(ana, item.id, 'otro')).toBe(false);
  });

  it('refuses long messages and a full list, without dropping what is saved', async () => {
    expect(await store.add(ana, 'x'.repeat(CHAT_OUTBOX_MAX_TEXT + 1), 'pending')).toEqual({ ok: false, reason: 'too-long' });
    for (let i = 0; i < CHAT_OUTBOX_MAX_ITEMS; i++) await add(`m${i}`);
    expect(await store.add(ana, 'uno más', 'pending')).toEqual({ ok: false, reason: 'full' });
    expect(await store.list(ana)).toHaveLength(CHAT_OUTBOX_MAX_ITEMS);
  });

  it('reports an unavailable storage instead of throwing', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(await store.add(ana, 'hola', 'pending')).toEqual({ ok: false, reason: 'unavailable' });
    expect(await store.list(ana)).toBeNull();
  });
});
