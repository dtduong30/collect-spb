// Pure list selectors for the Xem, Diễn viên, Nguồn and vault views. Callers pass items already filtered by mode.visible.
import { fold } from './fold';
import type { Item, Person, Site, Tag, Collection } from './types';

/** Display title: the fetched title when the server found one. */
export const titleOf = (it: Item) => it.fetchedTitle || it.title;

/** Rule R8: deleted items appear nowhere; secret items only in the vault; archived ones are left out of counts and lists. */
export const live = (i: Item) => !i.deletedAt && !i.secret && !i.archived;

/** Library = live watch items out of the inbox (secrets live only in the 🔒 vault). */
export const library = (items: Item[]) => items.filter((i) => live(i) && i.type === 'watch' && !i.inbox);

export type Drafts = { note?: string; progress?: string };
/** Status button cycle: — → Sẽ xem → Đang xem → Đã xem → — */
const CYCLE: Item['status'][] = [null, 'Sẽ xem', 'Đang xem', 'Đã xem'];
export const nextStatus = (cur: Item['status']): Item['status'] => CYCLE[(CYCLE.indexOf(cur) + 1) % CYCLE.length];

export function rowMark(it: Item): 'watching' | 'done' | null {
  const s = it.status;
  if (s === 'Đang xem') return 'watching';
  if (s === 'Đã xem') return 'done';
  return null;
}

/** Detail edit: the current stored row + unsaved text drafts + the change, so back-to-back saves never revert each other. */
export function applyEdit(cur: Item, drafts: Drafts, c: Partial<Item>): Item {
  const d: Partial<Item> = {};
  if (drafts.note !== undefined) d.note = drafts.note.trim() ? drafts.note : null;
  if (drafts.progress !== undefined) d.progress = drafts.progress.trim() || null;
  return { ...cur, ...d, ...c };
}

export function sortItems(items: Item[], by: 'new' | 'az'): Item[] {
  if (by === 'az') {
    const k = new Map(items.map((i) => [i.id, fold(titleOf(i))]));
    return [...items].sort((a, b) => k.get(a.id)!.localeCompare(k.get(b.id)!));
  }
  return [...items].sort((a, b) => b.addedAt.localeCompare(a.addedAt) || b.id.localeCompare(a.id));
}

/** "Mới thêm" is plain addedAt order. */
export function homeSections(items: Item[]): { doing: Item[]; next: Item[]; recent: Item[] } {
  const lib = sortItems(library(items), 'new');
  return {
    doing: lib.filter((i) => i.status === 'Đang xem').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5),
    next: lib.filter((i) => i.status === 'Sẽ xem').slice(0, 5),
    recent: lib.slice(0, 5),
  };
}

/** Tags of one group with count ≥ 2, most used first: the first `limit` plus how many more there are. */
export function tagFacets(items: Item[], tags: Tag[], group: string, limit = 5): { top: { tag: Tag; n: number }[]; more: number } {
  const byId = new Map(tags.filter((t) => t.grp === group && !t.deletedAt && !t.mergedInto).map((t) => [t.id, t]));
  const count = new Map<string, number>();
  for (const i of items) for (const t of i.tags) if (byId.has(t)) count.set(t, (count.get(t) ?? 0) + 1);
  const all = [...count].filter(([, n]) => n >= 2).map(([id, n]) => ({ tag: byId.get(id)!, n }))
    .sort((a, b) => b.n - a.n || fold(a.tag.name).localeCompare(fold(b.tag.name)));
  return { top: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}

// People, sources and the vault. Callers pass items already filtered by mode.visible (`vis`); `live` is R8 above.

/** Synthetic site for a person's items with no site. */
export const NO_SITE: Site = { id: '', name: 'Khác', domains: [], folder: false, nsfw: false, aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0 };

/** People with at least one live item: count and top 2 tag ids by frequency. Most items first. */
export function personSummary(items: Item[], people: Map<string, Person>): { person: Person; n: number; tags: string[] }[] {
  const acc = new Map<string, { n: number; tags: Map<string, number> }>();
  for (const i of items.filter(live)) {
    for (const pid of i.people) {
      const a = acc.get(pid) ?? { n: 0, tags: new Map() };
      a.n++;
      for (const t of i.tags) a.tags.set(t, (a.tags.get(t) ?? 0) + 1);
      acc.set(pid, a);
    }
  }
  return [...acc]
    .filter(([id]) => { const p = people.get(id); return p && !p.deletedAt && !p.mergedInto; })
    .map(([id, a]) => ({ person: people.get(id)!, n: a.n, tags: [...a.tags].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 2).map(([t]) => t) }))
    .sort((a, b) => b.n - a.n || fold(a.person.name).localeCompare(fold(b.person.name)));
}

/** A person's items grouped by site, watch items first inside a group, groups by count desc. Items with no site, or a missing/deleted one, go to NO_SITE ("Khác"). */
export function personGroups(items: Item[], personId: string, sites: Map<string, Site>): { site: Site; items: Item[] }[] {
  const mine = sortItems(items.filter((i) => live(i) && i.people.includes(personId)), 'new');
  const bySite = new Map<string, Item[]>();
  for (const i of [...mine.filter((i) => i.type === 'watch'), ...mine.filter((i) => i.type !== 'watch')]) {
    const k = i.siteId && sites.get(i.siteId) && !sites.get(i.siteId)!.deletedAt ? i.siteId : '';
    bySite.set(k, [...(bySite.get(k) ?? []), i]);
  }
  return [...bySite]
    .map(([k, arr]) => ({ site: k ? sites.get(k)! : NO_SITE, items: arr }))
    .sort((a, b) => b.items.length - a.items.length || fold(a.site.name).localeCompare(fold(b.site.name)));
}

/** A site's live items, newest first (inbox items included, the list marks them ⏳). */
export const siteItems = (items: Item[], siteId: string) => sortItems(items.filter((i) => live(i) && i.siteId === siteId), 'new');

/** A person/site page may render only while the row is live (not deleted/merged) and one of its items is visible (`items` = mode-visible); else callers fall back to the list. */
export const personPageOk = (items: Item[], id: string | null, people: Map<string, Person>) => {
  const p = id ? people.get(id) : undefined;
  return !!id && !!p && !p.deletedAt && !p.mergedInto && items.some((i) => live(i) && i.people.includes(id));
};
export const sitePageOk = (items: Item[], id: string | null, sites: Map<string, Site>) => {
  const s = id ? sites.get(id) : undefined;
  return !!id && !!s && !s.deletedAt && items.some((i) => live(i) && i.siteId === id);
};

/** Vault list: secret, non-deleted items, newest first. */
export const vaultItems = (items: Item[]) => sortItems(items.filter((i) => i.secret && !i.deletedAt), 'new');

export type SourceRow = { site: Site; n: number; inbox: number };
/** Folders (sites with folder:true) and the other sites, each with link count and inbox count; sites with no live item are dropped.
 *  `sites` holds the top 12 by link count, `total` is how many exist (the UI shows "tất cả"). */
export function sourceSummary(items: Item[], sites: Site[], top = 12): { folders: SourceRow[]; sites: SourceRow[]; total: number } {
  const acc = new Map<string, SourceRow>();
  const byId = new Map(sites.filter((s) => !s.deletedAt).map((s) => [s.id, s]));
  for (const i of items.filter(live)) {
    const s = i.siteId ? byId.get(i.siteId) : undefined;
    if (!s) continue;
    const r = acc.get(s.id) ?? { site: s, n: 0, inbox: 0 };
    r.n++;
    if (i.inbox) r.inbox++;
    acc.set(s.id, r);
  }
  const sorted = [...acc.values()].sort((a, b) => b.n - a.n || fold(a.site.name).localeCompare(fold(b.site.name)));
  const rest = sorted.filter((r) => !r.site.folder);
  return { folders: sorted.filter((r) => r.site.folder), sites: rest.slice(0, top), total: rest.length };
}

/** Discord channel → thread → item counts. Callers pass mode-visible items and a Map of all Collections.
 *  One row per channel that has ≥ 1 live item in a thread; channels and threads by item count desc, then folded name. Threads inside a channel keep their item count. */
export function channelSummary(items: Item[], cols: Map<string, Collection>): { channel: string; threads: { colId: string; name: string; n: number }[]; total: number }[] {
  const acc = new Map<string, Map<string, number>>();
  for (const i of items.filter(live)) {
    const col = i.collectionId ? cols.get(i.collectionId) : undefined;
    if (!col?.channel || col.deletedAt) continue;
    const ch = col.channel;
    const threads = acc.get(ch) ?? new Map<string, number>();
    threads.set(i.collectionId!, (threads.get(i.collectionId!) ?? 0) + 1);
    acc.set(ch, threads);
  }
  const rows: { channel: string; threads: { colId: string; name: string; n: number }[]; total: number }[] = [];
  for (const [channel, threadsMap] of acc) {
    const threads = [...threadsMap.entries()].map(([colId, n]) => ({ colId, name: cols.get(colId)?.name ?? colId, n }))
      .sort((a, b) => b.n - a.n || fold(a.name).localeCompare(fold(b.name)));
    rows.push({ channel, threads, total: threads.reduce((x, t) => x + t.n, 0) });
  }
  return rows.sort((a, b) => b.total - a.total || fold(a.channel).localeCompare(fold(b.channel)));
}

/** Items in one thread (collection), newest first. */
export function threadItems(items: Item[], colId: string): Item[] {
  return sortItems(items.filter((i) => live(i) && i.collectionId === colId), 'new');
}

/** Archived items: not secret, not deleted, archived=true. Newest first. */
export function archivedItems(items: Item[]): Item[] {
  return sortItems(items.filter((i) => !i.secret && !i.deletedAt && i.archived), 'new');
}
