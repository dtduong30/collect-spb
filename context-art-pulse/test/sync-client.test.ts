import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/local';
import { __testReset, pendingChanges, resetAndPull, syncNow } from '../lib/sync-client';

const item = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, kind: 'watch', title: id, url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0, ...over }) as any;

const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const ok = (o: object = {}) => reply({ cursor: 1, changes: [], more: false, created: [], rejected: [], ...o });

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