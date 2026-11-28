import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { lock, visible } from '../lib/mode';
import { NO_SITE, personGroups, personPageOk, sitePageOk, personSummary, siteItems, sourceSummary, vaultItems, channelSummary, threadItems, archivedItems, nextStatus, rowMark } from '../lib/selectors';
import type { Item, Person, Site, Collection } from '../lib/types';

let n = 0;
const item = (p: Partial<Item> = {}): Item => {
  n++;
  return {
    id: 'i' + String(n).padStart(3, '0'), type: 'watch', kind: 'film', title: 'Phim ' + n, url: null, urlCanon: null, code: null,
    people: [], tags: [], siteId: null, collectionId: null, status: null, progress: null, note: null,
    nsfw: false, secret: false, inbox: '', archived: false, fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0,
    postToDiscord: false, sources: [], addedAt: new Date(1e12 + n * 1000).toISOString(), updatedAt: '', deletedAt: null, seq: 0, ...p,
  };
};
const site = (id: string, o: Partial<Site> = {}): Site => ({ id, name: id, domains: [id + '.test'], folder: false, nsfw: false, aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0, ...o });
const person = (id: string, name = id): Person => ({ id, name, aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0 });

describe('personGroups', () => {
  const sites = new Map([site('a'), site('b')].map((s) => [s.id, s]));
  it('groups by site, count desc, watch first, no-site goes to Khác', () => {
    const items = [
      item({ id: 'w1', people: ['p'], siteId: 'a' }),
      item({ id: 's1', type: 'source', kind: 'site', people: ['p'], siteId: 'a' }),
      item({ id: 'w2', people: ['p'], siteId: 'a' }),
      item({ id: 'b1', people: ['p'], siteId: 'b' }),
      item({ id: 'x1', people: ['p'] }),
      item({ id: 'x2', people: ['p'] }),
      item({ id: 'o', people: ['q'], siteId: 'a' }),
    ];
    const g = personGroups(items, 'p', sites);
    expect(g.map((x) => [x.site.id, x.items.length])).toEqual([['a', 3], ['', 2], ['b', 1]]);
    expect(g[0].items.map((i) => i.id)).toEqual(['w2', 'w1', 's1']); // watch first, newest first
    expect(g[1].site).toBe(NO_SITE);
  });
  it('leaves out secret, deleted and archived items', () => {
    const items = [item({ people: ['p'], secret: true }), item({ people: ['p'], deletedAt: 'x' }), item({ people: ['p'], archived: true })];
    expect(personGroups(items, 'p', sites)).toEqual([]);
  });
  it('puts items of a deleted site under Khác', () => {
    const m = new Map([site('a', { deletedAt: 'x' }), site('b')].map((s) => [s.id, s]));
    const g = personGroups([item({ id: 'd', people: ['p'], siteId: 'a' }), item({ id: 'k', people: ['p'], siteId: 'b' })], 'p', m);
    expect(g.map((x) => [x.site.id, x.items.map((i) => i.id)]).sort()).toEqual([['', ['d']], ['b', ['k']]]);
  });
  it('keeps inbox items', () => {
    expect(personGroups([item({ people: ['p'], siteId: 'a', inbox: 'Cần bạn quyết' })], 'p', sites)[0].items).toHaveLength(1);
  });
});

describe('sfw filtering (caller passes mode.visible items)', () => {
  it('drops people and sites that only have nsfw items', () => {
    lock();
    const items = [
      item({ people: ['p1'], siteId: 'a' }),
      item({ people: ['p2'], siteId: 'b', nsfw: true }),
      item({ people: ['p1', 'p2'], siteId: 'b', nsfw: true }),
    ];
    const vis = items.filter(visible);
    const people = new Map([person('p1'), person('p2')].map((p) => [p.id, p]));
    const ps = personSummary(vis, people);
    expect(ps.map((x) => [x.person.id, x.n])).toEqual([['p1', 1]]);
    expect(sourceSummary(vis, [site('a'), site('b')]).sites.map((r) => r.site.id)).toEqual(['a']);
  });
});

describe('personSummary', () => {
  it('counts and picks the top 2 tags by frequency', () => {
    const items = [
      item({ people: ['p'], tags: ['t1', 't2'] }), item({ people: ['p'], tags: ['t2', 't3'] }), item({ people: ['p'], tags: ['t2', 't1'] }),
      item({ people: ['q'] }),
    ];
    const r = personSummary(items, new Map([person('p'), person('q')].map((p) => [p.id, p])));
    expect(r[0]).toMatchObject({ n: 3, tags: ['t2', 't1'] });
    expect(r[1].n).toBe(1);
  });
});

describe('sourceSummary', () => {
  it('splits folders from sites, counts links and inbox, top 12 plus total, secret excluded', () => {
    const many = Array.from({ length: 14 }, (_, k) => site('s' + String(k).padStart(2, '0')));
    const items = [
      ...many.flatMap((s, k) => Array.from({ length: k + 1 }, () => item({ type: 'source', siteId: s.id }))),
      item({ type: 'source', siteId: 's00', inbox: 'Cần bạn quyết' }),
      item({ type: 'source', siteId: 's00', secret: true }),
      item({ type: 'source', siteId: 'f' }),
    ];
    const r = sourceSummary(items, [...many, site('f', { folder: true }), site('empty')]);
    expect(r.sites).toHaveLength(12);
    expect(r.total).toBe(14);
    expect(r.sites[0].site.id).toBe('s13');
    expect(r.folders.map((x) => [x.site.id, x.n])).toEqual([['f', 1]]);
    expect(sourceSummary(items, many, Infinity).sites.find((x) => x.site.id === 's00')).toMatchObject({ n: 2, inbox: 1 });
  });
});

describe('person/site pages close when no longer visible', () => {
  it('nsfw-only person and site pages are not ok in sfw, ok when items are visible', () => {
    const items = [item({ people: ['p'], siteId: 's', nsfw: true })];
    lock();
    const vis = items.filter(visible);
    const P = new Map([['p', person('p')]]);
    const S = new Map([['s', site('s')]]);
    expect(personPageOk(vis, 'p', P)).toBe(false);
    expect(sitePageOk(vis, 's', S)).toBe(false);
    expect(personPageOk(items, 'p', P)).toBe(true);
    expect(sitePageOk(items, 's', S)).toBe(true);
    expect(personPageOk(items, null, P)).toBe(false);
    expect(personPageOk([item({ people: ['p'], deletedAt: 'x' })], 'p', P)).toBe(false);
  });
  it('deleted or merged person and deleted site pages are not ok even with visible items', () => {
    const items = [item({ people: ['p'], siteId: 's' })];
    const P = (o: Partial<Person>) => new Map([['p', { ...person('p'), ...o }]]);
    expect(personPageOk(items, 'p', P({}))).toBe(true);
    expect(personPageOk(items, 'p', P({ deletedAt: 'x' }))).toBe(false);
    expect(personPageOk(items, 'p', P({ mergedInto: 'q' }))).toBe(false);
    expect(personPageOk(items, 'p', new Map())).toBe(false);
    expect(sitePageOk(items, 's', new Map([['s', site('s', { deletedAt: 'x' })]]))).toBe(false);
    expect(sitePageOk(items, 's', new Map())).toBe(false);
  });
});

describe('siteItems and vaultItems', () => {
  it('site list is live items of the site, newest first', () => {
    const items = [item({ id: 'a', siteId: 's' }), item({ id: 'b', siteId: 's' }), item({ siteId: 's', secret: true }), item({ siteId: 'z' })];
    expect(siteItems(items, 's').map((i) => i.id)).toEqual(['b', 'a']);
  });
  it('vault holds only secret, non-deleted items, newest first', () => {
    const items = [item({ id: 'a', secret: true }), item({ id: 'b' }), item({ id: 'c', secret: true }), item({ id: 'd', secret: true, deletedAt: 'x' })];
    expect(vaultItems(items).map((i) => i.id)).toEqual(['c', 'a']);
  });
});

describe('threadItems and archivedItems', () => {
  it('threadItems returns live items of one collection, newest first, dropping others', () => {
    const items = [
      item({ id: 'a', type: 'source', collectionId: 't1' }),
      item({ id: 'b', collectionId: 't1' }),
      item({ id: 'c', collectionId: 't2' }),
      item({ id: 'd', collectionId: 't1', archived: true }),
      item({ id: 'e', collectionId: 't1', secret: true }),
      item({ id: 'f', collectionId: 't1', deletedAt: 'x' }),
    ];
    expect(threadItems(items, 't1').map((i) => i.id)).toEqual(['b', 'a']);
  });

  it('archivedItems keeps archived, non-secret, non-deleted items, newest first', () => {
    const items = [item({ id: 'a', archived: true }), item({ id: 'b', archived: true, secret: true }), item({ id: 'c', archived: true, deletedAt: 'x' }), item({ id: 'd', archived: false })];
    expect(archivedItems(items).map((i) => i.id)).toEqual(['a']);
  });
});

describe('channelSummary', () => {
  const col = (id: string, name: string, channel: string) => ({ id, name, channel } as Collection);
  it('groups threads under discord channels, counts items, sorts by total desc', () => {
    const cols = new Map([
      col('t1', 'Thread A', 'gaming'), col('t2', 'Thread B', 'gaming'), col('t3', 'Solo', 'movies'),
    ].map((c) => [c.id, c]));
    const items = [
      item({ id: 'a', type: 'source', collectionId: 't1' }), item({ id: 'b', collectionId: 't1' }),
      item({ id: 'c', collectionId: 't2', nsfw: true }), item({ id: 'd', collectionId: 't3' }),
      item({ id: 'e', collectionId: 't1', secret: true }), item({ id: 'f', collectionId: null }),
    ];
    const r = channelSummary(items, cols);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ channel: 'gaming', total: 3 });
    expect(r[0].threads).toEqual([{ colId: 't1', name: 'Thread A', n: 2 }, { colId: 't2', name: 'Thread B', n: 1 }]);
    expect(r[1]).toMatchObject({ channel: 'movies', total: 1 });
  });
});

describe('nextStatus', () => {
  it('cycles — → Sẽ xem → Đang xem → Đã xem → —', () => {
    expect([null, 'Sẽ xem', 'Đang xem', 'Đã xem'].map((s) => nextStatus(s as never))).toEqual(['Sẽ xem', 'Đang xem', 'Đã xem', null]);
  });
});

describe('rowMark', () => {
  it('marks Đang xem as watching, Đã xem as done, others null', () => {
    expect([null, 'Sẽ xem', 'Đang xem', 'Đã xem'].map((s) => rowMark(item({ status: s as never })))).toEqual([null, null, 'watching', 'done']);
  });
});
