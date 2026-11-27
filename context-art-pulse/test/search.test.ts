import { describe, it, expect } from 'vitest';
import { buildIndex, search, lazySearch } from '../lib/search';
import type { Item, Person, Tag, Collection } from '../lib/types';

const base = { updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null, seq: 1 };
const item = (id: string, o: Partial<Item> = {}): Item => ({
  ...base, id, type: 'watch', kind: 'film', title: id, url: null, urlCanon: null, code: null, people: [], tags: [],
  siteId: null, collectionId: null, status: null, progress: null, note: null, nsfw: false, secret: false, inbox: '',
  archived: false, fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0, postToDiscord: false, sources: [],
  addedAt: '2026-01-01T00:00:00.000Z', ...o,
});
const person = (id: string, name: string, aliases: string[] = []): Person => ({ ...base, id, name, aliases, mergedInto: null });
const tag = (id: string, name: string): Tag => ({ ...base, id, name, grp: 'g', aliases: [], mergedInto: null });
const ctx = (people: Person[] = [], tags: Tag[] = [], cols: Collection[] = []) => ({
  people: new Map(people.map((p) => [p.id, p])), tags: new Map(tags.map((t) => [t.id, t])),
  collections: new Map(cols.map((c) => [c.id, c])),
});
const all = () => true;

describe('search', () => {
  it('malcova finds Mia Malkova (fuzzy) as person and via item', () => {
    const p = person('p1', 'Mia Malkova');
    const ix = buildIndex([item('a', { people: ['p1'] })], ctx([p]));
    const r = search(ix, 'malcova', all);
    expect(r.people.map((x) => x.id)).toEqual(['p1']);
    expect(r.watch.map((x) => x.id)).toEqual(['a']);
  });
  it('vu to finds tag vú to', () => {
    const ix = buildIndex([item('a', { tags: ['t1'] }), item('b')], ctx([], [tag('t1', 'vú to')]));
    expect(search(ix, 'vu to', all).watch.map((x) => x.id)).toEqual(['a']);
  });
  it('fc2 3692007 and 3692007 find FC2-PPV-3692007', () => {
    const ix = buildIndex([item('a', { code: 'FC2-PPV-3692007' })], ctx());
    expect(search(ix, 'fc2 3692007', all).watch).toHaveLength(1);
    expect(search(ix, '3692007', all).watch).toHaveLength(1);
  });
  it('splits watch and source', () => {
    const ix = buildIndex([item('a', { title: 'foo' }), item('b', { title: 'foo', type: 'source' })], ctx());
    const r = search(ix, 'foo', all);
    expect([r.watch[0].id, r.source[0].id]).toEqual(['a', 'b']);
  });
  it('Sẽ xem ranks above equal item; inbox ranks below', () => {
    const ix = buildIndex([
      item('plain', { title: 'zebra' }), item('inb', { title: 'zebra', inbox: 'x' }), item('want', { title: 'zebra', status: 'Sẽ xem' }),
    ], ctx());
    expect(search(ix, 'zebra', all).watch.map((x) => x.id)).toEqual(['want', 'plain', 'inb']);
  });
  it('visible hides nsfw item and a person with only nsfw items', () => {
    const p = person('p1', 'Mia Malkova');
    const ix = buildIndex([item('a', { people: ['p1'], nsfw: true })], ctx([p]));
    const r = search(ix, 'malkova', (it) => !it.nsfw);
    expect(r).toEqual({ people: [], watch: [], source: [] });
  });
  it('skips merged/deleted people', () => {
    const p = { ...person('p1', 'Mia Malkova'), mergedInto: 'p2' };
    const ix = buildIndex([item('a', { people: ['p1'] })], ctx([p]));
    expect(search(ix, 'malkova', all).people).toEqual([]);
  });
  it('abc925, abc 925 and ABC-925 all hit ABC-925', () => {
    const ix = buildIndex([item('a', { code: 'ABC-925' }), item('b')], ctx());
    for (const q of ['abc925', 'abc 925', 'ABC-925']) expect(search(ix, q, all).watch.map((x) => x.id)).toEqual(['a']);
  });
  it('index side splits too: code stored as abc925 is found by abc 925', () => {
    const ix = buildIndex([item('a', { title: 'abc925 clip' })], ctx());
    expect(search(ix, 'abc 925', all).watch).toHaveLength(1);
  });
  it('lazySearch builds nothing for an empty query, and reuses the index while inputs are unchanged', () => {
    let builds = 0;
    const run = lazySearch((i, c) => { builds++; return buildIndex(i, c); });
    const items = [item('a', { title: 'hello' })], c = ctx();
    expect(run(items, c, '', all)).toBeNull();
    expect(run(items, c, '   ', all)).toBeNull();
    expect(builds).toBe(0);
    expect(run(items, c, 'hel', all)?.watch).toHaveLength(1);
    expect(run(items, c, 'hell', all)?.watch).toHaveLength(1);
    expect(builds).toBe(1);
    run([item('a', { title: 'hello' })], c, 'hel', all);
    expect(builds).toBe(2);
  });
  it('5,000 items: median of 20 queries < 50 ms (spec AC7), each with hits', () => {
    const words = ['alpha', 'bravo', 'cinder', 'dorsal', 'ember', 'fathom', 'gantry', 'harbor', 'ivory', 'jostle'];
    const items = Array.from({ length: 5000 }, (_, i) => item('i' + i, {
      title: `${words[i % 10]} ${words[(i * 7) % 10]} ${i}`, code: `ZZ-${1000 + i}`, note: words[(i * 3) % 10],
    }));
    const ix = buildIndex(items, ctx());
    const qs = ['alpha', 'brav jos', 'ember 12', 'harbour', 'zz 1234', 'ivory gantry', 'gantry', 'fathom 5', 'dorsal harb', 'cinder']; // every query matches some item
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = performance.now();
      const r = search(ix, qs[i % 10], all);
      times.push(performance.now() - t);
      expect(r.watch.length, qs[i % 10]).toBeGreaterThan(0);
    }
    times.sort((a, b) => a - b);
    expect(times[10]).toBeLessThan(50);
  });
});
