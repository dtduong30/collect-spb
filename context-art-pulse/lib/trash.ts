// Trash view: recently deleted items and archived items, each restorable.
import { type Item } from './types';
import { type Store } from './views';
import { updateMany } from './local';

const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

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
