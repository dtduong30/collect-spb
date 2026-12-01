import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, pendingCount, rejectedRows, update, updateMany, write } from '../lib/local';
import { PUSH_BATCH, syncNow } from '../lib/sync-client';

const item = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, kind: 'watch', title: id, url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0, ...over }) as any;

const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const ok = (o: object = {}) => reply({ cursor: 1, changes: [], more: false, created: [], rejected: [], ...o });

beforeEach(async () => { await Promise.all([db.items, db.outbox, db.meta].map((t) => t.clear())); });

describe('updateMany', () => {
  it('N items -> N row changes + N outbox entries, one items-table notification', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => 'm' + i);
    for (const id of ids) await db.items.put(item(id));
    await db.outbox.clear();
    let ticks = 0;
    const sub = (await import('dexie')).liveQuery(() => db.items.toArray()).subscribe(() => ticks++);
    await new Promise((r) => setTimeout(r, 50));
    ticks = 0;
    await updateMany('items', [...ids, 'missing'], (i) => ({ ...i, status: 'done' }));
    await new Promise((r) => setTimeout(r, 50));
    sub.unsubscribe();
    expect((await db.items.toArray()).filter((i) => i.status === 'done' && i.updatedAt).length).toBe(20);
    expect((await db.outbox.toArray()).map((o) => o.id).sort()).toEqual([...ids].sort());
    expect(ticks).toBe(1);
  });
});

describe('local store + sync client', () => {
  it('5 offline writes are pending until syncNow clears them', async () => {
    for (const id of ['a', 'b', 'c']) await write('items', item(id));
    await write('items', item('a', { status: 'done' }));
    await write('items', item('b', { archived: true }));
    expect(await pendingCount()).toBe(5);
    const sent: any[] = [];
    const r = await syncNow(async (_u, init) => { sent.push(JSON.parse(String(init!.body))); return ok({ cursor: 7 }); });
    expect(r).toEqual({ pushed: 5, pulled: 0 });
    expect(await pendingCount()).toBe(0);
    expect(sent[0].changes.map((c: any) => c.row.id).sort()).toEqual(['a', 'b', 'c']); // one row per id
    expect((await db.meta.get('cursor'))?.value).toBe(7);
  });

  it('write stamps updatedAt', async () => {
    await write('items', item('a'));
    expect((await db.items.get('a'))!.updatedAt).toMatch(/^\d{4}-/);
  });

  it('update reads, changes, stamps and queues in one go; missing row or undefined fn result writes nothing', async () => {
    await db.items.put(item('a', { title: 'old', note: 'keep' }));
    const r = await update('items', 'a', (cur) => ({ ...cur, title: 'new' }));
    expect(r).toMatchObject({ title: 'new', note: 'keep', updatedAt: expect.stringMatching(/^\d{4}-/) });
    expect(await db.items.get('a')).toEqual(r);
    expect(await update('items', 'nope', (cur) => cur)).toBeUndefined();
    expect(await update('items', 'a', () => undefined)).toBeUndefined();
    expect((await db.outbox.toArray()).map((e) => e.id)).toEqual(['a']);
  });

  it('a pulled row overwrites local unless the outbox holds a newer entry', async () => {
    await write('items', item('a', { title: 'old' }));
    await write('items', item('b', { title: 'old' }));
    await syncNow(async () => ok());
    await write('items', item('b', { title: 'mine' })); // pending
    const r = await syncNow(async (_u, init) => {
      const c = JSON.parse(String(init!.body)).changes;
      return c.length ? ok({ changes: [{ table: 'items', row: item('a', { title: 'server' }) }, { table: 'items', row: item('b', { title: 'server' }) }] })
        : ok();
    });
    expect(r.pulled).toBe(2);
    expect((await db.items.get('a'))!.title).toBe('server');
    expect((await db.items.get('b'))!.title).toBe('server'); // b was in the sent snapshot, so server wins
  });

  it('edit during sync survives', async () => {
    await write('items', item('a', { title: 'v1' }));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const p = syncNow(async () => { await gate; return ok({ changes: [{ table: 'items', row: item('a', { title: 'server' }) }] }); });
    await new Promise((r) => setTimeout(r, 20));
    await write('items', item('a', { title: 'v2' }));
    release();
    await p;
    expect(await pendingCount()).toBe(1);
    expect((await db.items.get('a'))!.title).toBe('v2');
  });

  it('non-2xx clears nothing', async () => {
    await write('items', item('a'));
    await expect(syncNow(async () => reply({ error: 'x' }, 500))).rejects.toThrow();
    expect(await pendingCount()).toBe(1);
  });

  it('401 sends the page to /login and keeps the outbox for after re-login (R15)', async () => {
    await write('items', item('a'));
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    try {
      await expect(syncNow(async () => reply({ error: 'unauthorized' }, 401))).rejects.toThrow();
    } finally { vi.unstubAllGlobals(); }
    expect(assign).toHaveBeenCalledWith('/login');
    expect(await pendingCount()).toBe(1);
  });

  it('pulls until more is false', async () => {
    const cursors: number[] = [];
    const r = await syncNow(async (_u, init) => {
      const b = JSON.parse(String(init!.body)); cursors.push(b.cursor);
      const n = cursors.length;
      return ok({ cursor: n, more: n < 3, changes: [{ table: 'items', row: item('r' + n) }] });
    });
    expect(cursors).toEqual([0, 1, 2]);
    expect(r.pulled).toBe(3);
    expect(await db.items.count()).toBe(3);
  });

  it('rejected rows are kept aside with the row sent; outbox still cleared', async () => {
    await write('items', item('a'));
    await syncNow(async () => ok({ rejected: [{ table: 'items', id: 'a', error: 'nope' }] }));
    expect(await pendingCount()).toBe(0);
    const rej = await rejectedRows();
    expect(rej).toHaveLength(1);
    expect(rej[0]).toMatchObject({ table: 'items', id: 'a', error: 'nope', row: { id: 'a' } });
  });

  it('two concurrent syncNow calls never overlap', async () => {
    let live = 0, max = 0;
    const f = async () => { live++; max = Math.max(max, live); await new Promise((r) => setTimeout(r, 10)); live--; return ok(); };
    await Promise.all([syncNow(f), syncNow(f), syncNow(f)]);
    expect(max).toBe(1);
  });

  it('pushes the outbox in batches of PUSH_BATCH until empty', async () => {
    expect(PUSH_BATCH).toBe(200);
    for (let i = 0; i < 450; i++) await write('items', item('b' + i));
    const sizes: number[] = [];
    const r = await syncNow(async (_u, init) => { sizes.push(JSON.parse(String(init!.body)).changes.length); return ok(); });
    expect(sizes).toEqual([200, 200, 50]);
    expect(r.pushed).toBe(450);
    expect(await pendingCount()).toBe(0);
  });

  it('a failing 2nd batch keeps the unsent rows in the outbox', async () => {
    for (let i = 0; i < 450; i++) await write('items', item('b' + i));
    let n = 0;
    await expect(syncNow(async () => (++n === 2 ? reply({ error: 'x' }, 500) : ok()))).rejects.toThrow();
    expect(await pendingCount()).toBe(250);
  });

  it('a pulled older server copy never overwrites a row still waiting in a later batch', async () => {
    for (let i = 0; i < 450; i++) await write('items', item('b' + i, { title: 'edit' }));
    let n = 0;
    const server = item('b449', { title: 'old server copy', seq: 3 });
    await expect(syncNow(async () => (++n === 1 ? ok({ changes: [{ table: 'items', row: server }] }) : reply({ error: 'x' }, 500)))).rejects.toThrow();
    expect((await db.items.get('b449'))!.title).toBe('edit');
    expect((await db.outbox.toArray()).some((e) => e.id === 'b449')).toBe(true);
  });

  describe('v3 upgrade', () => {
    it('wipes v1 data but keeps the pin', async () => {
      const Dexie = (await import('dexie')).default;
      db.close();
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.deleteDatabase('art-pulse');
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
      const v2 = new Dexie('art-pulse') as any;
      v2.version(2).stores({
        items: 'id, type, kind, siteId, status, inbox, addedAt, *people, *tags',
        people: 'id', tags: 'id', sites: 'id', collections: 'id',
        outbox: '++n, table, id',
        meta: 'key',
      });
      await v2.open();
      await v2.items.add({ id: 'old-item', type: 'watch', kind: 'film', title: 'old', updatedAt: '', deletedAt: null, seq: 0, people: [], tags: [] });
      await v2.meta.put({ key: 'pin', value: '1234' });
      await v2.meta.put({ key: 'cursor', value: 99 });
      await v2.close();

      await db.open();
      expect(await db.items.count()).toBe(0);
      expect(await db.meta.get('cursor')).toBeUndefined();
      const pin = await db.meta.get('pin');
      expect(pin).toBeDefined();
      expect(pin!.value).toBe('1234');
    });
  });
});
