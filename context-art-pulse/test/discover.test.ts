import { describe, it, expect } from 'vitest';
import { localDay, weightedPick, onThisDay, staleLater } from '@/lib/discover';
import type { Item, WatchLog, Tag, Person, SavedFilter } from '@/lib/types';
import type { Store } from '@/lib/views';

// --- helpers to build test data ---

function makeItem(overrides: Partial<Item> = {}): Item {
  const now = new Date('2026-12-03T12:00:00Z').toISOString();
  return {
    id: 'i1',
    kind: 'watch',
    title: 'Test Movie',
    url: null,
    urlCanon: null,
    private: false,
    tags: [],
    people: [],
    note: '',
    archived: false,
    sources: [],
    addedAt: now,
    format: 'film',
    code: null,
    status: 'later',
    rating: null,
    keyword: null,
    linkState: 'unknown',
    linkCheckedAt: null,
    linkFailCount: 0,
    fetchedTitle: null,
    review: false,
    updatedAt: now,
    deletedAt: null,
    seq: 1,
    ...overrides,
  };
}

function makeLog(overrides: Partial<WatchLog> = {}): WatchLog {
  const now = '2026-12-03T12:00:00Z';
  return {
    id: 'l1',
    itemId: 'i1',
    watchedOn: '2024-12-03',
    rating: null,
    rewatch: false,
    note: '',
    updatedAt: now,
    deletedAt: null,
    seq: 1,
    ...overrides,
  };
}

function makeStore(items: Item[], logs: WatchLog[] = []): Store {
  return {
    items,
    logs,
    people: new Map<string, Person>(),
    tags: new Map<string, Tag>(),
    filters: [] as SavedFilter[],
  };
}

const visAll = () => true;

// --- tests ---

describe('localDay', () => {
  it('returns YYYY-MM-DD in local time', () => {
    const d = '2026-12-03T12:00:00Z';
    const out = localDay(d);
    expect(out).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('handles different times of day', () => {
    expect(localDay('2026-12-02T23:00:00Z')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('weightedPick', () => {
  const baseTime = Date.parse('2026-12-03T12:00:00Z');

  it('returns undefined for empty array', () => {
    const r = weightedPick<Item>([], undefined, baseTime, () => 0.5);
    expect(r).toBeUndefined();
  });

  it('returns the only item when array has one element', () => {
    const item = makeItem({ id: 'only', addedAt: '2023-12-03T12:00:00Z' });
    const r = weightedPick([item], undefined, baseTime, () => 0.5);
    expect(r).toBe(item);
  });

  it('weights older items higher (3 years -> weight 3, new -> weight 1)', () => {
    const oldItem = makeItem({ id: 'old', addedAt: '2023-12-03T12:00:00Z' });
    const newItem = makeItem({ id: 'new', addedAt: '2026-06-03T12:00:00Z' });
    // old is listed second; with rnd=0.5 it should win
    const r = weightedPick([newItem, oldItem], undefined, baseTime, () => 0.5);
    expect(r?.id).toBe('old');
  });

  it('item added 10 years ago has weight capped at 3 (same as 3 years)', () => {
    const veryOld = makeItem({ id: 'veryold', addedAt: '2016-12-03T12:00:00Z' });
    const twoYears = makeItem({ id: 'two', addedAt: '2023-12-03T12:00:00Z' }); // 3 years: already at the cap
    // Both have weight 3. With [twoYears, veryOld], rnd=0.4 → first wins, rnd=0.6 → second
    const r1 = weightedPick([twoYears, veryOld], undefined, baseTime, () => 0.4);
    expect(r1?.id).toBe('two');
    // With rnd=0.6 → r=3.6 > 3 → second item wins
    const r2 = weightedPick([twoYears, veryOld], undefined, baseTime, () => 0.6);
    expect(r2?.id).toBe('veryold');
    // Swap order: with rnd=0.4 → veryOld wins; rnd=0.6 → twoYears wins
    const r3 = weightedPick([veryOld, twoYears], undefined, baseTime, () => 0.4);
    expect(r3?.id).toBe('veryold');
    const r4 = weightedPick([veryOld, twoYears], undefined, baseTime, () => 0.6);
    expect(r4?.id).toBe('two');
  });

  it('never returns avoid when another item exists', () => {
    const a = makeItem({ id: 'a', addedAt: '2023-12-03T12:00:00Z' });
    const b = makeItem({ id: 'b', addedAt: '2023-12-03T12:00:00Z' });
    const r = weightedPick([a, b], a, baseTime, () => 0.5);
    expect(r?.id).toBe('b');
  });

  it('returns avoid if it is the only item', () => {
    const a = makeItem({ id: 'a', addedAt: '2023-12-03T12:00:00Z' });
    const r = weightedPick([a], a, baseTime, () => 0.5);
    expect(r?.id).toBe('a');
  });

  it('respects custom rnd function', () => {
    const a = makeItem({ id: 'a', addedAt: '2023-12-03T12:00:00Z' });
    const b = makeItem({ id: 'b', addedAt: '2026-06-03T12:00:00Z' });
    const r = weightedPick([a, b], undefined, baseTime, () => 0.9);
    expect(r?.id).toBe('b');
  });
});

describe('onThisDay', () => {
  const today = '2026-12-03';

  it('matches watch log on same MM-DD earlier year', () => {
    const item = makeItem({ id: 'w1', title: 'Watched Movie' });
    const log = makeLog({ id: 'l1', itemId: 'w1', watchedOn: '2024-12-03' });
    const store = makeStore([item], [log]);
    const mem = onThisDay(store, visAll, today);
    expect(mem).toHaveLength(1);
    expect(mem[0].item.id).toBe('w1');
    expect(mem[0].year).toBe(2024);
    expect(mem[0].what).toBe('watch');
  });

  it('matches item added on same MM-DD earlier year', () => {
    const item = makeItem({ id: 'a1', title: 'Added Movie', addedAt: '2025-12-03T12:00:00Z' });
    const store = makeStore([item], []);
    const mem = onThisDay(store, visAll, today);
    expect(mem).toHaveLength(1);
    expect(mem[0].item.id).toBe('a1');
    expect(mem[0].year).toBe(2025);
    expect(mem[0].what).toBe('add');
  });

  it('ignores same year logs', () => {
    const item = makeItem({ id: 'w1' });
    const log = makeLog({ id: 'l1', itemId: 'w1', watchedOn: '2026-12-03' });
    const store = makeStore([item], [log]);
    const mem = onThisDay(store, visAll, today);
    expect(mem).toHaveLength(0);
  });

  it('ignores other days', () => {
    const item = makeItem({ id: 'w1' });
    const log = makeLog({ id: 'l1', itemId: 'w1', watchedOn: '2024-12-04' });
    const store = makeStore([item], [log]);
    const mem = onThisDay(store, visAll, today);
    expect(mem).toHaveLength(0);
  });

  it('ignores deleted logs', () => {
    const item = makeItem({ id: 'w1' });
    const log = makeLog({ id: 'l1', itemId: 'w1', watchedOn: '2024-12-03', deletedAt: '2025-01-01T00:00:00Z' });
    const store = makeStore([item], [log]);
    const mem = onThisDay(store, visAll, today);
    expect(mem).toHaveLength(0);
  });

  it('ignores deleted items', () => {
    const item = makeItem({ id: 'w1', deletedAt: '2025-01-01T00:00:00Z' });
    const log = makeLog({ id: 'l1', itemId: 'w1', watchedOn: '2024-12-03' });
    const store = makeStore([item], [log]);
    const mem = onThisDay(store, visAll, today);
    expect(mem).toHaveLength(0);
  });

  it('respects vis filter', () => {
    const item = makeItem({ id: 'w1' });
    const log = makeLog({ id: 'l1', itemId: 'w1', watchedOn: '2024-12-03' });
    const store = makeStore([item], [log]);
    const mem = onThisDay(store, () => false, today);
    expect(mem).toHaveLength(0);
  });

  it('dedupes same (item, year, what)', () => {
    const item = makeItem({ id: 'w1' });
    const log1 = makeLog({ id: 'l1', itemId: 'w1', watchedOn: '2024-12-03' });
    const log2 = makeLog({ id: 'l2', itemId: 'w1', watchedOn: '2024-12-03' });
    const store = makeStore([item], [log1, log2]);
    const mem = onThisDay(store, visAll, today);
    expect(mem).toHaveLength(1);
  });

  it('sorts year desc, then watch before add, then title', () => {
    const item1 = makeItem({ id: 'i1', title: 'A Movie', addedAt: '2024-12-03T12:00:00Z' });
    const item2 = makeItem({ id: 'i2', title: 'B Movie', addedAt: '2025-12-03T12:00:00Z' });
    const item3 = makeItem({ id: 'i3', title: 'C Movie' });
    const log1 = makeLog({ id: 'l1', itemId: 'i3', watchedOn: '2024-12-03' });
    const log2 = makeLog({ id: 'l2', itemId: 'i3', watchedOn: '2025-12-03' });
    const store = makeStore([item1, item2, item3], [log1, log2]);
    const mem = onThisDay(store, visAll, today);
    expect(mem[0].year).toBe(2025);
    expect(mem[0].what).toBe('watch');
    expect(mem[1].year).toBe(2025);
    expect(mem[1].what).toBe('add');
    expect(mem[2].year).toBe(2024);
    expect(mem[2].what).toBe('watch');
    expect(mem[3].year).toBe(2024);
    expect(mem[3].what).toBe('add');
  });

  it('limits to 10 results', () => {
    const items: Item[] = [];
    const logs: WatchLog[] = [];
    for (let y = 2015; y < 2026; y++) {
      const item = makeItem({ id: `i${y}`, title: `Movie ${y}`, addedAt: `${y}-12-03T12:00:00Z` });
      items.push(item);
      logs.push(makeLog({ id: `l${y}`, itemId: `i${y}`, watchedOn: `${y}-12-03` }));
    }
    const store = makeStore(items, logs);
    const mem = onThisDay(store, visAll, today);
    expect(mem.length).toBe(10);
  });
});

describe('staleLater', () => {
  const today = '2026-12-03';

  it('returns only later status watch items added >365 days ago', () => {
    const oldLater = makeItem({ id: 'old', status: 'later', addedAt: '2024-12-02T12:00:00Z' });
    const recentLater = makeItem({ id: 'recent', status: 'later', addedAt: '2026-06-01T12:00:00Z' });
    const done = makeItem({ id: 'done', status: 'done', addedAt: '2024-12-02T12:00:00Z' });
    const watching = makeItem({ id: 'watching', status: 'watching', addedAt: '2024-12-02T12:00:00Z' });
    const site = makeItem({ id: 'site', kind: 'site', status: null, addedAt: '2024-12-02T12:00:00Z' });
    const store = makeStore([oldLater, recentLater, done, watching, site]);
    const res = staleLater(store, visAll, today, 10);
    expect(res.map(r => r.id)).toEqual(['old']);
  });

  it('excludes archived items', () => {
    const archived = makeItem({ id: 'arch', status: 'later', addedAt: '2024-12-02T12:00:00Z', archived: true });
    const active = makeItem({ id: 'act', status: 'later', addedAt: '2024-12-02T12:00:00Z' });
    const store = makeStore([archived, active]);
    const res = staleLater(store, visAll, today, 10);
    expect(res.map(r => r.id)).toEqual(['act']);
  });

  it('excludes deleted items', () => {
    const deleted = makeItem({ id: 'del', status: 'later', addedAt: '2024-12-02T12:00:00Z', deletedAt: '2025-01-01T00:00:00Z' });
    const active = makeItem({ id: 'act', status: 'later', addedAt: '2024-12-02T12:00:00Z' });
    const store = makeStore([deleted, active]);
    const res = staleLater(store, visAll, today, 10);
    expect(res.map(r => r.id)).toEqual(['act']);
  });

  it('respects vis filter', () => {
    const item = makeItem({ id: 'vis', status: 'later', addedAt: '2024-12-02T12:00:00Z' });
    const store = makeStore([item]);
    const res = staleLater(store, () => false, today, 10);
    expect(res).toHaveLength(0);
  });

  it('is deterministic for the same day', () => {
    const items = Array.from({ length: 10 }, (_, i) =>
      makeItem({ id: `item${i}`, status: 'later', addedAt: '2024-12-02T12:00:00Z' })
    );
    const store = makeStore(items);
    const r1 = staleLater(store, visAll, today, 3);
    const r2 = staleLater(store, visAll, today, 3);
    expect(r1.map(x => x.id)).toEqual(r2.map(x => x.id));
  });

  it('different day usually gives different picks', () => {
    const items = Array.from({ length: 10 }, (_, i) =>
      makeItem({ id: `item${i}`, status: 'later', addedAt: '2024-12-02T12:00:00Z' })
    );
    const store = makeStore(items);
    const r1 = staleLater(store, visAll, '2026-12-03', 3);
    const r2 = staleLater(store, visAll, '2026-12-04', 3);
    expect(r1.map(x => x.id)).not.toEqual(r2.map(x => x.id));
  });

  it('respects n parameter', () => {
    const items = Array.from({ length: 10 }, (_, i) =>
      makeItem({ id: `item${i}`, status: 'later', addedAt: '2024-12-02T12:00:00Z' })
    );
    const store = makeStore(items);
    const res = staleLater(store, visAll, today, 2);
    expect(res).toHaveLength(2);
  });

  it('returns empty when no candidates', () => {
    const store = makeStore([]);
    const res = staleLater(store, visAll, today, 3);
    expect(res).toHaveLength(0);
  });
});
