// Hộp thư (inbox) triage and person/tag merges. Pure: every function returns the rows the caller passes to write().
import { personId, tagId } from './names';
import { tagGroup } from './parse';
import type { Item, Person, Tag } from './types';

export type InboxGroup = { reason: string; items: Item[]; bySite: Map<string, Item[]> };

/** Live, non-secret inbox items grouped by reason, largest group first. bySite is keyed by siteId ('' = no site). Callers pass mode-visible items. */
export function inboxGroups(items: Item[]): InboxGroup[] {
  const by = new Map<string, InboxGroup>();
  for (const i of items) {
    if (!i.inbox || i.deletedAt || i.archived || i.secret) continue;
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
