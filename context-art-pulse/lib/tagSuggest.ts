// Tag suggestions for TagInput: only tags of items the viewer can see (a locked app never hints private tags),
// matched at word starts ("hai" → "Hài", not "hailey"), most used first.
import { fold } from './fold';
import type { Item, Tag } from './types';

export function suggestTags(q: string, items: Item[], tags: Map<string, Tag>, vis: (it: Item) => boolean, exclude: string[] = [], limit = 6): Tag[] {
  const uses = new Map<string, number>();
  for (const it of items) if (vis(it)) for (const t of it.tags) uses.set(t, (uses.get(t) ?? 0) + 1);
  const f = fold(q.trim());
  const starts = (name: string) => !f || fold(name).startsWith(f) || fold(name).split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(f));
  return [...uses.keys()]
    .map((id) => tags.get(id))
    .filter((t): t is Tag => !!t && !t.deletedAt && !t.mergedInto && !exclude.includes(t.id))
    .filter((t) => [t.name, ...t.aliases].some(starts))
    .sort((a, b) => uses.get(b.id)! - uses.get(a.id)! || fold(a.name).localeCompare(fold(b.name)))
    .slice(0, limit);
}
