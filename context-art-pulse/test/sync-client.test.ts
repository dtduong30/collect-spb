import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/local';
import { __testReset, pendingChanges, resetAndPull, reconcile, syncNow } from '../lib/sync-client';

const item = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, kind: 'watch', title: id, url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0, ...over }) as any;

const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const ok = (o: object = {}) => reply({ cursor: 1, changes: [], more: false, created: [], rejected: [], ...o });

const idsReply = (ids: Record<string, string[]>, status = 200) => new Response(JSON.stringify(ids), { status });
const allIds = { items: ['a', 'b'], watch_logs: [], people: [], tags: [], saved_filters: [] };
const emptyIds = { items: [], watch_logs: [], people: [], tags: [], saved_filters: [] };

beforeEach(async () => {
  __testReset();
  await Promise.all([db.items, db.watch_logs, db.people, db.tags, db.saved_filters, db.outbox, db.meta].map((t) => t.clear()));
});

describe('resetAndPull', () => {
  it('first request after reset has cursor 0 and no changes even when outbox had rows', async () => {
    await db.items.put(item('a'));
    await db.outbox.add({ table: 'items', id: 'a' });
    const sent: any[] = [];
    const r = await resetAndPull(async (_u: any, init: any) => {
      sent.push(JSON.parse(String(init!.body)));
      return ok();
    });
    expect(r.pulled).toBe(0);
    expect(sent[0]).toEqual({ cursor: 0, changes: [] });
  });

  it('local rows that the server does not return are gone afterwards', async () => {
    await db.items.put(item('gone'));
    await db.items.put(item('kept'));
    const r = await resetAndPull(async () => ok({ changes: [{ table: 'items', row: item('kept') }] }));
    expect(r.pulled).toBe(1);
    expect(await db.items.get('gone')).toBeUndefined();
    expect((await db.items.get('kept'))!.id).toBe('kept');
  });

  it('the pin survives', async () => {
    await db.meta.put({ key: 'pin', value: '1234' });
    await db.meta.put({ key: 'cursor', value: 9 });
    await resetAndPull(async () => ok());
    const pin = await db.meta.get('pin');
    expect(pin).toBeDefined();
    expect(pin!.value).toBe('1234');
  });

  it('a reset waits for a sync that is already running', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;
    const f = async (_u: any, init: any) => {
      calls++;
      if (calls === 1) {
        await gate;
        return ok({ changes: [{ table: 'items', row: item('from-sync') }] });
      }
      return ok();
    };
    const syncP = syncNow(f);
    await new Promise((r) => setTimeout(r, 20));
    const resetP = resetAndPull(f);
    await new Promise((r) => setTimeout(r, 20));
    // only the first sync has fired so far; reset is blocked on it
    expect(calls).toBe(1);
    release();
    await syncP;
    const res = await resetP;
    // the first sync's row is gone (tables cleared), then reset's pull returns nothing
    expect(res.pulled).toBe(0);
    expect(calls).toBe(2);
    expect(await db.items.get('from-sync')).toBeUndefined();
  });

  it('concurrent resetAndPull calls share the same reset', async () => {
    let calls = 0;
    const f = async () => { calls++; return ok(); };
    const p1 = resetAndPull(f);
    const p2 = resetAndPull(f);
    await Promise.all([p1, p2]);
    expect(calls).toBe(1); // one reset ran, not two
  });
});

describe('pendingChanges', () => {
  it('counts the outbox rows', async () => {
    expect(await pendingChanges()).toBe(0);
    await db.outbox.add({ table: 'items', id: 'a' });
    expect(await pendingChanges()).toBe(1);
    await db.outbox.add({ table: 'items', id: 'b' });
    expect(await pendingChanges()).toBe(2);
  });
});

describe('reconcile', () => {
  it('removes local rows missing from the server list', async () => {
    await db.items.put(item('a'));
    const r = await reconcile(async () => idsReply(emptyIds));
    expect(r.removed).toBe(1);
    expect(await db.items.get('a')).toBeUndefined();
  });

  it('keeps a local row that is in the outbox even when missing from the server list', async () => {
    await db.items.put(item('b'));
    await db.outbox.add({ table: 'items', id: 'b' });
    const r = await reconcile(async () => idsReply(emptyIds));
    expect(r.removed).toBe(0);
    expect(await db.items.get('b')).not.toBeUndefined();
  });

  it('keeps a row present on the server list', async () => {
    await db.items.put(item('c'));
    const serverIds = { items: ['c'], watch_logs: [], people: [], tags: [], saved_filters: [] };
    const r = await reconcile(async () => idsReply(serverIds));
    expect(r.removed).toBe(0);
    expect(await db.items.get('c')).not.toBeUndefined();
  });

  it('removes nothing on a non-ok response', async () => {
    await db.items.put(item('d'));
    const r = await reconcile(async () => new Response('{}', { status: 500 }));
    expect(r.removed).toBe(0);
    expect(await db.items.get('d')).not.toBeUndefined();
  });

  it('returns the correct removed count', async () => {
    await db.items.put(item('x'));
    await db.items.put(item('y'));
    await db.items.put(item('z'));
    const serverIds = { items: ['z'], watch_logs: [], people: [], tags: [], saved_filters: [] };
    const r = await reconcile(async () => idsReply(serverIds));
    expect(r.removed).toBe(2);
    expect(await db.items.get('x')).toBeUndefined();
    expect(await db.items.get('y')).toBeUndefined();
    expect(await db.items.get('z')).not.toBeUndefined();
  });
});
describe('reconcile holds the sync lock', () => {
  it('a sync requested during reconcile waits until reconcile is done', async () => {
    const { reconcile, syncNow, __testReset } = await import('../lib/sync-client');
    __testReset();
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fetcher = (async (url: string) => {
      if (url === '/api/ids') { order.push('ids'); await gate; return new Response(JSON.stringify({ items: [], watch_logs: [], people: [], tags: [], saved_filters: [] })); }
      order.push('sync');
      return new Response(JSON.stringify({ cursor: 0, changes: [], more: false, created: [], rejected: [] }));
    }) as unknown as typeof fetch;
    const r = reconcile(fetcher);
    await new Promise((x) => setTimeout(x, 10));
    const s = syncNow(fetcher);
    await new Promise((x) => setTimeout(x, 10));
    expect(order).toEqual(['ids']); // the sync has not started yet
    release();
    await r; await s;
    expect(order).toEqual(['ids', 'sync']);
  });
});

describe('locks are released', () => {
  const ok = (body: object) => new Response(JSON.stringify(body));
  const fetcher = (async (url: string) => url === '/api/ids'
    ? ok({ items: [], watch_logs: [], people: [], tags: [], saved_filters: [] })
    : ok({ cursor: 0, changes: [], more: false, created: [], rejected: [] })) as unknown as typeof fetch;
  it('a normal sync runs once after a reset has finished (no endless waiting)', async () => {
    const m = await import('../lib/sync-client');
    m.__testReset();
    await m.resetAndPull(fetcher);
    let calls = 0;
    const counting = (async (u: string, i: RequestInit) => { calls++; return fetcher(u, i); }) as unknown as typeof fetch;
    await m.syncNow(counting);
    expect(calls).toBe(1);
  });
  it('a normal sync runs once after a reconcile has finished', async () => {
    const m = await import('../lib/sync-client');
    m.__testReset();
    await m.reconcile(fetcher);
    let calls = 0;
    const counting = (async (u: string, i: RequestInit) => { calls++; return fetcher(u, i); }) as unknown as typeof fetch;
    await m.syncNow(counting);
    expect(calls).toBe(1);
  });
});

describe('sameRow (skip echoed rows so a save does not re-render twice)', () => {
  it('ignores seq and key order, sees any other difference', async () => {
    const { sameRow } = await import('../lib/sync-client');
    const a = { id: 'x', title: 't', tags: ['a'], seq: 1, updatedAt: 'u' };
    expect(sameRow(a, { updatedAt: 'u', seq: 9, tags: ['a'], title: 't', id: 'x' })).toBe(true);
    expect(sameRow(a, { ...a, tags: ['a', 'b'] })).toBe(false);
    expect(sameRow(a, { ...a, title: 'T' })).toBe(false);
    expect(sameRow(a, { ...a, extra: null })).toBe(false);
  });
});
