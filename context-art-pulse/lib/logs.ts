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

/** Soft-delete a watch_log row; when the item has no live log left, set its status back to 'later'. Returns an undo that restores the log and item status. */
export async function deleteLog(logId: string): Promise<() => Promise<void>> {
  const log = await db.watch_logs.get(logId);
  if (!log) return async () => {};
  const itemId = log.itemId;
  const prevItemStatus = log.deletedAt ? null : await db.items.get(itemId).then((i) => i?.status ?? null);

  await update<'watch_logs'>('watch_logs', logId, (cur) => {
    if (!cur) return undefined;
    return { ...cur, deletedAt: new Date().toISOString() };
  });

  const remaining = await db.watch_logs.where('itemId').equals(itemId).toArray();
  const live = remaining.filter((l) => !l.deletedAt);
  let itemStatusChanged = false;
  if (live.length === 0) {
    const item = await db.items.get(itemId);
    if (item && item.kind === 'watch') {
      await updateMany('items', [itemId], (cur) => (cur ? ({ ...cur, status: 'later' as const }) : undefined));
      itemStatusChanged = true;
    }
  }

  return async () => {
    await update<'watch_logs'>('watch_logs', logId, (cur) => {
      if (!cur) return undefined;
      return { ...cur, deletedAt: null, updatedAt: new Date().toISOString() };
    });
    if (itemStatusChanged && prevItemStatus) {
      await updateMany('items', [itemId], (cur) => (cur ? ({ ...cur, status: prevItemStatus, updatedAt: new Date().toISOString() }) : undefined));
    }
  };
}