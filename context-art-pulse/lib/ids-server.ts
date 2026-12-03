// Server-side helper: collect every id from each sync table, including tombstoned rows.
import { TABLES, type Db, type Table } from './db';

type Q = Pick<Db, 'query'>;

/** Returns all ids for each of the five sync tables (deleted rows included). */
export async function allIds(db: Q): Promise<Record<Table, string[]>> {
  const out = {} as Record<Table, string[]>;
  for (const table of TABLES) {
    const rows = await db.query<{ id: string }>(`select id from ${table}`);
    out[table] = rows.map((r) => r.id);
  }
  return out;
}
