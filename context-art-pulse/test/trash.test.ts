import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/local';
import { purge, trashList, undelete } from '../lib/trash';
import type { Item } from '../lib/types';
import type { Store } from '../lib/views';

vi.mock('../lib/sync-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/sync-client')>();
  return { ...actual, scheduleSync: vi.fn() };
});

const baseItem: Item = {
  id: 'x', kind: 'watch', title: 'T', url: null, urlCanon: null, private: false,
  tags: [], people: [], note: '', archived: false, sources: [],
  addedAt: '2026-01-01T00:00:00.000Z', format: null, code: null, status: null,
  rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0,
  fetchedTitle: null, review: false, updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null, seq: 1,
};

const item = (id: string, o: Partial<Item> = {}): Item => ({ ...baseItem, id, ...o });
const makeStore = (items: Item[]): Store => ({ items, logs: [], people: new Map(), tags: new Map(), filters: [] });

beforeEach(async () => {
  await Promise.all([
    db.items, db.watch_logs, db.people, db.tags, db.saved_filters,
    db.outbox, db.meta,
  ].map((t) => t.clear()));
});

const NOW = new Date('2026-06-15T12:00:00.000Z').getTime();
const DAY = 24 * 60 * 60 * 1000;

describe('trashList', () => {
  it('includes items deleted within 30 days', () => {
    const s = makeStore([item('d1', { deletedAt: new Date(NOW - 10 * DAY).toISOString() })]);
    expect(trashList(s, true, NOW).deleted.map((i) => i.id)).toEqual(['d1']);
  });

  it('excludes items deleted more than 30 days ago', () => {
    const s = makeStore([item('old', { deletedAt: new Date(NOW - 31 * DAY).toISOString() })]);
    expect(trashList(s, true, NOW).deleted).toEqual([]);
  });

  it('boundary: exactly 30 days ago is included', () => {
    const s = makeStore([item('edge', { deletedAt: new Date(NOW - 30 * DAY).toISOString() })]);
    expect(trashList(s, true, NOW).deleted.map((i) => i.id)).toEqual(['edge']);
  });

  it('sorts deleted newest deletedAt first', () => {
    const s = makeStore([
      item('a', { deletedAt: new Date(NOW - 20 * DAY).toISOString() }),
      item('b', { deletedAt: new Date(NOW - 5 * DAY).toISOString() }),
      item('c', { deletedAt: new Date(NOW - 15 * DAY).toISOString() }),
    ]);
    expect(trashList(s, true, NOW).deleted.map((i) => i.id)).toEqual(['b', 'c', 'a']);
  });

  it('archived lists archived non-deleted newest updatedAt first', () => {
    const s = makeStore([
      item('x1', { archived: true, updatedAt: '2026-01-01T00:00:00.000Z' }),
      item('x2', { archived: true, updatedAt: '2026-06-01T00:00:00.000Z' }),
      item('x3', { archived: true, deletedAt: '2026-06-10T00:00:00.000Z' }),
    ]);
    expect(trashList(s, true, NOW).archived.map((i) => i.id)).toEqual(['x2', 'x1']);
  });

  it('excludes 🔒 items while locked (deleted)', () => {
    const s = makeStore([
      item('pub', { deletedAt: '2026-06-10T00:00:00.000Z', private: false }),
      item('priv', { deletedAt: '2026-06-10T00:00:00.000Z', private: true }),
    ]);
    const locked = trashList(s, false, NOW);
    expect(locked.deleted.map((i) => i.id)).toEqual(['pub']);
    const unlocked = trashList(s, true, NOW);
    expect(unlocked.deleted.map((i) => i.id)).toEqual(['pub', 'priv']);
  });

  it('excludes 🔒 archived items while locked', () => {
    const s = makeStore([
      item('a1', { archived: true, private: false }),
      item('a2', { archived: true, private: true }),
    ]);
    expect(trashList(s, false, NOW).archived.map((i) => i.id)).toEqual(['a1']);
  });

  it('deleted+archived item appears only in deleted if within 30 days', () => {
    const s = makeStore([
      item('da', { deletedAt: new Date(NOW - 5 * DAY).toISOString(), archived: true }),
    ]);
    const r = trashList(s, true, NOW);
    expect(r.deleted.map((i) => i.id)).toEqual(['da']);
    expect(r.archived.map((i) => i.id)).toEqual([]);
  });
});

describe('undelete', () => {
  it('clears deletedAt', async () => {
    await db.items.put(item('u1', { deletedAt: '2026-06-10T00:00:00.000Z' }));
    await undelete(['u1']);
    const row = await db.items.get('u1');
    expect(row).toBeDefined();
    expect(row!.deletedAt).toBeNull();
  });

  it('ignores missing ids', async () => {
    await undelete(['missing']);
    // no error, no rows affected
  });
});

describe('purge', () => {
  it('blanks the item and hides it from trashList', async () => {
    await db.items.put(item('p1', { title: 'Secret', url: 'http://x', note: 'n', deletedAt: '2026-06-10T00:00:00.000Z', tags: ['a'], people: ['b'], keyword: 'kw', sources: [{ origin: 'o', group: 'g', raw: 'r' }], fetchedTitle: 'ft', linkState: 'alive', review: true }));
    await purge(['p1']);
    const row = await db.items.get('p1');
    expect(row).toBeDefined();
    expect(row!.deletedAt).toBe('1970-01-01T00:00:00.000Z');
    expect(row!.title).toBe('');
    expect(row!.url).toBeNull();
    expect(row!.urlCanon).toBeNull();
    expect(row!.keyword).toBeNull();
    expect(row!.note).toBe('');
    expect(row!.tags).toEqual([]);
    expect(row!.people).toEqual([]);
    expect(row!.sources).toEqual([]);
    expect(row!.fetchedTitle).toBeNull();
    expect(row!.linkState).toBeNull();
    expect(row!.review).toBe(false);
    expect(trashList(makeStore([row!]), true, NOW).deleted).toEqual([]);
  });

  it('purges a live item straight from a list (Xoá vĩnh viễn, no trash step)', async () => {
    await db.items.put(item('p3', { status: 'done', title: 'Seen' }));
    await purge(['p3']);
    const row = await db.items.get('p3');
    expect([row!.title, row!.deletedAt]).toEqual(['', '1970-01-01T00:00:00.000Z']);
    expect(trashList(makeStore([row!]), true, NOW).deleted).toEqual([]);
  });

  it('soft-deletes the item logs with current timestamp', async () => {
    await db.items.put(item('p2', { deletedAt: '2026-06-10T00:00:00.000Z' }));
    await db.watch_logs.put({ id: 'l1', itemId: 'p2', watchedOn: '2026-01-01', rating: 8, rewatch: false, note: 'hay', updatedAt: '', deletedAt: null, seq: 1 } as any);
    await purge(['p2']);
    const log = await db.watch_logs.get('l1');
    expect(log).toBeDefined();
    expect([log!.rating, log!.note]).toEqual([null, '']);
    expect(log!.deletedAt).toBeTruthy();
    expect(new Date(log!.deletedAt!).getTime()).toBeGreaterThan(0);
  });

  it('ignores missing ids', async () => {
    await purge(['missing']);
    // no error
  });
});
