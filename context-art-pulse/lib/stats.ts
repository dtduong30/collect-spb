import type { Item, WatchLog } from './types';
import type { Store } from './views';
import { titleOf } from './views';
import { fold } from './fold';

export type StatLog = { log: WatchLog; item: Item };

/** Watches through the vis gate: visible, non-deleted logs on watch items. */
export function watched(s: Store, vis: (it: Item) => boolean): StatLog[] {
  // one id→item map per call instead of a linear find per log
  const itemsById = new Map(s.items.map((i: Item) => [i.id, i]));
  const out: StatLog[] = [];
  for (const log of s.logs) {
    if (log.deletedAt) continue;
    const item = itemsById.get(log.itemId);
    if (!item || item.deletedAt || !vis(item)) continue;
    if (item.kind !== 'watch') continue;
    out.push({ log, item });
  }
  return out;
}

/** Distinct watched years, newest first. */
export function years(s: Store, vis: (it: Item) => boolean): number[] {
  const ys = new Set<number>();
  for (const { log } of watched(s, vis)) ys.add(Number(log.watchedOn.slice(0, 4)));
  return [...ys].sort((a, b) => b - a);
}

export type YearStats = {
  watches: number;
  films: number;
  rewatches: number;
  byMonth: number[];
  stars: number[];
  avgRating: number | null;
  topTags: { id: string; name: string; n: number }[];
  topPeople: { id: string; name: string; n: number }[];
  first: { itemId: string; title: string; watchedOn: string } | null;
  last: { itemId: string; title: string; watchedOn: string } | null;
};

export function yearStats(s: Store, vis: (it: Item) => boolean, year: number | null): YearStats {
  const all = watched(s, vis);
  const filtered = year === null
    ? all
    : all.filter(({ log }) => Number(log.watchedOn.slice(0, 4)) === year);
  // sort by watchedOn asc for deterministic first/last and month ordering
  filtered.sort((a, b) =>
    a.log.watchedOn.localeCompare(b.log.watchedOn) || a.item.id.localeCompare(b.item.id)
  );
  const watches = filtered.length;
  const films = new Set(filtered.map(({ item }) => item.id)).size;
  const rewatches = filtered.filter(({ log }) => log.rewatch).length;

  // byMonth[12]: count per month (1..12), index = month-1, all-time across years or within year
  const byMonth = new Array(12).fill(0);
  for (const { log } of filtered) {
    const m = Number(log.watchedOn.slice(5, 7));
    if (m >= 1 && m <= 12) byMonth[m - 1]++;
  }

  // stars[10]: count per rating 1..10 (half-star units), unrated excluded
  const stars = new Array(10).fill(0);
  let sum = 0;
  let rated = 0;
  for (const { log } of filtered) {
    if (log.rating == null) continue;
    const r = Math.max(1, Math.min(10, Math.round(log.rating)));
    stars[r - 1]++;
    sum += r;
    rated++;
  }
  const avgRating = rated > 0 ? sum / rated : null;

  // topTags[5]: top 5 tags by log count
  const tagN = new Map<string, number>();
  for (const { item } of filtered) {
    for (const t of item.tags) tagN.set(t, (tagN.get(t) ?? 0) + 1);
  }
  const topTags = [...tagN.entries()]
    .map(([id, n]) => ({ id, name: s.tags.get(id)?.name ?? id, n }))
    .sort((a, b) => b.n - a.n || fold(a.name).localeCompare(fold(b.name)))
    .slice(0, 5);

  // topPeople[5]: top 5 people by log count
  const peopleN = new Map<string, number>();
  for (const { item } of filtered) {
    for (const p of item.people) peopleN.set(p, (peopleN.get(p) ?? 0) + 1);
  }
  const topPeople = [...peopleN.entries()]
    .map(([id, n]) => ({ id, name: s.people.get(id)?.name ?? id, n }))
    .sort((a, b) => b.n - a.n || fold(a.name).localeCompare(fold(b.name)))
    .slice(0, 5);

  // first / last log
  const first = watches > 0
    ? { itemId: filtered[0].item.id, title: titleOf(filtered[0].item), watchedOn: filtered[0].log.watchedOn }
    : null;
  const last = watches > 0
    ? { itemId: filtered[watches - 1].item.id, title: titleOf(filtered[watches - 1].item), watchedOn: filtered[watches - 1].log.watchedOn }
    : null;

  return { watches, films, rewatches, byMonth, stars, avgRating, topTags, topPeople, first, last };
}

/** CSV export of diary: header Date,Title,Rating,Rewatch,Tags,Url one row per visible log, oldest first. */
export function diaryCsv(s: Store, vis: (it: Item) => boolean): string {
  const logs = watched(s, vis)
    .map(({ log, item }) => ({ log, item }))
    .sort((a, b) => a.log.watchedOn.localeCompare(b.log.watchedOn));
  const cells = (v: unknown) => {
    const s = String(v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const header = 'Date,Title,Rating,Rewatch,Tags,Url';
  const rows: string[] = [header];
  for (const { log, item } of logs) {
    const date = log.watchedOn;
    const title = titleOf(item);
    const rating = log.rating != null ? String(log.rating / 2) : ''; // 8 → 4, 7 → 3.5, null → ''
    const rewatch = log.rewatch ? 'Yes' : '';
    const tags = item.tags
      .map((t) => s.tags.get(t)?.name ?? t)
      .filter(Boolean)
      .join('; ');
    const url = item.url ?? '';
    rows.push([cells(date), cells(title), cells(rating), cells(rewatch), cells(tags), cells(url)].join(','));
  }
  return rows.join('\n') + '\n';
}

/** Random pick from arr, never picks `avoid` twice in a row. */
export function pickRandom<T>(arr: T[], avoid?: T, rnd: () => number = Math.random): T | undefined {
  if (arr.length === 0) return undefined;
  const pool = avoid === undefined ? arr : arr.filter((x) => x !== avoid);
  const list = pool.length > 0 ? pool : arr;
  return list[Math.floor(rnd() * list.length)];
}

/** Local calendar day 'YYYY-MM-DD' of an ISO timestamp (uses Date local getters). */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export type YearCard = { year: number | null; watches: number; added: number; avgRating: number | null };
/** First card is year:null ("Tất cả", all-time totals). Then one card per year that has a visible watch OR a visible added item, newest first.
 *  watches = watched() logs in that year (log.watchedOn slice 0..4); added = visible items (any kind, not deleted, vis(item) true) whose localDay(addedAt) is in that year;
 *  avgRating = mean of non-null log.rating in half-star units (1..10) or null. */
export function yearCards(s: Store, vis: (it: Item) => boolean): YearCard[] {
  // all watches
  const w = watched(s, vis);
  // all added items: visible, not deleted, any kind
  const addedItems = s.items.filter((i: Item) => !i.deletedAt && vis(i));

  // accumulate per-year stats: { watches, added, ratings }
  const perYear = new Map<number, { watches: number; added: number; ratings: number[] }>();

  // helper
  const getYear = (y: number): { watches: number; added: number; ratings: number[] } => {
    let e = perYear.get(y);
    if (!e) {
      e = { watches: 0, added: 0, ratings: [] };
      perYear.set(y, e);
    }
    return e;
  };

  // process watches
  for (const { log } of w) {
    const y = Number(log.watchedOn.slice(0, 4));
    const e = getYear(y);
    e.watches++;
    if (log.rating != null) {
      const r = Math.max(1, Math.min(10, Math.round(log.rating)));
      e.ratings.push(r);
    }
  }

  // process added items
  for (const item of addedItems) {
    const d = localDay(item.addedAt);
    const y = Number(d.slice(0, 4));
    if (!Number.isNaN(y)) {
      const e = getYear(y);
      e.added++;
    }
  }

  // compute average of rating array
  const avg = (ratings: number[]): number | null => (ratings.length > 0 ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null);

  // build cards: first "Tất cả", then years newest first
  const cards: YearCard[] = [];

  // all-time totals
  const allRatings: number[] = [];
  for (const { log } of w) {
    if (log.rating != null) {
      allRatings.push(Math.max(1, Math.min(10, Math.round(log.rating))));
    }
  }
  cards.push({
    year: null,
    watches: w.length,
    added: addedItems.length,
    avgRating: avg(allRatings),
  });

  // per-year cards, newest first
  const yearsList = [...perYear.keys()].sort((a: number, b: number) => b - a);
  for (const y of yearsList) {
    const e = perYear.get(y)!;
    cards.push({ year: y, watches: e.watches, added: e.added, avgRating: avg(e.ratings) });
  }

  return cards;
}

export type HeatDay = { date: string; watches: number; added: number; inRange: boolean };
/** year given: weeks from the Monday on/before Jan 1 to the Sunday on/after Dec 31; days outside the year have inRange:false.
 *  year null: the 53 weeks ending with the week (Mon..Sun) that contains `today`; days after `today` have inRange:false.
 *  Always a multiple of 7 days, Monday first, ascending. Counts use watched() logs by watchedOn and visible items by localDay(addedAt). */
export function heatmap(s: Store, vis: (it: Item) => boolean, year: number | null, today?: string): HeatDay[] {
  const todayStr = today ?? localDay(new Date().toISOString());

  // ---- day-number helpers ----
  function dayNum(s: string): number {
    return Math.floor(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) / 86400000);
  }
  function dayStr(n: number): string {
    const d = new Date(n * 86400000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  function mondayOf(n: number): number {
    // n is a day-number; return the Monday of the week containing n
    const dow = new Date(n * 86400000).getUTCDay();
    // offset to Monday: if dow=Sun(0) → 6; if dow=Mon(1) → 0; if dow=Tue(2) → 1; ... dow=Sat(6) → 5
    const offset = dow === 0 ? 6 : dow - 1;
    return n - offset;
  }
  function sundayOnOrAfter(n: number): number {
    // return the Sunday on or after day n
    const dow = new Date(n * 86400000).getUTCDay();
    const offset = dow === 0 ? 0 : 7 - dow;
    return n + offset;
  }

  let startDay: number;
  let endDay: number;

  if (year !== null) {
    // weeks from Monday on/before Jan 1 to Sunday on/after Dec 31
    const jan1 = dayNum(`${year}-01-01`);
    startDay = mondayOf(jan1);
    const dec31 = dayNum(`${year}-12-31`);
    endDay = sundayOnOrAfter(dec31);
  } else {
    // 53 weeks ending with the week that contains today
    const t = dayNum(todayStr);
    const mon = mondayOf(t);
    startDay = mon - 52 * 7;
    endDay = mon + 6; // Sunday of the week containing today
  }

  // count maps
  const w = watched(s, vis);
  const wCount = new Map<string, number>();
  for (const { log } of w) {
    wCount.set(log.watchedOn, (wCount.get(log.watchedOn) ?? 0) + 1);
  }
  const addedItems = s.items.filter((i: Item) => !i.deletedAt && vis(i));
  const aCount = new Map<string, number>();
  for (const item of addedItems) {
    const d = localDay(item.addedAt);
    aCount.set(d, (aCount.get(d) ?? 0) + 1);
  }

  const out: HeatDay[] = [];
  for (let n = startDay; n <= endDay; n++) {
    const date = dayStr(n);
    let inRange: boolean;
    if (year !== null) {
      const jan1 = dayNum(`${year}-01-01`);
      const dec31 = dayNum(`${year}-12-31`);
      inRange = n >= jan1 && n <= dec31;
    } else {
      inRange = n <= dayNum(todayStr);
    }
    out.push({
      date,
      watches: wCount.get(date) ?? 0,
      added: aCount.get(date) ?? 0,
      inRange,
    });
  }
  return out;
}

export type DayEntry = { itemId: string; title: string; what: 'watch' | 'add' };
/** Watches first (by title), then adds (by title), for one 'YYYY-MM-DD'. An item both watched and added that day appears twice. */
export function dayEntries(s: Store, vis: (it: Item) => boolean, date: string): DayEntry[] {
  // watches first
  const w = watched(s, vis).filter(({ log }) => log.watchedOn === date);
  const watches: DayEntry[] = w.map(({ item }) => ({ itemId: item.id, title: titleOf(item), what: 'watch' as const }));
  watches.sort((a, b) => a.title.localeCompare(b.title));

  // then adds
  const addedItems = s.items.filter((i: Item) => !i.deletedAt && vis(i));
  const adds: DayEntry[] = addedItems
    .filter((item) => localDay(item.addedAt) === date)
    .map((item) => ({ itemId: item.id, title: titleOf(item), what: 'add' as const }));
  adds.sort((a, b) => a.title.localeCompare(b.title));

  return [...watches, ...adds];
}