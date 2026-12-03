import { describe, expect, it } from 'vitest';
import type { Item, Person, Tag, WatchLog, SavedFilter } from '../lib/types';
import { related } from '../lib/related';

const base = { updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null, seq: 1 };
const makeItem = (id: string, o: Partial<Item> = {}): Item => ({
  ...base, id, kind: 'watch', title: 'Test Item', url: null, urlCanon: null,
  private: false, tags: [], people: [], note: '', archived: false, sources: [],
  addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null,
  linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, ...o,
});
const makePerson = (id: string, name: string): Person => ({
  ...base, id, name, aliases: [], mergedInto: null, note: '', links: [], private: false,
});
const makeTag = (id: string, name: string): Tag => ({
  ...base, id, name, aliases: [], mergedInto: null, grp: null,
});
const allVis = (it: Item) => !it.deletedAt;
const lockedVis = (it: Item) => !it.deletedAt && !it.private;

function makeStore(items: Item[], people?: Person[], tags?: Tag[]): { items: Item[]; logs: WatchLog[]; people: Map<string, Person>; tags: Map<string, Tag>; filters: SavedFilter[] } {
  const peopleMap = new Map<string, Person>();
  const tagsMap = new Map<string, Tag>();
  if (people) for (const p of people) peopleMap.set(p.id, p);
  if (tags) for (const t of tags) tagsMap.set(t.id, t);
  return { items, logs: [] as WatchLog[], people: peopleMap, tags: tagsMap, filters: [] as SavedFilter[] };
}

describe('lib/related', () => {
  describe('score calculation', () => {
    it('2 shared people outrank 2 shared tags (6 vs 2)', () => {
      const p1 = makePerson('p1', 'Ngô Thanh Vân');
      const p2 = makePerson('p2', 'Huy Khánh');
      const t1 = makeTag('t1', 'hành động');
      const t2 = makeTag('t2', 'giật gân');
      const store = makeStore([
        makeItem('a', { kind: 'watch', title: 'Item A', people: ['p1', 'p2'], tags: ['t1', 't2'] }),
        makeItem('b', { kind: 'watch', title: 'Item B', people: ['p1', 'p2'], tags: [] }), // 2 shared people = 6
        makeItem('c', { kind: 'watch', title: 'Item C', people: [], tags: ['t1', 't2'] }), // 2 shared tags = 2
      ], [p1, p2], [t1, t2]);
      const item = store.items[0];
      const rel = related(store, item, allVis);
      expect(rel.length).toBe(2);
      expect(rel[0].item.id).toBe('b');
      expect(rel[0].score).toBe(6);
      expect(rel[1].item.id).toBe('c');
      expect(rel[1].score).toBe(2);
    });

    it('same host via www and non-www scores 1; invalid url gives no host and no crash', () => {
      const store = makeStore([
        makeItem('a', { kind: 'watch', title: 'Item A', url: 'https://www.example.com/path1' }),
        makeItem('b', { kind: 'watch', title: 'Item B', url: 'https://example.com/path2' }), // host match = 1
        makeItem('c', { kind: 'watch', title: 'Item C', url: 'https://other.com/path' }), // no host match = 0
        makeItem('d', { kind: 'watch', title: 'Item D', url: 'not-a-url' }), // invalid url = 0
        makeItem('e', { kind: 'watch', title: 'Item E', url: null }), // no url = 0
      ]);
      const item = store.items[0];
      const rel = related(store, item, allVis);
      expect(rel.length).toBe(1);
      expect(rel[0].item.id).toBe('b');
      expect(rel[0].score).toBe(1);
      expect(rel[0].why).toBe('example.com');
    });
  });

  describe('candidate filtering', () => {
    it('excludes self, other kinds, deleted, and items vis() rejects; archived included', () => {
      const p1 = makePerson('p1', 'Ngô Thanh Vân');
      const store = makeStore([
        makeItem('self', { kind: 'watch', title: 'Self', people: ['p1'] }),
        makeItem('other', { kind: 'site', title: 'Other Kind', people: ['p1'] }), // different kind
        makeItem('deleted', { kind: 'watch', title: 'Deleted', people: ['p1'], deletedAt: '2026-01-02T00:00:00.000Z' }),
        makeItem('private', { kind: 'watch', title: 'Private', people: ['p1'], private: true }), // hidden by locked vis
        makeItem('archived', { kind: 'watch', title: 'Archived', people: ['p1'], archived: true }), // allowed
      ], [p1]);
      const item = store.items[0];
      const rel = related(store, item, lockedVis);
      expect(rel.length).toBe(1);
      expect(rel[0].item.id).toBe('archived');
    });

    it('score 0 items excluded', () => {
      const store = makeStore([
        makeItem('a', { kind: 'watch', title: 'Item A' }),
        makeItem('b', { kind: 'watch', title: 'Item B' }), // no shared people, tags, host
      ]);
      const item = store.items[0];
      const rel = related(store, item, allVis);
      expect(rel.length).toBe(0);
    });

    it('limit respected (default 8)', () => {
      const p1 = makePerson('p1', 'Person');
      const items = [makeItem('a', { kind: 'watch', title: 'Item A', people: ['p1'] })];
      for (let i = 0; i < 10; i++) {
        items.push(makeItem(`b${i}`, { kind: 'watch', title: `Item B${i}`, people: ['p1'] }));
      }
      const store = makeStore(items, [p1]);
      const item = store.items[0];
      const rel = related(store, item, allVis);
      expect(rel.length).toBe(8);
    });

    it('custom limit parameter', () => {
      const p1 = makePerson('p1', 'Person');
      const items = [makeItem('a', { kind: 'watch', title: 'Item A', people: ['p1'] })];
      for (let i = 0; i < 5; i++) {
        items.push(makeItem(`b${i}`, { kind: 'watch', title: `Item B${i}`, people: ['p1'] }));
      }
      const store = makeStore(items, [p1]);
      const item = store.items[0];
      const rel = related(store, item, allVis, 3);
      expect(rel.length).toBe(3);
    });
  });

  describe('sorting', () => {
    it('score desc, then fold(title) asc, then id asc', () => {
      const p1 = makePerson('p1', 'Person');
      const p2 = makePerson('p2', 'Another');
      const store = makeStore([
        makeItem('a', { kind: 'watch', title: 'Item A', people: ['p1', 'p2'] }), // the item (self excluded)
        makeItem('b', { kind: 'watch', title: 'Item B', people: ['p1', 'p2'] }), // shares p1,p2 = 6
        makeItem('c', { kind: 'watch', title: 'Item C', people: ['p1'] }),      // shares p1 = 3
        makeItem('d', { kind: 'watch', title: 'Item D', people: ['p2'] }),      // shares p2 = 3
      ], [p1, p2]);
      const item = store.items[0];
      const rel = related(store, item, allVis);
      // b: score 6, first; c and d: score 3, sorted by fold(title) asc: 'Item C' < 'Item D'
      expect(rel[0].item.id).toBe('b');
      expect(rel[1].item.id).toBe('c');
      expect(rel[2].item.id).toBe('d');
    });
  });

  describe('why string', () => {
    it('person first, then tag, max 2 parts', () => {
      const p1 = makePerson('p1', 'Ngô Thanh Vân');
      const t1 = makeTag('t1', 'hành động');
      const t2 = makeTag('t2', 'giật gân');
      const store = makeStore([
        makeItem('a', { kind: 'watch', title: 'Item A', people: ['p1'], tags: ['t1', 't2'] }),
        makeItem('b', { kind: 'watch', title: 'Item B', people: ['p1'], tags: ['t1'] }), // shared: p1, t1
      ], [p1], [t1, t2]);
      const item = store.items[0];
      const rel = related(store, item, allVis);
      expect(rel.length).toBe(1);
      // shared person + tag, person first, max 2 parts
      expect(rel[0].why).toBe('Ngô Thanh Vân · hành động');
    });

    it('host when only host matched', () => {
      const store = makeStore([
        makeItem('a', { kind: 'watch', title: 'Item A', url: 'https://www.example.com/path1' }),
        makeItem('b', { kind: 'watch', title: 'Item B', url: 'https://example.com/path2' }), // only host match
      ]);
      const item = store.items[0];
      const rel = related(store, item, allVis);
      expect(rel.length).toBe(1);
      expect(rel[0].why).toBe('example.com');
    });

    it('skips missing person/tag names', () => {
      const p1 = makePerson('p1', 'Known Person');
      const store = makeStore([
        makeItem('a', { kind: 'watch', title: 'Item A', people: ['p1', 'p-missing'], tags: ['t-missing'] }),
        makeItem('b', { kind: 'watch', title: 'Item B', people: ['p1', 'p-missing'], tags: ['t-missing'] }),
      ], [p1]); // p-missing and t-missing not in store
      const item = store.items[0];
      const rel = related(store, item, allVis);
      expect(rel.length).toBe(1);
      // only 'Known Person' shows in why
      expect(rel[0].why).toBe('Known Person');
    });

    it('truncates to 2 parts when more reasons exist', () => {
      const p1 = makePerson('p1', 'Person One');
      const p2 = makePerson('p2', 'Person Two');
      const p3 = makePerson('p3', 'Person Three');
      const t1 = makeTag('t1', 'Tag One');
      const store = makeStore([
        makeItem('a', { kind: 'watch', title: 'Item A', people: ['p1', 'p2', 'p3'], tags: ['t1'] }),
        makeItem('b', { kind: 'watch', title: 'Item B', people: ['p1', 'p2', 'p3'], tags: ['t1'] }),
      ], [p1, p2, p3], [t1]);
      const item = store.items[0];
      const rel = related(store, item, allVis);
      expect(rel.length).toBe(1);
      // should be 'Person One · Person Two' (first 2 shared people)
      expect(rel[0].why).toBe('Person One · Person Two');
    });
  });
});