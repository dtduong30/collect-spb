// Trash view: recently deleted items and archived items, each restorable.
import { type Item } from './types';
import { type Store } from './views';
import { db, updateMany } from './local';

const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
const PURGED_AT = '1970-01-01T00:00:00.000Z'; // outside trashList's 30-day window on every device

export function trashList(s: Store, unlocked: boolean, now = Date.now()): { deleted: Item[]; archived: Item[] } {
  const cutoff = now - THIRTY_DAYS;
  const show = unlocked ? () => true : (it: Item) => !it.private;
  const deleted = s.items
    .filter((it) => it.deletedAt && new Date(it.deletedAt).getTime() >= cutoff && show(it))
    .sort((a, b) => new Date(b.deletedAt!).getTime() - new Date(a.deletedAt!).getTime());
  const archived = s.items
    .filter((it) => it.archived && !it.deletedAt && show(it))
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return { deleted, archived };
}

export async function undelete(ids: string[]): Promise<void> {
  await updateMany('items', ids, (cur) => {
    if (!cur) return undefined;
    return { ...cur, deletedAt: null };
  });
}

/** Wipe deleted items for every device: blank the content, keep them deleted far outside the
 *  30-day trash window, and soft-delete their logs. All writes go through local.ts so they sync. */
export async function purge(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const now = new Date().toISOString();
  await updateMany('items', ids, (cur) => {
    if (!cur) return undefined;
    return {
      ...cur, title: '', url: null, urlCanon: null, keyword: null, note: '', tags: [], people: [], sources: [],
      fetchedTitle: null, linkState: null, review: false, deletedAt: PURGED_AT,
    };
  });
  const logs = await db.watch_logs.where('itemId').anyOf(ids).toArray();
  await updateMany('watch_logs', logs.map((l) => l.id), (cur) => (cur ? { ...cur, rating: null, note: '', deletedAt: now } : undefined));
}
