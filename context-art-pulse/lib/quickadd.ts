// Quick add (spec §6.9): typed lines → live preview → Dexie rows. Client-safe (no build.ts: it pulls node:crypto).
import { ulid } from 'ulid';
import { db, update, write } from './local';
import { visible } from './mode';
import { personId, resolve, siteId, tagId } from './names';
import { canonUrl, inboxReason, itemKey, normCode, parseLine, siteOf, tagGroup, type Draft, type Kind } from './parse';
import type { Item, Site } from './types';

export type Dest = 'Xem' | 'Nguồn' | 'Người mới' | 'Hộp thư' | 'Đã có';

/** Thread index: per-person thread counts, and per-site thread counts. */
export type ThreadIndex = {
  byPerson: Map<string, Map<string, number>>; // personId -> (collectionId -> count)
  bySite: Map<string, Map<string, number>>;   // siteId -> (collectionId -> count)
};

/** Builds a thread index from mode-visible live items. */
export function threadIndex(items: Item[]): ThreadIndex {
  const byPerson = new Map<string, Map<string, number>>();
  const bySite = new Map<string, Map<string, number>>();
  for (const it of items) {
    if (!it.collectionId) continue;
    for (const pid of it.people) {
      const m = byPerson.get(pid) || new Map<string, number>();
      m.set(it.collectionId, (m.get(it.collectionId) || 0) + 1);
      byPerson.set(pid, m);
    }
    if (it.siteId) {
      const m = bySite.get(it.siteId) || new Map<string, number>();
      m.set(it.collectionId, (m.get(it.collectionId) || 0) + 1);
      bySite.set(it.siteId, m);
    }
  }
  return { byPerson, bySite };
}

/** Suggests up to 3 thread ids for a draft: person threads first, then site threads by count desc, then last. */
export function suggestThreads(d: Draft, idx: ThreadIndex, sites: Map<string, Site>, last: string | null): string[] {
  if (d.kind === 'person') return [];
  const out: string[] = [];
  // 1) Person threads
  for (const pid of d.people) {
    const personCounts = idx.byPerson.get(personId(pid));
    const cid = personCounts?.size ? [...personCounts.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
    if (cid && !out.includes(cid)) out.push(cid);
  }
  // 2) Site threads by count desc
  if (d.url) {
    const s = siteOf(d.url);
    const key = siteId(s.key);
    const live = liveSite(key, sites);
    if (live) {
      const counts = idx.bySite.get(live.id);
      if (counts) {
        const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
        for (const [cid] of sorted) {
          if (!out.includes(cid)) out.push(cid);
        }
      }
    }
  }
  // 3) last thread
  if (last && !out.includes(last)) out.push(last);
  return out.slice(0, 3);
}

export type PreviewLine = { draft: Draft; dest: Dest; reason?: string; existingId?: string; nsfwBySite: boolean; hiddenPerson?: boolean; threads: string[]; collectionId: string | null };
export type QuickCtx = {
  mode: 'sfw' | 'adult'; watchLater: boolean; adult18: boolean;
  existing: Map<string, Item>; // by itemKey, see existingMap
  sites: Map<string, Site>; // by site id
  kinds?: Map<string, Kind>; // kind picked in the preview, by trimmed line
  hiddenPeople?: Set<string>; // existing people SFW hides, see hiddenPeople
  threads?: ThreadIndex; // thread counts of mode-visible live items, see threadIndex
  lastThread?: string | null; // thread chosen on the last save (this device)
};

/** Person ids that appear only on items the current mode hides (so SFW must not show their name). */
export function hiddenPeople(items: Item[]): Set<string> {
  const all = new Set(items.filter((i) => !i.deletedAt).flatMap((i) => i.people));
  for (const i of items) if (visible(i)) i.people.forEach((p) => all.delete(p));
  return all;
}

/** Follow a site's mergedInto chain (up to 10 hops) to the live end, or undefined when missing/deleted. */
export function liveSite(id: string, sites: Map<string, Site>): Site | undefined {
  for (let hop = 0; hop < 10; hop++) {
    const s = sites.get(id);
    if (!s?.mergedInto) return s && !s.deletedAt ? s : undefined;
    id = s.mergedInto;
  }
  return undefined;
}

/** "→ target · status" line of the preview; SFW adds (ẩn ở SFW) when the saved row won't show there. */
export function destText(l: PreviewLine, mode: 'sfw' | 'adult'): string {
  if (l.dest === 'Người mới') return '→ ' + (l.hiddenPerson ? 'Diễn viên (ẩn ở SFW)' : 'Diễn viên mới');
  return `→ ${l.dest}${l.draft.status ? ' · ' + l.draft.status : ''}${mode === 'sfw' && l.draft.nsfw ? ' (ẩn ở SFW)' : ''}`;
}

/** Live items keyed the way itemKey keys a draft (mirror domains and tracking params fold via canonUrl). */
export const existingMap = (items: Item[]) =>
  new Map(items.filter((i) => !i.deletedAt).map((i) => [itemKey({ url: i.url ?? '', code: i.code ?? '', kind: i.kind, title: i.title } as Draft), i]));

const CYCLE: Kind[] = ['video', 'film', 'code', 'query', 'person'];
const isSource = (k: Kind) => k === 'site' || k === 'folder';

const EMPTY_THREAD_INDEX: ThreadIndex = { byPerson: new Map(), bySite: new Map() };

/** nsfw, status, destination, and thread suggestions for a draft whose kind is settled. */
function finish(d: Draft, ctx: QuickCtx): PreviewLine {
  const site = d.url ? liveSite(siteId(siteOf(d.url).key), ctx.sites) : undefined;
  const nsfwBySite = !!site?.nsfw && !site.deletedAt;
  d.nsfw = nsfwBySite || (ctx.mode === 'adult' && ctx.adult18);
  if (ctx.watchLater && !isSource(d.kind) && d.kind !== 'person') d.status ||= 'Sẽ xem';
  const line = { draft: d, nsfwBySite };
  if (d.kind === 'person') return { ...line, dest: 'Người mới', hiddenPerson: ctx.mode === 'sfw' && !!ctx.hiddenPeople?.has(personId(d.people[0] ?? '')), threads: [], collectionId: null };
  const ex = ctx.existing.get(itemKey(d));
  if (ex) return { ...line, dest: 'Đã có', existingId: ex.id, threads: [], collectionId: null };
  const idx = ctx.threads ?? EMPTY_THREAD_INDEX;
  const last = ctx.lastThread ?? null;
  const threads = suggestThreads(d, idx, ctx.sites, last);
  const collectionId = threads[0] ?? null;
  const reason = d.url ? inboxReason(d) : ''; // typed text is intentional, never inbox noise
  if (reason) return { ...line, dest: 'Hộp thư', reason, threads, collectionId };
  return { ...line, dest: isSource(d.kind) ? 'Nguồn' : 'Xem', threads, collectionId };
}

function withKind(l: PreviewLine, kind: Kind, ctx: QuickCtx): PreviewLine {
  const d: Draft = { ...l.draft, kind, people: [...l.draft.people] };
  if (kind === 'code') d.code ||= normCode(d.title.trim());
  if (kind === 'person' && !d.people.length) d.people.push(d.title.trim());
  return finish(d, ctx);
}

export function preview(text: string, ctx: QuickCtx): PreviewLine[] {
  const ts = new Date().toISOString();
  // a line with no letter or digit (blank, `-`, `-----`, `•`) is a separator, not an item
  return text.split('\n').map((t) => t.trim()).filter((t) => /[\p{L}\p{N}]/u.test(t)).map((t) => {
    // src 'app' + nsfw picks the text-only kind: film in SFW, query in 18+ (R3)
    const l = finish(parseLine({ src: 'app', grp: 'Thêm nhanh', nsfw: ctx.mode === 'adult', tags: [], t, ts }), ctx);
    const k = ctx.kinds?.get(t);
    return k && k !== l.draft.kind ? withKind(l, k, ctx) : l;
  });
}

/** A tap on the kind: video → film → code → query → person → video. */
export const cycleKind = (l: PreviewLine, ctx: QuickCtx): PreviewLine =>
  withKind(l, CYCLE[(CYCLE.indexOf(l.draft.kind) + 1) % CYCLE.length], ctx);

/** A tap on the thread chip: threads[i] → threads[i+1] → … → null → threads[0]; threads: [] stays null. */
export function cycleThread(l: PreviewLine): PreviewLine {
  if (!l.threads.length) return { ...l, collectionId: null };
  const i = l.collectionId == null ? -1 : l.threads.indexOf(l.collectionId);
  const next = i < 0 ? l.threads[0] : i + 1 < l.threads.length ? l.threads[i + 1] : null;
  return { ...l, collectionId: next };
}

/** Person/Tag rows for these names (existing rows are left alone; merged ones resolve to the live end of the chain). Returns ids. */
async function ensure(table: 'people' | 'tags', names: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const name of names) {
    const id = (table === 'people' ? personId : tagId)(name);
    if (id.length < 3) continue; // nothing left after folding
    const end = await resolve((x) => db[table].get(x), id);
    if (end) { ids.push(end.id); continue; }
    const cur = await db[table].get(id);
    // ponytail: a name merged into a deleted row is dropped rather than resurrect the loser
    if (cur?.mergedInto) continue;
    const row = { id, name, aliases: cur?.aliases ?? [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0 };
    await (table === 'people' ? write('people', row) : write('tags', { ...row, grp: tagGroup(name) }));
    ids.push(id);
  }
  return [...new Set(ids)];
}

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];

/** Saves the preview. Returns the ids of new items; "Đã có" lines (and repeats within the paste) only merge into the stored row. */
export async function commit(lines: PreviewLine[]): Promise<string[]> {
  const made: string[] = [];
  const byKey = new Map<string, string>();
  const now = new Date().toISOString();
  for (const { draft: d, dest, reason, existingId, collectionId } of lines) {
    if (dest === 'Người mới') { await ensure('people', d.people.slice(0, 1)); continue; }
    const people = await ensure('people', d.people);
    const tags = await ensure('tags', d.tags);
    const k = itemKey(d);
    // fresh read: the caller's copy can be a render behind
    const merged = await update('items', byKey.get(k) ?? existingId ?? '', (cur) =>
      cur.deletedAt ? undefined : { ...cur, sources: [...cur.sources, ...d.sources], people: union(cur.people, people), tags: union(cur.tags, tags) });
    if (merged) continue;
    let sid: string | null = null;
    if (d.url) {
      const s = siteOf(d.url);
      const key = siteId(s.key);
      const end = await resolve((x) => db.sites.get(x), key);
      if (end) {
        sid = end.id;
        if (s.domain && !end.domains.includes(s.domain)) await write('sites', { ...end, domains: [...end.domains, s.domain] });
      } else if (!(await db.sites.get(key))) {
        sid = key;
        await write('sites', { id: key, name: s.name, domains: s.domain ? [s.domain] : [], folder: s.folder, nsfw: false, aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0 });
      }
    }
    const id = ulid();
    await write('items', {
      id, type: isSource(d.kind) ? 'source' : 'watch', kind: d.kind as Item['kind'],
      title: d.title, url: d.url || null, urlCanon: d.url ? canonUrl(d.url) : null, code: d.code || null,
      people, tags, siteId: sid, collectionId: collectionId ?? null,
      status: d.status || null, progress: d.progress || null, note: d.note || null,
      nsfw: d.nsfw, secret: d.secret, inbox: dest === 'Hộp thư' ? reason ?? '' : '', archived: false,
      fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0, postToDiscord: !d.secret,
      sources: d.sources, addedAt: now, updatedAt: '', deletedAt: null, seq: 0,
    });
    byKey.set(k, id);
    made.push(id);
  }
  return made;
}
