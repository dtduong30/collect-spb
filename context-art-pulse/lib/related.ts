import type { Item } from './types';
import type { Store } from './views';
import { titleOf } from './views';
import { fold } from './fold';

export type Related = { item: Item; score: number; why: string };

/** Extract host from URL: lowercase hostname with leading "www." removed. Invalid URL → null. */
function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * Other items of the same kind, ranked by shared people/tags/host.
 * vis = the 🔒 gate (pass `visible` from lib/mode in the app).
 * Candidates: c.id !== item.id, c.kind === item.kind, !c.deletedAt, vis(c). Archived items are allowed.
 * score = 3 × shared person ids + 1 × shared tag ids + 1 if both have a url with the same host
 * Only score > 0. Sort by score desc, then fold(titleOf(c)) asc, then id asc. At most `limit` (default 8).
 * why = up to 2 reasons joined by ' · ': shared person names first (store.people.get(id)?.name, skip missing),
 *       then shared tag names (store.tags.get(id)?.name, skip missing), then the host if hosts matched.
 */
// ponytail: linear scan over s.items (~1000 items); O(n·k) with small k is fine
export function related(s: Store, item: Item, vis: (it: Item) => boolean, limit = 8): Related[] {
  const itemPeople = new Set(item.people);
  const itemTags = new Set(item.tags);
  const itemHost = hostOf(item.url);
  const out: Related[] = [];

  for (const c of s.items) {
    if (c.id === item.id || c.kind !== item.kind || c.deletedAt || !vis(c)) continue;

    const sharedPeople: string[] = [];
    for (const p of c.people) if (itemPeople.has(p)) sharedPeople.push(p);
    const sharedTags: string[] = [];
    for (const t of c.tags) if (itemTags.has(t)) sharedTags.push(t);

    const cHost = hostOf(c.url);
    const hostMatch = itemHost !== null && cHost !== null && itemHost === cHost;

    const score = 3 * sharedPeople.length + sharedTags.length + (hostMatch ? 1 : 0);
    if (score <= 0) continue;

    const why: string[] = [];
    for (const p of sharedPeople) {
      const name = s.people.get(p)?.name;
      if (name) why.push(name);
    }
    for (const t of sharedTags) {
      const name = s.tags.get(t)?.name;
      if (name) why.push(name);
    }
    if (hostMatch) why.push(cHost!);

    out.push({ item: c, score, why: why.slice(0, 2).join(' · ') });
  }

  out.sort((a, b) =>
    b.score - a.score ||
    fold(titleOf(a.item)).localeCompare(fold(titleOf(b.item))) ||
    a.item.id.localeCompare(b.item.id)
  );

  return out.slice(0, limit);
}