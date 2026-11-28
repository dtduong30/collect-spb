// Hộp thư (inbox) triage and person/tag merges. The pure helpers return rows; the *Stored actions read Dexie fresh and write them.
import { db, update, updateMany, write } from './local';
import { personId, resolve, siteId, tagId } from './names';
import { canonUrl, siteOf, tagGroup } from './parse';
import { liveSite } from './quickadd';
import { live } from './selectors';
import type { Item, Person, Site, Tag } from './types';

export type InboxGroup = { reason: string; items: Item[]; bySite: Map<string, Item[]> };

/** Live, non-secret inbox items grouped by reason, largest group first. bySite is keyed by siteId ('' = no site). Callers pass mode-visible items. */
export function inboxGroups(items: Item[]): InboxGroup[] {
  const by = new Map<string, InboxGroup>();
  for (const i of items) {
    if (!i.inbox || !live(i)) continue;
    const g: InboxGroup = by.get(i.inbox) ?? { reason: i.inbox, items: [], bySite: new Map() };
    g.items.push(i);
    const k = i.siteId ?? '';
    g.bySite.set(k, [...(g.bySite.get(k) ?? []), i]);
    by.set(i.inbox, g);
  }
  return [...by.values()].sort((a, b) => b.items.length - a.items.length);
}

/** G: keep (leave the inbox). S: keep + Sẽ xem. */
export const keep = (it: Item, o: { watchLater?: boolean } = {}): Item => ({ ...it, inbox: '', ...(o.watchLater ? { status: 'Sẽ xem' as const } : {}) });
export const archive = (it: Item): Item => ({ ...it, inbox: '', archived: true });

type Prev = Pick<Item, 'inbox' | 'archived' | 'status'>;
/** Undo for bulk triage: snapshot the fields keep/archive touch, then restore exactly those per row. */
export const snapshotTriage = (items: Item[]): Map<string, Prev> => snapshotFields(items, ['inbox', 'archived', 'status']) as Map<string, Prev>;
export const restoreTriage = (snap: Map<string, Prev>) => restoreFields(snap as unknown as Map<string, Snapshot>);

/** Bulk-field snapshot / restore. `keys` may be any of inbox, archived, status, tags, people, collectionId. */
export type SnapshotKeys = ('inbox' | 'archived' | 'status' | 'tags' | 'people' | 'collectionId')[];
export type Snapshot = Partial<Pick<Item, 'inbox' | 'archived' | 'status' | 'tags' | 'people' | 'collectionId'>>;

export function snapshotFields(items: Item[], keys: SnapshotKeys): Map<string, Snapshot> {
  const m = new Map<string, Snapshot>();
  for (const i of items) {
    const s: Snapshot = {};
    for (const k of keys) (s as Record<string, unknown>)[k] = i[k];
    m.set(i.id, s);
  }
  return m;
}

/** Restore exactly the captured fields per row. Rows not in the snap pass through unchanged. */
export const restoreFields = (snap: Map<string, Snapshot>) => (it: Item): Item => ({ ...it, ...snap.get(it.id) });

const titleCase = (s: string) => s.trim().replace(/\s+/g, ' ').replace(/(^|\s)(\S)/g, (_, a: string, c: string) => a + c.toUpperCase());

/** "👤 X là người": X becomes a person on this item. The item keeps its kind/type: the line is a clip *of* X, not X itself.
 *  The same-named tag (the parser files a maybe-name as a tag) is dropped. Pass the existing Person row if there is one. */
export function markPerson(it: Item, name: string, existing?: Person): { item: Item; person: Person } {
  const id = personId(name);
  const person = existing ?? { id, name: titleCase(name), aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0 };
  return {
    item: { ...it, people: [...new Set([...it.people, person.id])], tags: it.tags.filter((t) => t !== tagId(name)), inbox: '' },
    person,
  };
}

/** Type a tag + Enter. `tag` is the new Tag row to write, or null when `existing` was passed. The item stays in the inbox. */
export function addTag(it: Item, name: string, existing?: Tag): { item: Item; tag: Tag | null } {
  const tag = existing ? null : { id: tagId(name), name: name.trim(), grp: tagGroup(name), aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0 };
  const id = existing?.id ?? tag!.id;
  return { item: it.tags.includes(id) ? it : { ...it, tags: [...it.tags, id] }, tag };
}

/** Spec §6.2 merge: rewrite loser→winner in every affected item, alias the winner with the loser's names, tombstone the loser.
 *  Pass ALL items (hidden NSFW/secret ones too) so none keeps a dead id. Returns only changed items. */
export function mergeEntities<R extends Person | Tag>(kind: 'person' | 'tag', winner: R, loser: R, items: Item[], now = new Date()): { items: Item[]; winner: R; loser: R } {
  const f = kind === 'person' ? 'people' : 'tags';
  const changed = items.filter((i) => i[f].includes(loser.id))
    .map((i) => ({ ...i, [f]: [...new Set(i[f].map((x) => (x === loser.id ? winner.id : x)))] }));
  const aliases = [...new Set([...winner.aliases, loser.name, ...loser.aliases])].filter((a) => a !== winner.name);
  return {
    items: changed,
    winner: { ...winner, aliases },
    loser: { ...loser, mergedInto: winner.id, deletedAt: now.toISOString() },
  };
}

/** Spec §6.x site merge: rewrite loser→winner in items, alias the winner with loser name+aliases, union domains (winner first), tombstone the loser. */
export function mergeSite(winner: Site, loser: Site, items: Item[], now = new Date()): { items: Item[]; winner: Site; loser: Site } {
  const changed = items.filter((i) => i.siteId === loser.id).map((i) => ({ ...i, siteId: winner.id }));
  const domains = [...new Set([...winner.domains, ...loser.domains])];
  const aliases = [...new Set([...winner.aliases, loser.name, ...loser.aliases])].filter((a) => a !== winner.name);
  return {
    items: changed,
    winner: { ...winner, domains, aliases },
    loser: { ...loser, mergedInto: winner.id, deletedAt: now.toISOString() },
  };
}

/** Live end of `id`'s merge chain, or null when `id` is merged into a dead row (recreating it would resurrect a loser). */
export async function liveOrFree<T extends Person | Tag | Site>(get: (id: string) => T | undefined | Promise<T | undefined>, id: string): Promise<T | null | undefined> {
  return (await resolve(get, id)) ?? ((await get(id))?.mergedInto ? null : undefined);
}

/** "👤 X là người" on the stored item; links the live end of X's merge chain. */
export async function markPersonStored(itemId: string, name: string): Promise<void> {
  const ex = await liveOrFree((x) => db.people.get(x), personId(name));
  if (ex === null) return;
  let person: Person | undefined;
  const it = await update('items', itemId, (i) => { const r = markPerson(i, name, ex); person = r.person; return r.item; });
  if (it && person !== ex) await write('people', person!);
}

/** Tag + Enter on the stored item; an existing (or merged-into) tag row is reused, never overwritten. */
export async function addTagStored(itemId: string, name: string): Promise<void> {
  const ex = await liveOrFree((x) => db.tags.get(x), tagId(name));
  if (ex === null) return;
  let tag: Tag | null = null;
  const it = await update('items', itemId, (i) => { const r = addTag(i, name, ex); tag = r.tag; return r.item; });
  if (it && tag) await write('tags', tag);
}

/** Merge suggestion b → a on stored rows. The winner resolves along its chain; a no-op when either side is dead. */
export async function mergeStored(kind: 'person' | 'tag', winnerId: string, loserId: string): Promise<void> {
  const t = kind === 'person' ? 'people' : 'tags';
  const w = await resolve((x) => db[t].get(x), winnerId);
  const l = await db[t].get(loserId);
  if (!w || !l || l.mergedInto || l.deletedAt || w.id === l.id) return;
  const affected = await db.items.where(t).equals(l.id).toArray(); // all rows, hidden NSFW/secret included
  const r = mergeEntities(kind, w, l, affected);
  for (const i of r.items) await write('items', i);
  await write(t, r.winner as Person & Tag);
  await write(t, r.loser as Person & Tag);
}

/** Merge suggestion b → a on stored site rows. The winner resolves along its chain; a no-op when either side is dead. */
export async function mergeSiteStored(winnerId: string, loserId: string): Promise<void> {
  const w = await resolve<Site>((x) => db.sites.get(x), winnerId);
  const l = await db.sites.get(loserId);
  if (!w || !l || l.mergedInto || l.deletedAt || w.id === l.id) return;
  const affected = await db.items.where('siteId').equals(loserId).toArray();
  const r = mergeSite(w, l, affected);
  for (const i of r.items) await write('items', i);
  await write('sites', r.winner);
  await write('sites', r.loser);
}

/** Detail "Sửa" link: new url + canon; moves to the url's site when that site already exists (live end of its merges), else keeps the old one. */
export function setUrl(it: Item, url: string, sites: Map<string, Site>): Item {
  const u = url.trim();
  if (!u) return { ...it, url: null, urlCanon: null };
  const s = liveSite(siteId(siteOf(u).key), sites);
  return { ...it, url: u, urlCanon: canonUrl(u), siteId: s?.id ?? it.siteId };
}

/** Xoá thread: its items (every mode, also secret/archived) leave the thread but stay; the collection is tombstoned. */
export async function deleteThreadStored(colId: string): Promise<void> {
  const ids = await db.items.filter((i) => i.collectionId === colId).primaryKeys();
  await updateMany('items', ids, (i) => ({ ...i, collectionId: null }));
  await update('collections', colId, (c) => (c.deletedAt ? undefined : { ...c, deletedAt: new Date().toISOString() }));
}
