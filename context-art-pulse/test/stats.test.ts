import { describe, expect, it } from 'vitest';
import type { Item, WatchLog, Person, Tag, SavedFilter } from '../lib/types';
import { years, yearStats, diaryCsv, pickRandom, localDay, yearCards, heatmap, dayEntries } from '../lib/stats';

const base = { updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null, seq: 1 };
const makeItem = (id: string, o: Partial<Item> = {}): Item => ({
  ...base, id, kind: 'watch', title: 'Test Item', url: null, urlCanon: null,
  private: false, tags: [], people: [], note: '', archived: false, sources: [],
  addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null,
  linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, ...o,
});
const makeLog = (id: string, o: Partial<WatchLog> = {}): WatchLog => ({
  ...base, id, itemId: 'i1', watchedOn: '2026-01-15', rating: null, rewatch: false, note: '', ...o,
});
const allVis = (it: Item) => !it.deletedAt;

function makeStore(items?: Item[]): Store {
  return {
    items: items || [],
    logs: [] as WatchLog[],
    people: new Map<string, Person>(),
    tags: new Map<string, Tag>(),
    filters: [] as SavedFilter[],
  };
}

describe('lib/stats', () => {
  describe('years', () => {
    it('returns distinct years newest first', () => {
      const s = makeStore([makeItem('i1'), makeItem('i2')]);
      s.logs.push(makeLog('l1', { watchedOn: '2023-03-10', rating: 8 }));
      s.logs.push(makeLog('l2', { watchedOn: '2024-07-20', rating: 5 }));
      s.logs.push(makeLog('l3', { watchedOn: '2023-11-05', rating: 7 }));
      expect(years(s, allVis)).toEqual([2024, 2023]);
    });
    it('returns empty when no logs', () => {
      const s = makeStore([makeItem('i1')]);
      expect(years(s, allVis)).toEqual([]);
    });
  });

  describe('yearStats', () => {
    const setup = (): Store => {
      const s = makeStore([
        makeItem('i1', { status: 'done' }),
        makeItem('i2', { status: 'done' }),
        makeItem('i3', { status: 'done' }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-01-15', rating: 8, rewatch: false }));
      s.logs.push(makeLog('l2', { itemId: 'i1', watchedOn: '2023-03-10', rating: 5, rewatch: true }));
      s.logs.push(makeLog('l3', { itemId: 'i2', watchedOn: '2023-02-20', rating: 7, rewatch: false }));
      s.logs.push(makeLog('l4', { itemId: 'i3', watchedOn: '2024-01-10', rating: null, rewatch: false }));
      return s;
    };

    it('counts watches, films and rewatches', () => {
      const stats = yearStats(setup(), allVis, null);
      expect(stats.watches).toBe(4);
      expect(stats.films).toBe(3);
      expect(stats.rewatches).toBe(1);
    });

    it('byMonth counts per month, unrated excluded', () => {
      const stats = yearStats(setup(), allVis, null);
      // Jan: l1 + l4 = 2; Feb: l3 = 1; Mar: l2 = 1
      expect(stats.byMonth).toEqual([2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      // stars[10]: rating 5 → index 4, rating 7 → index 6, rating 8 → index 7
      expect(stats.stars).toEqual([0, 0, 0, 0, 1, 0, 1, 1, 0, 0]);
      expect(stats.avgRating).toBeCloseTo(20 / 3); // (8 + 5 + 7) / 3 ≈ 6.667 half-star units
    });

    it('first and last log', () => {
      const stats = yearStats(setup(), allVis, null);
      expect(stats.first).toEqual({ itemId: 'i1', title: 'Test Item', watchedOn: '2023-01-15' });
      expect(stats.last).toEqual({ itemId: 'i3', title: 'Test Item', watchedOn: '2024-01-10' });
    });

    it('topTags and topPeople by logs', () => {
      const s = makeStore([
        makeItem('i1', { status: 'done', tags: ['t_a', 't_b'], people: ['p1'] }),
        makeItem('i2', { status: 'done', tags: ['t_a', 't_c'], people: ['p1', 'p2'] }),
        makeItem('i3', { status: 'done', tags: ['t_b'], people: ['p2'] }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-01-15', rating: 8 }));
      s.logs.push(makeLog('l2', { itemId: 'i2', watchedOn: '2023-02-10', rating: 7, rewatch: true }));
      s.logs.push(makeLog('l3', { itemId: 'i3', watchedOn: '2023-03-05', rating: 5 }));
      s.tags.set('t_a', { ...base, id: 't_a', name: 'Tag A', aliases: [], mergedInto: null });
      s.tags.set('t_b', { ...base, id: 't_b', name: 'Tag B', aliases: [], mergedInto: null });
      s.tags.set('t_c', { ...base, id: 't_c', name: 'Tag C', aliases: [], mergedInto: null });
      s.people.set('p1', { ...base, id: 'p1', name: 'Person A', aliases: [], mergedInto: null, note: '', links: [], private: false });
      s.people.set('p2', { ...base, id: 'p2', name: 'Person B', aliases: [], mergedInto: null, note: '', links: [], private: false });
      const stats = yearStats(s, allVis, null);
      // t_a: 2 logs (i1,i2); t_b: 2 logs (i1,i3); t_c: 1 log (i2)
      expect(stats.topTags.map((t) => t.name)).toEqual(['Tag A', 'Tag B', 'Tag C']);
      expect(stats.topTags.map((t) => t.n)).toEqual([2, 2, 1]);
      // people: p1: 2 logs; p2: 2 logs
      expect(stats.topPeople.length).toBe(2);
    });

    it('null year = all time; specific year filters', () => {
      const s = makeStore([makeItem('i1', { status: 'done' })]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: 6 }));
      const all = yearStats(s, allVis, null);
      const year2023 = yearStats(s, allVis, 2023);
      const year2024 = yearStats(s, allVis, 2024);
      expect(all.watches).toBe(1);
      expect(year2023.watches).toBe(1);
      expect(year2024.watches).toBe(0);
      expect(year2024.first).toBeNull();
      expect(year2024.last).toBeNull();
    });

    it('private exclusion via vis', () => {
      const s = makeStore([
        makeItem('i1', { private: false, status: 'done' }),
        makeItem('i2', { private: true, status: 'done' }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: 6 }));
      s.logs.push(makeLog('l2', { itemId: 'i2', watchedOn: '2023-07-20', rating: 7 }));
      const lockedVis = (it: Item) => !it.deletedAt && !it.private;
      const stats = yearStats(s, lockedVis, null);
      expect(stats.watches).toBe(1);
      expect(stats.first!.itemId).toBe('i1');
    });

    it('logs with deletedAt ignored', () => {
      const s = makeStore([
        makeItem('i1', { status: 'done' }),
        makeItem('i2', { status: 'done', deletedAt: '2023-01-01T00:00:00Z' }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: 6 }));
      s.logs.push(makeLog('l2', { itemId: 'i2', watchedOn: '2023-07-20', rating: 7 }));
      const stats = yearStats(s, allVis, null);
      expect(stats.watches).toBe(1);
      expect(stats.byMonth[5]).toBe(1);
    });

    it('non-watch items not counted', () => {
      const s = makeStore([makeItem('i1', { kind: 'site', status: 'done' })]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: 6 }));
      const stats = yearStats(s, allVis, null);
      expect(stats.watches).toBe(0);
    });
  });

  describe('diaryCsv', () => {
    it('header + rows oldest first; half-star conversion', () => {
      const s = makeStore([
        makeItem('i1', { status: 'done', url: 'https://ex.com/a' }),
        makeItem('i2', { status: 'done', tags: ['t_a', 't_b'] }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-02-20', rating: 7, rewatch: false }));
      s.logs.push(makeLog('l2', { itemId: 'i2', watchedOn: '2023-01-15', rating: 8, rewatch: true }));
      s.tags.set('t_a', { ...base, id: 't_a', name: 'Tag A', aliases: [], mergedInto: null });
      s.tags.set('t_b', { ...base, id: 't_b', name: 'Tag B', aliases: [], mergedInto: null });
      const csv = diaryCsv(s, allVis);
      const lines = csv.split('\n');
      // oldest first: l2 on i2 (2023-01-15, no url, 2 tags); l1 on i1 (2023-02-20, url, no tags)
      expect(lines[0]).toBe('Date,Title,Rating,Rewatch,Tags,Url');
      expect(lines[1]).toBe('2023-01-15,Test Item,4,Yes,Tag A; Tag B,');
      expect(lines[2]).toBe('2023-02-20,Test Item,3.5,,,https://ex.com/a');
      expect(lines.length).toBe(4); // header + 2 rows + trailing newline → split has empty last element
    });
    it('quotes values containing comma', () => {
      const s = makeStore([
        makeItem('i1', { status: 'done', tags: ['t_a'], url: 'https://ex.com/a' }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: 10, rewatch: false }));
      s.tags.set('t_a', { ...base, id: 't_a', name: 'Comma, Name', aliases: [], mergedInto: null });
      const csv = diaryCsv(s, allVis);
      const lines = csv.split('\n');
      // RFC 4180: quote field when it contains comma; Rewatch empty field preserved
      expect(lines[1]).toBe('2023-06-15,Test Item,5,,"Comma, Name",https://ex.com/a');
    });
    it('null rating → empty cell', () => {
      const s = makeStore([makeItem('i1', { status: 'done', url: 'https://ex.com/a' })]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: null }));
      const csv = diaryCsv(s, allVis);
      const lines = csv.split('\n');
      // Date,Title,Rating,Rewatch,Tags,Url → all three middle fields empty (Rating, Rewatch, Tags)
      expect(lines[1]).toBe('2023-06-15,Test Item,,,,https://ex.com/a');
    });
    it('no logs → header only', () => {
      const csv = diaryCsv(makeStore([makeItem('i1')]), allVis);
      expect(csv.split('\n')[0]).toBe('Date,Title,Rating,Rewatch,Tags,Url');
    });
  });

  describe('pickRandom', () => {
    it('returns undefined when arr is empty', () => {
      expect(pickRandom([], undefined, Math.random)).toBeUndefined();
    });
    it('picks by rnd', () => {
      const result = pickRandom([1, 2, 3], undefined, () => 0.5);
      expect([1, 2, 3]).toContain(result);
    });
    it('avoids the given element', () => {
      const result = pickRandom([1, 2, 3], 2, () => 0.5);
      expect(result).not.toBe(2);
    });
    it('falls back to arr when avoid removes all', () => {
      const result = pickRandom([2], 2, () => 0.5);
      expect([2]).toContain(result);
    });
  });

  describe('localDay', () => {
    it('extracts local date from ISO timestamp', () => {
      // use 12:00Z so localDay is the same date in any timezone (UTC-12 to UTC+11)
      expect(localDay('2026-01-15T12:00:00Z')).toBe('2026-01-15');
      expect(localDay('2026-06-30T12:00:00Z')).toBe('2026-06-30');
    });
  });

  describe('yearCards', () => {
    it('"Tất cả" first with totals', () => {
      const s = makeStore([
        makeItem('i1', { status: 'done', addedAt: '2023-01-01T00:00:00Z' }),
        makeItem('i2', { kind: 'note', addedAt: '2023-05-20T12:00:00Z' }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: 8 }));
      const cards = yearCards(s, allVis);
      expect(cards[0]).toEqual({ year: null, watches: 1, added: 2, avgRating: 8 });
      expect(cards[1].year).toBe(2023);
      expect(cards[1].watches).toBe(1);
      expect(cards[1].added).toBe(2);
      expect(cards[1].avgRating).toBe(8);
    });

    it('a year with only added items appears', () => {
      const s = makeStore([
        makeItem('i1', { status: 'done', addedAt: '2022-01-01T00:00:00Z' }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: 8 }));
      const cards = yearCards(s, allVis);
      expect(cards.map((c) => c.year)).toEqual([null, 2023, 2022]);
      const c2022 = cards.find((c) => c.year === 2022)!;
      expect(c2022).toEqual({ year: 2022, watches: 0, added: 1, avgRating: null });
    });

    it('private item hidden when vis excludes it', () => {
      const s = makeStore([
        makeItem('i1', { status: 'done', private: true, addedAt: '2023-01-01T00:00:00Z' }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: 8 }));
      const lockedVis = (it: Item) => !it.deletedAt && !it.private;
      const cards = yearCards(s, lockedVis);
      expect(cards[0]).toEqual({ year: null, watches: 0, added: 0, avgRating: null });
      expect(cards.length).toBe(1);
    });

    it('avgRating null without ratings', () => {
      const s = makeStore([
        makeItem('i1', { status: 'done', addedAt: '2023-01-01T00:00:00Z' }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: null }));
      const cards = yearCards(s, allVis);
      const c2023 = cards.find((c) => c.year === 2023)!;
      expect(c2023.avgRating).toBeNull();
      expect(c2023.watches).toBe(1);
    });

    it('newest year first', () => {
      const s = makeStore([
        makeItem('i1', { addedAt: '2022-01-01T00:00:00Z' }),
        makeItem('i2', { addedAt: '2024-01-01T00:00:00Z' }),
      ]);
      const cards = yearCards(s, allVis);
      expect(cards.map((c) => c.year)).toEqual([null, 2024, 2022]);
    });
  });

  describe('heatmap', () => {
    it('heatmap for a year: multiple of 7 days, starts on Monday, inRange matches year, counts land correctly', () => {
      const s = makeStore([
        makeItem('i1', { status: 'done', addedAt: '2023-06-15T12:00:00Z' }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: null }));
      s.items.push(makeItem('i2', { kind: 'note', addedAt: '2023-06-15T12:00:00Z' }));
      const days = heatmap(s, allVis, 2023);
      expect(days.length % 7).toBe(0);
      // 2023-01-01 is Sunday; Monday on/before is 2022-12-26
      expect(days[0].date).toBe('2022-12-26');
      // every day of 2023 inRange, days outside not
      for (const d of days) {
        if (d.date >= '2023-01-01' && d.date <= '2023-12-31') expect(d.inRange).toBe(true);
        else expect(d.inRange).toBe(false);
      }
      const day = days.find((d) => d.date === '2023-06-15')!;
      expect(day.watches).toBe(1);
      expect(day.added).toBe(2); // i1 and i2 both added 2023-06-15
    });

    it('heatmap(null, today): 371 days, last inRange day is today, later days out of range', () => {
      const s = makeStore([]);
      const days = heatmap(s, allVis, null, '2026-12-03');
      expect(days.length).toBe(371);
      expect(days.length % 7).toBe(0);
      // days ascending
      for (let i = 1; i < days.length; i++) expect(days[i].date > days[i - 1].date).toBe(true);
      // last inRange is 2026-12-03
      expect([...days].reverse().find((d) => d.inRange)!.date).toBe('2026-12-03');
      // days after today have inRange:false
      for (const d of days) {
        if (d.date > '2026-12-03') expect(d.inRange).toBe(false);
        else expect(d.inRange).toBe(true);
      }
    });
  });

  describe('dayEntries', () => {
    it('watches before adds, deleted logs ignored, non-vis items excluded', () => {
      const s = makeStore([
        makeItem('i1', { status: 'done', addedAt: '2023-06-15T12:00:00Z', title: 'Movie A' }),
        makeItem('i2', { kind: 'note', addedAt: '2023-06-15T12:00:00Z', title: 'Note B' }),
        makeItem('i3', { status: 'done', addedAt: '2023-06-15T12:00:00Z', title: 'Movie C', deletedAt: '2023-01-01T00:00:00Z' }),
      ]);
      s.logs.push(makeLog('l1', { itemId: 'i1', watchedOn: '2023-06-15', rating: 8 }));
      s.logs.push(makeLog('l2', { itemId: 'i1', watchedOn: '2023-06-15', rating: 6, deletedAt: '2023-01-01T00:00:00Z' }));
      s.logs.push(makeLog('l3', { itemId: 'i3', watchedOn: '2023-06-15', rating: 7 }));
      const entries = dayEntries(s, allVis, '2023-06-15');
      // i1 watched (l1), i1 added, i2 added. i3 deleted, l2 deleted, l3 on deleted item
      expect(entries.map((e) => ({ itemId: e.itemId, what: e.what, title: e.title }))).toEqual([
        { itemId: 'i1', what: 'watch', title: 'Movie A' },
        { itemId: 'i1', what: 'add', title: 'Movie A' },
        { itemId: 'i2', what: 'add', title: 'Note B' },
      ]);
    });
  });
});

type Store = { items: Item[]; logs: WatchLog[]; people: Map<string, Person>; tags: Map<string, Tag>; filters: SavedFilter[] };