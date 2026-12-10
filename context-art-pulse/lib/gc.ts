import type { Db } from './db';

const TABLES = ['watch_logs', 'items', 'people', 'tags', 'saved_filters'] as const; // logs first: FK to items

/** Hard-delete rows soft-deleted more than `days` ago, plus the logs of such items (FK, and hidden anyway).
 *  Safe for other devices: each client runs reconcile() (/api/ids) once per mount and drops rows the server lost.
 *  ponytail: a device offline longer than `days` with an unsent edit to such a row re-creates it on its next push. */
export async function purgeTombstones(db: Db, days = 60): Promise<number> {
  const old = `deleted_at < now() - make_interval(days => $1)`;
  return db.transaction(async (tx) => {
    let n = 0;
    for (const t of TABLES) {
      const extra = t === 'watch_logs' ? ` or item_id in (select id from items where ${old})` : '';
      await tx.query(`alter table ${t} disable trigger ap_soft_delete`);
      n += (await tx.query(`delete from ${t} where ${old}${extra} returning id`, [days])).length;
      await tx.query(`alter table ${t} enable trigger ap_soft_delete`);
    }
    return n;
  });
}
