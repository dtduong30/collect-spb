import type { Db, Table } from './db';

type Q = Pick<Db, 'query'>;
import { toSql, type RowOf } from './types';

const CHUNK = 100;

/**
 * Insert-only: existing ids are left alone, so a re-import never reverts app edits, deletes or merges
 * (author's call, 2026-11-26). Every inserted row gets seq = nextval('change_seq').
 */
export async function insertNewRows<T extends Table>(db: Q, table: T, rows: RowOf[T][]): Promise<void> {
  if (!rows.length) return;
  const cols = Object.keys(toSql(table, rows[0])).filter((c) => c !== 'seq');
  for (let i = 0; i < rows.length; i += CHUNK) {
    const params: unknown[] = [];
    const values = rows.slice(i, i + CHUNK).map((r) => {
      const sql = toSql(table, r);
      const ph = cols.map((c) => { params.push(sql[c]); return `$${params.length}`; });
      return `(${ph.join(', ')}, nextval('change_seq'))`;
    });
    await db.query(
      `insert into ${table} (${cols.join(', ')}, seq) values ${values.join(', ')}
       on conflict (id) do nothing`,
      params,
    );
  }
}
