import type { Item, WatchLog } from './types';
import type { Store } from './views';
import { titleOf } from './views';
import { fold } from './fold';

export type StatLog = { log: WatchLog; item: Item };

/** Watches through the vis gate: visible, non-deleted logs on watch items. */
export function watched(s: Store, vis: (it: Item) => boolean): StatLog[] {
  const out: StatLog[] = [];
  for (const log of s.logs) {
    if (log.deletedAt) continue;
    const item = s.items.find((i: Item) => i.id === log.itemId);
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