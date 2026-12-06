import { describe, it, expect } from 'vitest';
import { counts, titleOf, shownRating, listOf, diary, sitesByTag, peopleList, personItems, siteItems, missingSite, folderGroups, recent, siteAction, matchesFilter, filmHosts, reviewQueue, suggestPeople, matchesText, type Store } from '../lib/views';
import type { Item, WatchLog, Person, Tag, SavedFilter } from '../lib/types';

const base = { updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null, seq: 1 };
const makeItem = (id: string, o: Partial<Item> = {}): Item => ({
  ...base, id, kind: 'watch', title: 'Test Item', url: null, urlCanon: null,
  private: false, tags: [], people: [], note: '', archived: false, sources: [],
  addedAt: '2026-01-01T00:00:00.000Z', format: null, code: null, status: null, rating: null, keyword: null,
  linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, ...o,
});
const makeLog = (id: string, o: Partial<WatchLog> = {}): WatchLog => ({
  ...base, id, itemId: 'i1', watchedOn: '2026-01-15', rating: null, rewatch: false, note: '', ...o,
});
const makeStore = (items?: Item[]): Store => ({
  items: items || [],
  logs: [],
  people: new Map<string, Person>(),
  tags: new Map<string, Tag>(),
  filters: [] as SavedFilter[],
});
const allVis = (it: Item) => !it.deletedAt;

describe('views.counts', () => {
  it('counts statuses correctly', () => {
    const s = makeStore([
      makeItem('i1', { status: 'later' }),
      makeItem('i2', { status: 'watching' }),
      makeItem('i3', { status: 'done' }),
    ]);
    const c = counts(s, allVis);
    expect(c.later).toBe(1);
    expect(c.watching).toBe(1);
    expect(c.done).toBe(1);
  });
  it('counts statuses only for watch items', () => {
    const s = makeStore([
      makeItem('i1', { kind: 'watch', status: 'later' }),
      makeItem('i2', { kind: 'site', status: 'done' }),
      makeItem('i3', { kind: 'note', status: 'watching' }),
      makeItem('i4', { kind: 'watch', status: 'done' }),
    ]);
    const c = counts(s, allVis);
    expect(c.later).toBe(1);
    expect(c.watching).toBe(0);
    expect(c.done).toBe(1);
  });
  it('counts filters per name', () => {
    const s = makeStore([makeItem('i1', { kind: 'site', url: 'https://example.com' })]);
    s.filters.push({ ...base, id: 'f1', name: 'myfilter', query: { kind: 'site' }, private: false, position: 0 });
    const c = counts(s, allVis);
    expect(c.filters.myfilter).toBe(1);
  });
  it('archived items are not counted; person counts people, not items', () => {
    const s = makeStore([
      makeItem('i1', { status: 'later', people: ['p_a'] }),
      makeItem('i2', { status: 'later', people: ['p_a'], archived: true }),
      makeItem('i3', { status: 'later', people: ['p_a'] }),
    ]);
    s.people.set('p_a', { ...base, id: 'p_a', name: 'A', aliases: [], mergedInto: null, note: '', links: [], private: false });
    const c = counts(s, allVis);
    expect(c.later).toBe(2);
    expect(c.person).toBe(1);
  });
});

describe('views.titleOf', () => {
  it('returns fetchedTitle when title is slug-like', () => {
    expect(titleOf({ ...makeItem('i1'), title: 'Sxyprn · 6aee1192e8c5e8b9', fetchedTitle: 'Sxyprn · 6aee1192e8c5e8b9' })).toBe('Sxyprn · 6aee1192e8c5e8b9');
  });
  it('returns fetchedTitle when title equals url last segment', () => {
    expect(titleOf({ ...makeItem('i1'), url: 'https://example.com/abc123', title: 'abc123', fetchedTitle: 'Fetched Title' })).toBe('Fetched Title');
  });
  it('returns title when not slug-like', () => {
    expect(titleOf({ ...makeItem('i1'), title: 'Normal Title' })).toBe('Normal Title');
  });
});

describe('views.shownRating', () => {
  it('returns latest log rating', () => {
    expect(shownRating(makeItem('i1'), [makeLog('l1', { rating: 8 })])).toBe(8);
  });
  it('falls back to item.rating', () => {
    expect(shownRating(makeItem('i1', { rating: 5 }), [])).toBe(5);
  });
  it('prefers the latest log', () => {
    const logs = [
      makeLog('l1', { watchedOn: '2026-01-10', rating: 6 }),
      makeLog('l2', { watchedOn: '2026-03-20', rating: 9 }),
    ];
    expect(shownRating(makeItem('i1', { rating: 5 }), logs)).toBe(9);
  });
  it('tie-break: same watchedOn picks higher id', () => {
    const logs = [
      makeLog('l_a', { watchedOn: '2026-01-15', rating: 3 }),
      makeLog('l_z', { watchedOn: '2026-01-15', rating: 8 }),
    ];
    expect(shownRating(makeItem('i1'), logs)).toBe(8);
  });
  it('tie-break: later watchedOn wins regardless of id', () => {
    const logs = [
      makeLog('l_zzz', { watchedOn: '2026-01-10', rating: 9 }),
      makeLog('l_aaa', { watchedOn: '2026-03-20', rating: 3 }),
    ];
    expect(shownRating(makeItem('i1'), logs)).toBe(3);
  });
});

describe('views.listOf', () => {
  it('later list sorted newest first', () => {
    const s = makeStore([
      makeItem('i1', { addedAt: '2026-01-01T00:00:00Z', status: 'later' }),
      makeItem('i2', { addedAt: '2026-01-03T00:00:00Z', status: 'later' }),
      makeItem('i3', { addedAt: '2026-01-02T00:00:00Z', status: 'later' }),
    ]);
    const list = listOf(s, allVis, 'later');
    expect(list.map((x) => x.id)).toEqual(['i2', 'i3', 'i1']);
  });
  it('later list only includes watch items', () => {
    const s = makeStore([
      makeItem('i1', { kind: 'watch', addedAt: '2026-01-01T00:00:00Z', status: 'later' }),
      makeItem('i2', { kind: 'site', addedAt: '2026-01-03T00:00:00Z', status: 'later' }),
    ]);
    const list = listOf(s, allVis, 'later');
    expect(list.map((x) => x.id)).toEqual(['i1']);
  });
  it('note list', () => {
    const s = makeStore([
      makeItem('i1', { kind: 'note' }),
      makeItem('i2', { kind: 'watch' }),
    ]);
    expect(listOf(s, allVis, 'note').map((x) => x.id)).toEqual(['i1']);
  });
  it('saved filter list', () => {
    const s = makeStore([
      makeItem('i1', { kind: 'site', url: 'https://ex.com' }),
      makeItem('i2', { kind: 'watch' }),
    ]);
    s.filters.push({ ...base, id: 'f1', name: 'sites', query: { kind: 'site' }, private: false, position: 0 });
    expect(listOf(s, allVis, { filter: 'sites' }).map((x) => x.id)).toEqual(['i1']);
  });
});

describe('views.diary', () => {
  it('groups done items by month and keeps rewatches', () => {
    const s = makeStore([
      makeItem('i1', { status: 'done' }),
      makeItem('i2', { status: 'done' }),
    ]);
    s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2026-01-15', rating: 8 }));
    s.logs.push(makeLog('l2', { itemId: 'i1', watchedOn: '2026-03-10', rating: 5, rewatch: true }));
    s.logs.push(makeLog('l3', { itemId: 'i2', watchedOn: '2026-02-20', rating: 6 }));
    const d = diary(s, allVis);
    // i1 has two logs in Jan and Mar, i2 has one in Feb → three groups
    expect(d.length).toBe(3);
    // Months descending
    expect(d[0].month).toBe('2026-03');
    expect(d[1].month).toBe('2026-02');
    expect(d[2].month).toBe('2026-01');
  });
  it('undated done item → last group with month empty string', () => {
    const s = makeStore([makeItem('i1', { status: 'done' })]);
    const d = diary(s, allVis);
    expect(d.length).toBe(1);
    expect(d[0].month).toBe('');
    expect(d[0].rows[0].log).toBeNull();
  });
  it('rewatch in a different month → separate rows', () => {
    const s = makeStore([makeItem('i1', { status: 'done' })]);
    s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2026-01-15', rating: 8 }));
    s.logs.push(makeLog('l2', { itemId: 'i1', watchedOn: '2026-03-10', rating: 5, rewatch: true }));
    const d = diary(s, allVis);
    expect(d.length).toBe(2);
    expect(d[0].month).toBe('2026-03');
    expect(d[1].month).toBe('2026-01');
    expect(d[0].rows[0].log?.rewatch).toBe(true);
    expect(d[1].rows[0].log?.rewatch).toBe(false);
  });
  it('only counts watch items', () => {
    const s = makeStore([
      makeItem('i1', { kind: 'watch', status: 'done' }),
      makeItem('i2', { kind: 'site', status: 'done' }),
    ]);
    s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2026-01-15', rating: 8 }));
    s.logs.push(makeLog('l2', { itemId: 'i2', watchedOn: '2026-01-16', rating: 5 }));
    const d = diary(s, allVis);
    // only i1 → one group
    expect(d.length).toBe(1);
    expect(d[0].rows[0].item.id).toBe('i1');
  });
  it('rows within a month are newest first, ties by id descending', () => {
    const s = makeStore([makeItem('i1', { status: 'done' })]);
    s.logs.push(makeLog('l_a', { itemId: 'i1', watchedOn: '2026-01-15', rating: 1 }));
    s.logs.push(makeLog('l_b', { itemId: 'i1', watchedOn: '2026-01-27', rating: 2 }));
    s.logs.push(makeLog('l_c', { itemId: 'i1', watchedOn: '2026-01-03', rating: 3 }));
    s.logs.push(makeLog('l_z', { itemId: 'i1', watchedOn: '2026-01-15', rating: 4 })); // same day as l_a
    const d = diary(s, allVis);
    expect(d.length).toBe(1);
    expect(d[0].month).toBe('2026-01');
    expect(d[0].rows.map((r) => r.log?.id)).toEqual(['l_b', 'l_z', 'l_a', 'l_c']);
  });
  it('rows within a month sort by watchedOn even across different items', () => {
    const s = makeStore([
      makeItem('i1', { status: 'done' }),
      makeItem('i2', { status: 'done' }),
    ]);
    s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2026-02-02', rating: 5 }));
    s.logs.push(makeLog('l2', { itemId: 'i2', watchedOn: '2026-02-20', rating: 6 }));
    s.logs.push(makeLog('l3', { itemId: 'i1', watchedOn: '2026-02-10', rating: 7 }));
    const d = diary(s, allVis);
    expect(d[0].rows.map((r) => r.log?.id)).toEqual(['l2', 'l3', 'l1']);
  });
  it('undated group keeps insertion order', () => {
    const s = makeStore([
      makeItem('i1', { status: 'done' }),
      makeItem('i2', { status: 'done' }),
      makeItem('i3', { status: 'done' }),
    ]);
    const d = diary(s, allVis);
    expect(d.length).toBe(1);
    expect(d[0].month).toBe('');
    expect(d[0].rows.map((r) => r.item.id)).toEqual(['i1', 'i2', 'i3']);
  });
});

describe('views.sitesByTag', () => {
  it('repeats multi-tag sites and puts untagged last', () => {
    const s = makeStore([
      makeItem('i1', { kind: 'site', tags: ['t1', 't2'] }),
      makeItem('i2', { kind: 'site' }), // untagged
      makeItem('i3', { kind: 'site', tags: ['t1'] }),
      makeItem('w1', { kind: 'watch', tags: ['t1'] }), // a film with the same tag is not a site
    ]);
    s.tags.set('t1', { ...base, id: 't1', name: 'Tag 1', aliases: [], mergedInto: null });
    s.tags.set('t2', { ...base, id: 't2', name: 'Tag 2', aliases: [], mergedInto: null });
    const result = sitesByTag(s, allVis);
    // t1 has i1, i3; t2 has i1; untagged has i2 (last)
    expect(result.length).toBe(3);
    expect(result[result.length - 1].tag).toBeNull();
    expect(result[result.length - 1].sites.map((x) => x.id)).toEqual(['i2']);
    // t1 group should have both i1 and i3
    const t1Group = result.find((r) => r.tag?.name === 'Tag 1');
    expect(t1Group?.sites.map((x) => x.id)).toEqual(['i1', 'i3']);
    // t2 group should have i1
    const t2Group = result.find((r) => r.tag?.name === 'Tag 2');
    expect(t2Group?.sites.map((x) => x.id)).toEqual(['i1']);
  });
});

describe('views.peopleList', () => {
  it('visible persons alphabetical by folded name', () => {
    const s = makeStore([
      makeItem('i1', { people: ['p1'] }),
      makeItem('i2', { people: ['p2'] }),
    ]);
    s.people.set('p1', { ...base, id: 'p1', name: 'Zoe', aliases: [], mergedInto: null, note: '', links: [], private: false });
    s.people.set('p2', { ...base, id: 'p2', name: 'Alice', aliases: [], mergedInto: null, note: '', links: [], private: false });
    const result = peopleList(s, allVis);
    expect(result[0].person.name).toBe('Alice');
    expect(result[1].person.name).toBe('Zoe');
  });
  it('no items → person visible', () => {
    const s = makeStore([]);
    s.people.set('p1', { ...base, id: 'p1', name: 'Solo', aliases: [], mergedInto: null, note: '', links: [], private: false });
    const result = peopleList(s, allVis);
    expect(result.length).toBe(1);
    expect(result[0].person.name).toBe('Solo');
  });
  it('person with only private items hidden when locked', () => {
    const s = makeStore([makeItem('i1', { private: true, people: ['p1'] })]);
    s.people.set('p1', { ...base, id: 'p1', name: 'Hidden', aliases: [], mergedInto: null, note: '', links: [], private: false });
    // locked: only non-private items visible
    const lockedVis = (it: Item) => !it.deletedAt && !it.private;
    const result = peopleList(s, lockedVis);
    expect(result).toEqual([]);
    // unlocked: person appears
    const result2 = peopleList(s, allVis);
    expect(result2.length).toBe(1);
    expect(result2[0].person.name).toBe('Hidden');
  });
  it('private person with no items: shown when unlocked, hidden when locked', () => {
    const s = makeStore([]);
    s.people.set('p1', { ...base, id: 'p1', name: 'New', aliases: [], mergedInto: null, note: '', links: [], private: true });
    expect(peopleList(s, allVis).map((x) => x.person.name)).toEqual(['New']);
    const lockedVis = (it: Item) => !it.deletedAt && !it.private;
    expect(peopleList(s, lockedVis)).toEqual([]);
  });
});

describe('views.personItems', () => {
  it('later and done for a person', () => {
    const s = makeStore([
      makeItem('i1', { status: 'later', people: ['p1'] }),
      makeItem('i2', { status: 'done', people: ['p1'] }),
    ]);
    const { later, done } = personItems(s, allVis, 'p1');
    expect(later.map((x) => x.id)).toEqual(['i1']);
    expect(done.map((x) => x.id)).toEqual(['i2']);
  });
});

describe('views.siteItems', () => {
  it('watch items on the same site (mirrors merged), split later/done', () => {
    const site = makeItem('s', { kind: 'site', url: 'https://missav.ws/' });
    const s = makeStore([
      site,
      makeItem('a', { kind: 'watch', status: 'later', url: 'https://missav123.com/v/a' }),
      makeItem('b', { kind: 'watch', status: 'watching', url: 'https://www.missav.ws/v/b' }),
      makeItem('c', { kind: 'watch', status: 'done', url: 'https://missav.ws/v/c' }),
      makeItem('d', { kind: 'watch', status: 'later', url: 'https://other.com/v/d' }),
      makeItem('e', { kind: 'watch', status: 'later', url: 'https://missav.ws/v/e', archived: true }),
    ]);
    const { later, done } = siteItems(s, allVis, site);
    expect(later.map((x) => x.id).sort()).toEqual(['a', 'b']);
    expect(done.map((x) => x.id)).toEqual(['c']);
  });
  it('query filters by title, code and person name (accent-free)', () => {
    const site = makeItem('s', { kind: 'site', url: 'https://missav.ws/' });
    const s = makeStore([
      site,
      makeItem('a', { kind: 'watch', status: 'later', url: 'https://missav.ws/v/a', title: 'Bố Già' }),
      makeItem('b', { kind: 'watch', status: 'later', url: 'https://missav.ws/v/b', code: 'SSIS-001' }),
      makeItem('c', { kind: 'watch', status: 'done', url: 'https://missav.ws/v/c', people: ['p1'] }),
    ]);
    s.people.set('p1', { id: 'p1', name: 'Mia Malkova', aliases: [] } as unknown as Person);
    expect(siteItems(s, allVis, site, 'bo gia').later.map((x) => x.id)).toEqual(['a']);
    expect(siteItems(s, allVis, site, 'ssis').later.map((x) => x.id)).toEqual(['b']);
    expect(siteItems(s, allVis, site, 'malkova').done.map((x) => x.id)).toEqual(['c']);
    expect(siteItems(s, allVis, site, '  ').later).toHaveLength(2);
  });
  it('site without url → nothing', () => {
    const site = makeItem('s', { kind: 'site', url: null });
    const s = makeStore([site, makeItem('a', { kind: 'watch', url: 'https://x.com/a' })]);
    expect(siteItems(s, allVis, site)).toEqual({ later: [], done: [] });
  });
});

describe('views.missingSite', () => {
  const sites = [makeItem('s', { kind: 'site', url: 'https://missav.ws/' })];
  it('link on a site not in Sites → name + home url', () => {
    expect(missingSite(sites, 'Some film https://www.javhd.com/v/123')).toEqual({ name: 'Javhd', url: 'https://www.javhd.com' });
  });
  it('mirror of an existing site, plain text, or a deleted site', () => {
    expect(missingSite(sites, 'https://missav123.com/v/a')).toBeNull();
    expect(missingSite(sites, 'just a title')).toBeNull();
    expect(missingSite([makeItem('s', { kind: 'site', url: 'https://javhd.com', deletedAt: '2026-01-01T00:00:00Z' })], 'https://javhd.com/v/1'))
      .toEqual({ name: 'Javhd', url: 'https://javhd.com' });
  });
});

describe('views.folderGroups', () => {
  it('folder hosts + format folder, grouped by service, biggest first; archived and non-folders out; counts.folder agrees', () => {
    const s = makeStore([
      makeItem('m1', { url: 'https://mega.nz/folder/a', addedAt: '2026-01-01T00:00:00Z' }),
      makeItem('m2', { url: 'https://mega.nz/folder/b', addedAt: '2026-01-02T00:00:00Z' }),
      makeItem('y', { url: 'https://yadi.sk/d/x' }),
      makeItem('f', { url: 'https://missav.ws/v/1', format: 'folder' }),
      makeItem('c', { url: 'https://missav.ws/v/2', format: 'clip' }),
      makeItem('ar', { url: 'https://mega.nz/folder/z', archived: true }),
      makeItem('st', { kind: 'site', url: 'https://mega.nz' }),
    ]);
    const g = folderGroups(s, allVis);
    expect(g.map((x) => [x.name, x.items.map((i) => i.id)])).toEqual([['Mega', ['m2', 'm1']], ['Missav', ['f']], ['Yandex Disk', ['y']]]);
    expect(counts(s, allVis).folder).toBe(4);
  });
});

describe('views.recent', () => {
  it('returns n most recent items', () => {
    const s = makeStore([
      makeItem('i1', { addedAt: '2026-01-01T00:00:00Z' }),
      makeItem('i2', { addedAt: '2026-01-05T00:00:00Z' }),
      makeItem('i3', { addedAt: '2026-01-03T00:00:00Z' }),
    ]);
    const r = recent(s, allVis, 2);
    expect(r.length).toBe(2);
    expect(r[0].id).toBe('i2');
    expect(r[1].id).toBe('i3');
  });
  it('excludes private items when locked', () => {
    const s = makeStore([
      makeItem('i1', { private: true, addedAt: '2026-01-05T00:00:00Z' }),
      makeItem('i2', { addedAt: '2026-01-03T00:00:00Z' }),
    ]);
    const r = recent(s, (it) => !it.deletedAt && !it.private, 2);
    expect(r.map((x) => x.id)).toEqual(['i2']);
  });
});

describe('views.siteAction', () => {
  it('alive → open', () => {
    expect(siteAction(makeItem('i1', { url: 'https://example.com', linkState: 'alive' }))).toEqual({ type: 'open', url: 'https://example.com' });
  });
  it('dead → google with keyword', () => {
    expect(siteAction(makeItem('i1', { linkState: 'dead', keyword: 'my search' }))).toEqual({ type: 'google', url: 'https://www.google.com/search?q=my%20search' });
  });
  it('no url, no keyword → google with title (URL-encoded)', () => {
    expect(siteAction(makeItem('i1', { title: 'My Title', linkState: 'unknown' }))).toEqual({ type: 'google', url: 'https://www.google.com/search?q=My%20Title' });
  });
  it('alive with no url but has keyword → google with keyword', () => {
    expect(siteAction(makeItem('i1', { keyword: 'test', linkState: 'alive' }))).toEqual({ type: 'google', url: 'https://www.google.com/search?q=test' });
  });
});

describe('views.matchesFilter', () => {
  it('matches kind', () => {
    expect(matchesFilter(makeItem('i1', { kind: 'watch' }), { kind: 'watch' })).toBe(true);
  });
  it('does not match different kind', () => {
    expect(matchesFilter(makeItem('i1', { kind: 'site' }), { kind: 'watch' })).toBe(false);
  });
  it('matches status', () => {
    expect(matchesFilter(makeItem('i1', { status: 'done' }), { status: 'done' })).toBe(true);
  });
  it('matches text', () => {
    expect(matchesFilter(makeItem('i1', { title: 'Hello World' }), { text: 'hello' })).toBe(true);
  });
  it('matches tags (all required)', () => {
    expect(matchesFilter(makeItem('i1', { tags: ['a', 'b'] }), { tags: ['a'] })).toBe(true);
    expect(matchesFilter(makeItem('i1', { tags: ['a'] }), { tags: ['a', 'b'] })).toBe(false);
  });
  it('matches people (all required)', () => {
    expect(matchesFilter(makeItem('i1', { people: ['p1', 'p2'] }), { people: ['p1'] })).toBe(true);
    expect(matchesFilter(makeItem('i1', { people: ['p1'] }), { people: ['p1', 'p2'] })).toBe(false);
  });
});

describe('views.filmHosts', () => {
  it('returns hosts of film/series items', () => {
    const s = makeStore([
      makeItem('i1', { format: 'film', url: 'https://example.com/video.mp4' }),
      makeItem('i2', { format: 'series', url: 'https://example.com/series.mp4' }),
      makeItem('i3', { format: 'clip', url: 'https://example.com/clip.mp4' }),
    ]);
    const hosts = filmHosts(s);
    expect(hosts.has('example.com')).toBe(true);
    expect(hosts.size).toBe(1);
  });
});

describe('views.reviewQueue', () => {
  it('groups by host, oldest first', () => {
    const s = makeStore([
      makeItem('i1', { review: true, url: 'https://a.com/x', addedAt: '2026-01-02T00:00:00Z' }),
      makeItem('i2', { review: true, url: 'https://a.com/y', addedAt: '2026-01-01T00:00:00Z' }),
      makeItem('i3', { review: true, url: 'https://b.com/z', addedAt: '2026-01-03T00:00:00Z' }),
      makeItem('i4', { review: true, addedAt: '2026-01-04T00:00:00Z' }), // no url -> group ''
      makeItem('i5', { review: true, url: 'https://b.com/w', addedAt: '2026-01-05T00:00:00Z' }), // b.com size 2
      makeItem('i6', { review: false, url: 'https://a.com/q', addedAt: '2026-01-06T00:00:00Z' }), // not in queue
      makeItem('i7', { review: true, url: 'https://a.com/r', addedAt: '2026-01-07T00:00:00Z', archived: true }), // archived
      makeItem('i8', { review: true, url: 'https://a.com/s', addedAt: '2026-01-08T00:00:00Z', deletedAt: '2026-01-09T00:00:00Z' }), // deleted
    ]);
    const q = reviewQueue(s, allVis);
    // groups: a.com [i2, i1], b.com [i3, i5], '' [i4] — sizes 2, 2, 1
    expect(q.map((x) => x.id)).toEqual(['i2', 'i1', 'i3', 'i5', 'i4']);
  });
  it('excludes private items when locked', () => {
    const s = makeStore([
      makeItem('i1', { review: true, private: true, url: 'https://a.com/x' }),
      makeItem('i2', { review: true, url: 'https://a.com/y' }),
    ]);
    const lockedVis = (it: Item) => !it.deletedAt && !it.private;
    expect(reviewQueue(s, lockedVis).map((x) => x.id)).toEqual(['i2']);
  });
});

describe('views.suggestPeople', () => {
  it('finds "Blake Blossom" from "b;lake johnny sins" and "Johnny Sins"', () => {
    const people: Person[] = [
      { ...base, id: 'p_blake', name: 'Blake Blossom', aliases: [], mergedInto: null, note: '', links: [], private: false },
      { ...base, id: 'p_johnny', name: 'Johnny Sins', aliases: [], mergedInto: null, note: '', links: [], private: false },
    ];
    const out = suggestPeople('b;lake johnny sins', people);
    expect(out.map((p) => p.name)).toEqual(['Blake Blossom', 'Johnny Sins']);
  });
  it('matches an alias token', () => {
    const people: Person[] = [
      { ...base, id: 'p1', name: 'Mia Jones', aliases: ['mia j'], mergedInto: null, note: '', links: [], private: false },
    ];
    expect(suggestPeople('mia j does stuff', people).map((p) => p.id)).toEqual(['p1']);
  });
  it('returns at most 4 and skips merged/deleted people', () => {
    const people: Person[] = [
      { ...base, id: 'p1', name: 'a b', aliases: [], mergedInto: null, note: '', links: [], private: false },
      { ...base, id: 'p2', name: 'a c', aliases: [], mergedInto: null, note: '', links: [], private: false },
      { ...base, id: 'p3', name: 'a d', aliases: [], mergedInto: null, note: '', links: [], private: false },
      { ...base, id: 'p4', name: 'a e', aliases: [], mergedInto: null, note: '', links: [], private: false },
      { ...base, id: 'p5', name: 'a f', aliases: [], mergedInto: null, note: '', links: [], private: false },
      { ...base, id: 'p6', name: 'a g', aliases: [], mergedInto: 'p1', note: '', links: [], private: false },
    ];
    expect(suggestPeople('a b a c a d a e a f a g', people).map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4']);
  });
});
describe('views.matchesText', () => {
  const s = makeStore();
  s.tags.set('t1', { id: 't1', name: 'Hài Hước' } as Tag);
  s.people.set('p1', { id: 'p1', name: 'Trấn Thành' } as Person);
  const bg = makeItem('i1', { title: 'Bố Già', tags: ['t1'], people: ['p1'] });
  it('matches title, tag name and person name, accent-folded', () => {
    expect(matchesText(bg, 'bo gia', s)).toBe(true);
    expect(matchesText(bg, 'hai huoc', s)).toBe(true);
    expect(matchesText(bg, 'tran', s)).toBe(true);
    expect(matchesText(bg, 'xyz', s)).toBe(false);
  });
  it('matches the site name of the link (mega, fshare, missav mirror)', () => {
    expect(matchesText(makeItem('m', { url: 'https://mega.nz/folder/abc' }), 'mega', s)).toBe(true);
    expect(matchesText(makeItem('f', { url: 'https://www.fshare.vn/folder/x' }), 'fshare', s)).toBe(true);
    expect(matchesText(makeItem('v', { url: 'https://missav123.com/v/1' }), 'missav', s)).toBe(true);
  });
  it('blank query matches everything', () => {
    expect(matchesText(bg, '  ', s)).toBe(true);
  });
});
