import { describe, expect, it } from 'vitest';
import { applyAndPull, parseSyncBody, type Change } from '../lib/sync-server';
import type { Item } from '../lib/types';
import { testDb } from './helpers';

const T0 = '2026-11-26T10:00:00.000Z';
const at = (min: number) => new Date(Date.parse(T0) + min * 60_000).toISOString();
const item = (id: string, o: Partial<Item> = {}): Item => ({
  id, type: 'watch', kind: 'video', title: 'clip ' + id, url: null, urlCanon: null, code: null, people: [], tags: [],
  siteId: null, collectionId: null, status: null, progress: null, note: null, nsfw: false, secret: false, inbox: '',
  archived: false, fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0, postToDiscord: false, sources: [],
  addedAt: T0, updatedAt: T0, deletedAt: null, seq: 0, ...o,
});
const push = (db: Awaited<ReturnType<typeof testDb>>, rows: Item[], cursor = 0) =>
  applyAndPull(db, { cursor, changes: rows.map((row): Change => ({ table: 'items', row })) });
const pulled = (r: { changes: Change[] }, id: string) => r.changes.filter((c) => c.row.id === id).map((c) => c.row as Item);

describe('applyAndPull', () => {
  it('newer incoming is written with a new seq; older is ignored and the stored row comes back', async () => {
    const db = await testDb();
    const a = await push(db, [item('a', { title: 'v1' })]);
    expect(a.created).toEqual(['a']);
    const seq1 = pulled(a, 'a')[0].seq;
    const b = await push(db, [item('a', { title: 'v2', updatedAt: at(1) })], a.cursor);
    expect(pulled(b, 'a')[0]).toMatchObject({ title: 'v2' });
    expect(pulled(b, 'a')[0].seq).toBeGreaterThan(seq1);
    expect(b.created).toEqual([]);
    const c = await push(db, [item('a', { title: 'old', updatedAt: at(-1) })], 0);
    expect(pulled(c, 'a')).toEqual([expect.objectContaining({ title: 'v2' })]);
  });
  it('tie and skew', async () => {
    const db = await testDb();
    await push(db, [item('a', { title: 'stored', updatedAt: at(5) })]);
    const tie = await push(db, [item('a', { title: 'incoming', updatedAt: at(5) })]);
    expect(pulled(tie, 'a')[0].title).toBe('incoming');
    const skew = await push(db, [item('a', { title: 'phone behind', updatedAt: at(0) })]);
    expect(skew.rejected).toEqual([]);
    expect(pulled(skew, 'a')[0].title).toBe('incoming');
  });
  it('a future updated_at (device clock ahead) wins, by design', async () => {
    const db = await testDb();
    await push(db, [item('a', { title: 'clock ahead', updatedAt: at(24 * 60) })]);
    const r = await push(db, [item('a', { title: 'correct clock, later edit', updatedAt: at(10) })]);
    expect(pulled(r, 'a')[0]).toMatchObject({ title: 'clock ahead', updatedAt: at(24 * 60) });
  });
  it('a device update never overwrites the server-owned title fetch columns (R11)', async () => {
    const db = await testDb();
    await push(db, [item('a', { fetchedTitle: 'from device', titleFetch: 'pending', titleFetchAttempts: 2 })]);
    await db.query(`update items set fetched_title = 'Fetched', title_fetch = 'ok', title_fetch_attempts = 1 where id = 'a'`);
    const r = await push(db, [item('a', { title: 'edited', updatedAt: at(1) })]);
    expect(pulled(r, 'a')[0]).toMatchObject({ title: 'edited', fetchedTitle: 'Fetched', titleFetch: 'ok', titleFetchAttempts: 1 });
  });
  it('a stale device push keeps the inbox a title fetch cleared (R17)', async () => {
    const db = await testDb();
    await push(db, [item('a', { inbox: 'Link chưa có mô tả' })]);
    await db.query(`update items set fetched_title = 'Fetched', title_fetch = 'ok', inbox = '' where id = 'a'`);
    const r = await push(db, [item('a', { inbox: 'Link chưa có mô tả', note: 'edited', updatedAt: at(1) })]);
    expect(pulled(r, 'a')[0]).toMatchObject({ inbox: '', note: 'edited' });
  });
  it('a delete propagates as a row', async () => {
    const db = await testDb();
    const a = await push(db, [item('a')]);
    const b = await push(db, [item('a', { deletedAt: at(1), updatedAt: at(1) })], a.cursor);
    expect(pulled(b, 'a')[0].deletedAt).toBe(at(1));
  });
  it('unique conflict merges into the existing row and tombstones the incoming id', async () => {
    const db = await testDb();
    const src = (raw: string) => ({ origin: 'app', group: 'quick', raw });
    await push(db, [item('old', { urlCanon: 'ex1/v/1', url: 'https://ex1.test/v/1', people: ['p_a'], tags: ['t_x'], sources: [src('one')] })]);
    const r = await push(db, [item('new', { urlCanon: 'ex1/v/1', url: 'https://www.ex1.test/v/1', people: ['p_b'], tags: ['t_x', 't_y'], sources: [src('two')], updatedAt: at(1) })]);
    expect(r.rejected).toEqual([]);
    expect(r.created).toEqual([]);
    expect(pulled(r, 'old')[0]).toMatchObject({ people: ['p_a', 'p_b'], tags: ['t_x', 't_y'], sources: [src('one'), src('two')], deletedAt: null });
    expect(pulled(r, 'new')[0].deletedAt).not.toBeNull();
    const again = await push(db, [item('new', { urlCanon: 'ex1/v/1', people: ['p_b'], sources: [src('two')], updatedAt: at(1) })]);
    expect(again.rejected).toEqual([]); // a retried push (lost response) merges again, idempotently
    expect(pulled(again, 'old')[0].sources).toHaveLength(2);
  });
  it('unique-conflict merge keeps the stored updated_at but bumps seq', async () => {
    const db = await testDb();
    const a = await push(db, [item('old', { urlCanon: 'ex1/v/1', updatedAt: at(0) })]);
    const seq0 = pulled(a, 'old')[0].seq;
    const r = await push(db, [item('new', { urlCanon: 'ex1/v/1', people: ['p_b'], updatedAt: at(30) })]);
    const old = pulled(r, 'old')[0];
    expect(old).toMatchObject({ updatedAt: at(0), people: ['p_b'] });
    expect(old.seq).toBeGreaterThan(seq0);
  });
  it('bad rows are rejected, good rows still apply', async () => {
    const db = await testDb();
    const r = await applyAndPull(db, { cursor: 0, changes: [
      { table: 'nope' as any, row: { id: 'x' } as any },
      { table: 'items', row: { id: 'y', updatedAt: T0 } as any },
      { table: 'items', row: item('z') },
    ] });
    expect(r.rejected.map((x) => x.id)).toEqual(['x', 'y']);
    expect(pulled(r, 'z')).toHaveLength(1);
  });
  it('unknown columns are ignored, never reach SQL', async () => {
    const db = await testDb();
    const r = await push(db, [{ ...item('a'), seq: 999, ['title = 1; drop table items; --' as any]: 1 } as Item]);
    expect(r.rejected).toEqual([]);
    expect(pulled(r, 'a')[0].seq).toBeLessThan(999);
  });
  it('paging: 1,200 rows drain in three pulls', async () => {
    const db = await testDb();
    await db.query(`insert into collections select 'c' || g, 'n', now(), null, nextval('change_seq') from generate_series(1, 1200) g`);
    let cursor = 0; const pages: number[] = []; let more = true;
    while (more) { const r = await applyAndPull(db, { cursor, changes: [] }); pages.push(r.changes.length); cursor = r.cursor; more = r.more; }
    expect(pages).toEqual([500, 500, 200]);
    expect((await applyAndPull(db, { cursor, changes: [] })).changes).toEqual([]);
  });
  it('skewed older push with a current cursor still gets the stored row back', async () => {
    const db = await testDb();
    const a = await push(db, [item('x', { title: 'A wins', updatedAt: at(0) })]);
    const b = await push(db, [item('x', { title: 'B behind', updatedAt: at(-2) })], a.cursor);
    expect(pulled(b, 'x')).toEqual([expect.objectContaining({ title: 'A wins' })]);
  });
  it('editing an existing item into another live url is rejected, nothing merged or deleted', async () => {
    const db = await testDb();
    await push(db, [item('a', { urlCanon: 'ex1/v/1' }), item('b', { urlCanon: 'ex1/v/2', status: 'Đang xem', note: 'n', people: ['p_x'] })]);
    const r = await push(db, [item('b', { urlCanon: 'ex1/v/1', status: 'Đang xem', note: 'n', people: ['p_x'], updatedAt: at(1) })]);
    expect(r.rejected).toEqual([expect.objectContaining({ id: 'b' })]);
    const rows = await db.query(`select id, url_canon, people, deleted_at from items order by id`);
    expect(rows).toEqual([
      { id: 'a', url_canon: 'ex1/v/1', people: [], deleted_at: null },
      { id: 'b', url_canon: 'ex1/v/2', people: ['p_x'], deleted_at: null },
    ]);
  });
  it('created skips items that arrive already deleted', async () => {
    const db = await testDb();
    const r = await push(db, [item('gone', { deletedAt: at(1), updatedAt: at(1) }), item('live')]);
    expect(r.created).toEqual(['live']);
  });
  it('null and non-object entries are rejected, not thrown', async () => {
    const db = await testDb();
    const r = await applyAndPull(db, { cursor: 0, changes: [null, 5, 'x', [], { table: 'items', row: null }, { table: 'items', row: item('ok') }] as any });
    expect(r.rejected).toHaveLength(5);
    expect(pulled(r, 'ok')).toHaveLength(1);
  });
});

describe('parseSyncBody', () => {
  it('cursor must be a finite integer >= 0, changes an array', () => {
    for (const cursor of [-1, 1.5, Infinity, NaN, '0', null, undefined, 2 ** 60])
      expect(parseSyncBody({ cursor, changes: [] })).toHaveProperty('error');
    for (const body of [null, 'x', [], { cursor: 0 }, { cursor: 0, changes: {} }]) expect(parseSyncBody(body)).toHaveProperty('error');
    expect(parseSyncBody({ cursor: 0, changes: [] })).toEqual({ body: { cursor: 0, changes: [] } });
    expect(parseSyncBody({ cursor: 42, changes: [null] })).toEqual({ body: { cursor: 42, changes: [null] } });
  });

  it('mixed push: only item rows open a transaction; outcomes unchanged', async () => {
    const db = await testDb();
    let tx = 0;
    const counted = { ...db, transaction: ((fn: any) => { tx++; return db.transaction(fn); }) as typeof db.transaction };
    const r = await applyAndPull(counted, { cursor: 0, changes: [
      { table: 'tags', row: { id: 't1', name: 'x', grp: 'g', aliases: [], updatedAt: T0 } as any },
      { table: 'items', row: item('a') },
      { table: 'people', row: { id: 'p1', name: 'y', aliases: [], updatedAt: T0 } as any },
      { table: 'bogus' as any, row: { id: 'z', updatedAt: T0 } as any },
    ] });
    expect(tx).toBe(1);
    expect(r.created).toEqual(['a']);
    expect(r.rejected).toEqual([{ table: 'bogus', id: 'z', error: 'unknown table' }]);
    expect(r.changes.map((c) => c.table + ':' + c.row.id).sort()).toEqual(['items:a', 'people:p1', 'tags:t1']);
    expect(new Set(r.changes.map((c) => c.row.seq)).size).toBe(3);
  });
});
