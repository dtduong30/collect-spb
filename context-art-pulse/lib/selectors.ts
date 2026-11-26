// Pure list selectors for the Xem space. Callers pass items already filtered by mode.visible.
import { fold } from './fold';
import type { Item, Tag } from './types';

/** Display title: the fetched title when the server found one. */
export const titleOf = (it: Item) => it.fetchedTitle || it.title;

/** Library = watch items that are live, kept, out of the inbox and not secret (secrets live only in the 🔒 vault). */
export const library = (items: Item[]) => items.filter((i) => i.type === 'watch' && !i.deletedAt && !i.archived && !i.inbox && !i.secret);

export type Drafts = { note?: string; progress?: string };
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

// ponytail: `now` is part of the agreed signature but unused; "Mới thêm" is plain addedAt order.
export function homeSections(items: Item[], _now: number): { doing: Item[]; next: Item[]; recent: Item[] } {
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
