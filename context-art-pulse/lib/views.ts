import type { Item, WatchLog, Person, Tag, SavedFilter, FilterQuery } from './types';
import { fold } from './fold';
import { siteOf } from './parse';
import { similar } from './names';

// --- Store type ---

export type Store = { items: Item[]; logs: WatchLog[]; people: Map<string, Person>; tags: Map<string, Tag>; filters: SavedFilter[] };

// --- Counts ---

export type Counts = {
  later: number;
  watching: number;
  done: number;
  site: number;
  person: number;
  note: number;
  review: number;
  folder: number;
  filters: Record<string, number>;
};

export function counts(s: Store, vis: (it: Item) => boolean): Counts {
  const items = s.items.filter(vis).filter((i) => !i.archived && !i.deletedAt);
  const filters: Record<string, number> = {};
  for (const f of s.filters) {
    let c = 0;
    for (const i of items) if (matchesFilter(i, f.query)) c++;
    filters[f.name] = c;
  }
  return {
    later: items.filter((i) => i.kind === 'watch' && i.status === 'later').length,
    watching: items.filter((i) => i.kind === 'watch' && i.status === 'watching').length,
    done: items.filter((i) => i.kind === 'watch' && i.status === 'done').length,
    site: items.filter((i) => i.kind === 'site').length,
    person: peopleList(s, vis).length,
    note: items.filter((i) => i.kind === 'note').length,
    review: items.filter((i) => i.review).length,
    folder: items.filter(isFolder).length,
    filters,
  };
}

/** A folder link: a watch item whose format is 'folder' or whose url is a known folder host. */
export function isFolder(it: Item): boolean {
  return it.kind === 'watch' && (it.format === 'folder' || (!!it.url && siteOf(it.url).folder));
}

/** Live folder items grouped by the site's name (no url → 'Khác'), items newest first, groups by size desc then name. */
export function folderGroups(s: Store, vis: (it: Item) => boolean): { name: string; items: Item[] }[] {
  const live = s.items.filter(vis).filter((i) => !i.archived && !i.deletedAt);
  const folderItems = live.filter(isFolder);
  const byName = new Map<string, Item[]>();
  for (const it of folderItems) {
    const name = it.url ? siteOf(it.url).name : 'Khác';
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name)!.push(it);
  }
  const out = [...byName.entries()].map(([name, arr]) => ({ name, items: arr.sort(byAddedDesc) }));
  out.sort((a, b) => b.items.length - a.items.length || fold(a.name).localeCompare(fold(b.name)));
  return out;
}

// --- titleOf ---

// slug-like: importer style "Sxyprn · 6aee1192…" or title equals url's last path segment
const SLUG_LIKE = /^[\w-]+ · [0-9a-z]{8,}$/i;

export function titleOf(it: Item): string {
  // fetchedTitle when title is slug-like, else title
  const slugLike = SLUG_LIKE.test(it.title);
  const lastSeg = it.url ? it.url.split('/').pop() ?? '' : '';
  const equalsLastSeg = !!lastSeg && it.title === lastSeg;
  return (slugLike || equalsLastSeg) && it.fetchedTitle ? it.fetchedTitle : it.title;
}

/** Folded text a list search box matches: title, tag names, people names, the link's site name (Mega, Missav…). */
export function searchText(it: Item, s: Store): string {
  return fold([titleOf(it), ...it.tags.map((t) => s.tags.get(t)?.name ?? t), ...it.people.map((p) => s.people.get(p)?.name ?? ''),
    it.url ? siteOf(it.url).name : ''].join('\n'));
}

export function matchesText(it: Item, q: string, s: Store): boolean {
  const n = fold(q.trim());
  return !n || searchText(it, s).includes(n);
}

// --- shownRating ---

export function shownRating(it: Item, logs: WatchLog[]): number | null {
  const itemLogs = logs.filter((l) => l.itemId === it.id);
  if (itemLogs.length === 0) return it.rating;
  // latest by watchedOn, then id; take the last of the ordered pair
  const latest = [...itemLogs].sort((a, b) => {
    const c = a.watchedOn.localeCompare(b.watchedOn);
    return c !== 0 ? c : a.id.localeCompare(b.id);
  }).pop()!;
  return latest.rating != null ? latest.rating : it.rating;
}

// --- listOf ---

export type Which = 'later' | 'watching' | 'note' | { filter: string };

const byAddedDesc = (a: Item, b: Item) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();

export function listOf(s: Store, vis: (it: Item) => boolean, which: Which): Item[] {
  const live = s.items.filter(vis).filter((i) => !i.archived);
  let out: Item[];
  if (which === 'later') out = live.filter((i) => i.kind === 'watch' && i.status === 'later');
  else if (which === 'watching') out = live.filter((i) => i.kind === 'watch' && i.status === 'watching');
  else if (which === 'note') out = live.filter((i) => i.kind === 'note');
  else {
    const f = s.filters.find((x) => x.name === which.filter);
    out = f ? live.filter((i) => matchesFilter(i, f.query)) : [];
  }
  return out.sort(byAddedDesc);
}

// --- diary ---

export type DiaryGroup = { month: string; rows: { log: WatchLog | null; item: Item }[] };

export function diary(s: Store, vis: (it: Item) => boolean): DiaryGroup[] {
  const done = s.items.filter(vis).filter((i) => !i.archived && i.kind === 'watch' && i.status === 'done');
  const groups = new Map<string, { log: WatchLog | null; item: Item }[]>();
  for (const item of done) {
    const logs = s.logs.filter((l) => l.itemId === item.id);
    if (logs.length === 0) {
      // done item without a log (imported): last group, month ''
      if (!groups.has('')) groups.set('', []);
      groups.get('')!.push({ log: null, item });
      continue;
    }
    for (const log of logs) {
      const month = log.watchedOn.slice(0, 7); // never parse to Date (timezone)
      if (!groups.has(month)) groups.set(month, []);
      groups.get(month)!.push({ log, item });
    }
  }
  // newest rows first within each month (watchedOn desc, then id desc, string compare);
  // the undated '' group keeps its current order
  for (const month of groups.keys()) {
    const rows = groups.get(month)!;
    if (month !== '') {
      rows.sort((a, b) => {
        const c = b.log!.watchedOn.localeCompare(a.log!.watchedOn);
        if (c !== 0) return c;
        return b.log!.id.localeCompare(a.log!.id);
      });
    }
  }
  // month desc; the undated '' group last
  const months = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : b.localeCompare(a)));
  return months.map((month) => ({ month, rows: groups.get(month)! }));
}

// --- sitesByTag ---

export function sitesByTag(s: Store, vis: (it: Item) => boolean): { tag: Tag | null; sites: Item[] }[] {
  const live = s.items.filter(vis).filter((i) => i.kind === 'site' && !i.archived && !i.deletedAt);
  const groups = new Map<string, { tag: Tag | null; sites: Item[] }>();
  const untagged: Item[] = [];
  for (const item of live) {
    if (item.tags.length === 0) { untagged.push(item); continue; }
    for (const t of item.tags) {
      if (!groups.has(t)) groups.set(t, { tag: s.tags.get(t) ?? null, sites: [] });
      groups.get(t)!.sites.push(item);
    }
  }
  const out = [...groups.values()];
  // untagged last (tag null)
  if (untagged.length) out.push({ tag: null, sites: untagged });
  return out;
}

// --- peopleList ---

export function peopleList(s: Store, vis: (it: Item) => boolean): { person: Person; n: number }[] {
  const visible = s.items.filter(vis).filter((i) => !i.archived);
  // a person with items shows when >= 1 is visible; one with no items follows the same 🔒 gate as an item
  const counts = new Map<string, number>();
  for (const it of visible) for (const p of it.people) counts.set(p, (counts.get(p) ?? 0) + 1);
  const anyItems = new Set(s.items.flatMap((i) => i.people));
  return [...s.people.values()]
    .filter((p) => !p.deletedAt && !p.mergedInto)
    .filter((p) => counts.has(p.id) || (!anyItems.has(p.id) && vis(p as unknown as Item))) // vis reads only deletedAt/private
    .map((p) => ({ person: p, n: counts.get(p.id) ?? 0 }))
    .sort((a, b) => fold(a.person.name).localeCompare(fold(b.person.name)));
}

// --- personItems ---

export function personItems(s: Store, vis: (it: Item) => boolean, personId: string): { later: Item[]; done: Item[] } {
  const items = s.items.filter(vis).filter((i) => !i.archived && i.people.includes(personId));
  return {
    later: items.filter((i) => i.status === 'later').sort(byAddedDesc),
    done: items.filter((i) => i.status === 'done').sort(byAddedDesc),
  };
}

// --- siteItems ---

/** Watch links on a site's host (mirrors merged via siteOf key): not done = later, done = done. q filters by title/code/people. */
export function siteItems(s: Store, vis: (it: Item) => boolean, site: Item, q = ''): { later: Item[]; done: Item[] } {
  if (!site.url) return { later: [], done: [] };
  const k = siteOf(site.url).key;
  const f = fold(q.trim());
  const hay = (i: Item) => fold([titleOf(i), i.code ?? '', ...i.people.map((p) => s.people.get(p)?.name ?? '')].join(' '));
  const items = s.items.filter((i) => i.kind === 'watch' && i.url && !i.archived && vis(i) && siteOf(i.url).key === k && (!f || hay(i).includes(f))).sort(byAddedDesc);
  return { later: items.filter((i) => i.status !== 'done'), done: items.filter((i) => i.status === 'done') };
}

// --- recent ---

export function recent(s: Store, vis: (it: Item) => boolean, n: number): Item[] {
  return s.items.filter(vis).filter((i) => !i.archived).sort(byAddedDesc).slice(0, n);
}

/** First link in `text` whose site (siteOf key, mirrors merged) has no live site item → its name + home url, else null. */
export function missingSite(items: Item[], text: string): { name: string; url: string } | null {
  const raw = text.match(/https?:\/\/\S+/)?.[0];
  if (!raw) return null;
  let origin: string;
  try { origin = new URL(raw).origin; } catch { return null; }
  const { key, name } = siteOf(origin);
  if (!key || items.some((i) => i.kind === 'site' && !i.deletedAt && i.url && siteOf(i.url).key === key)) return null;
  return { name, url: origin };
}

// --- siteAction ---

export function siteAction(it: Item): { type: 'open'; url: string } | { type: 'google'; url: string } {
  if (it.url && it.linkState !== 'dead') return { type: 'open', url: it.url };
  const q = it.keyword || titleOf(it);
  return { type: 'google', url: 'https://www.google.com/search?q=' + encodeURIComponent(q) };
}

// --- matchesFilter ---

export function matchesFilter(it: Item, q: FilterQuery): boolean {
  if (q.kind && it.kind !== q.kind) return false;
  if (q.status && it.status !== q.status) return false;
  if (q.format && it.format !== q.format) return false;
  if (q.tags?.length && !q.tags.every((t) => it.tags.includes(t))) return false;
  if (q.people?.length && !q.people.every((p) => it.people.includes(p))) return false;
  if (q.text) {
    const t = fold(q.text);
    if (!fold(`${titleOf(it)} ${it.note}`).includes(t)) return false;
  }
  return true;
}

// --- filmHosts ---

export function filmHosts(s: Store): Set<string> {
  const hosts = new Set<string>();
  for (const it of s.items) {
    if (it.deletedAt || (it.format !== 'film' && it.format !== 'series') || !it.url) continue;
    try { hosts.add(new URL(it.url).hostname.replace(/^www\./, '')); } catch { /* not a url */ }
  }
  return hosts;
}

// --- reviewQueue ---

/** Triage queue: items with review === true (not archived/deleted), grouped by host via siteOf(url).key, oldest addedAt first. */
export function reviewQueue(s: Store, vis: (it: Item) => boolean): Item[] {
  const live = s.items.filter(vis).filter((i) => !i.archived && !i.deletedAt && i.review);
  const groups = new Map<string, Item[]>();
  for (const it of live) {
    const k = it.url ? siteOf(it.url).key : '';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(it);
  }
  const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  const byAddedAsc = (a: Item, b: Item) => new Date(a.addedAt).getTime() - new Date(b.addedAt).getTime();
  return sorted.flatMap(([, arr]) => arr.sort(byAddedAsc));
}

// --- suggestPeople ---

/** People whose name/alias tokens appear in the folded source line, or whose name matches a 2-token window of it. */
export function suggestPeople(raw: string, people: Person[]): Person[] {
  const lineTokens = (fold(raw).match(/[\p{L}\p{N}]+/gu) || []).map((t) => t.toLowerCase());
  const lineSet = new Set(lineTokens);
  const windows: string[] = [];
  for (let i = 0; i + 1 < lineTokens.length; i++) windows.push(lineTokens[i] + ' ' + lineTokens[i + 1]);
  const out: Person[] = [];
  const seen = new Set<string>();
  for (const p of people) {
    if (p.deletedAt || p.mergedInto) continue;
    if (seen.has(p.id)) continue;
    const nameStrings = [p.name, ...p.aliases];
    let matched = false;
    for (const nameStr of nameStrings) {
      if (matched) break;
      const nameTokens = (fold(nameStr).match(/[\p{L}\p{N}]+/gu) || []).map((t) => t.toLowerCase());
      if (nameTokens.length > 0 && nameTokens.every((t: string) => lineSet.has(t))) { matched = true; break; }
      for (const w of windows) {
        if (similar(w, nameStr) >= 0.72) { matched = true; break; }
        for (const t of nameTokens) if (similar(w, t) >= 0.72) { matched = true; break; }
        if (matched) break;
      }
    }
    if (matched) { out.push(p); seen.add(p.id); if (out.length >= 4) break; }
  }
  return out;
}
