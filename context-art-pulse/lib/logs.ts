import type { WatchLog } from './types';
import { db, update, updateMany } from './local';

/** Edit a watch_log row. watchedOn must be YYYY-MM-DD or the call is a no-op. */
export async function editLog(logId: string, patch: Partial<Pick<WatchLog, 'watchedOn' | 'rating' | 'rewatch' | 'note'>>): Promise<void> {
  if (patch.watchedOn !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(patch.watchedOn)) return; // no-op on bad format
  await update<'watch_logs'>('watch_logs', logId, (cur) => {
    if (!cur) return undefined;
    const row = { ...cur };
    if (patch.watchedOn !== undefined) row.watchedOn = patch.watchedOn;
    if (patch.rating !== undefined) row.rating = patch.rating;
    if (patch.rewatch !== undefined) row.rewatch = patch.rewatch;
    if (patch.note !== undefined) row.note = patch.note;
    return row;
  });
}

/** Soft-delete a watch_log row; when the item has no live log left, set its status back to 'later'. */
export async function deleteLog(logId: string): Promise<void> {
  const log = await db.watch_logs.get(logId);
  if (!log) return;
  const itemId = log.itemId;

  await update<'watch_logs'>('watch_logs', logId, (cur) => {
    if (!cur) return undefined;
    return { ...cur, deletedAt: new Date().toISOString() };
  });

  const remaining = await db.watch_logs.where('itemId').equals(itemId).toArray();
  const live = remaining.filter((l) => !l.deletedAt);
  if (live.length === 0) {
    const item = await db.items.get(itemId);
    if (item && item.kind === 'watch') {
      await updateMany('items', [itemId], (cur) => (cur ? ({ ...cur, status: 'later' as const }) : undefined));
    }
  }
}