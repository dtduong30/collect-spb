import type { Db, Table } from './db';
import { toSql, type RowOf } from './types';

const CHUNK = 100;

/** insert … on conflict (id) do update; every written row gets seq = nextval('change_seq'). */
export async function upsertRows<T extends Table>(db: Db, table: T, rows: RowOf[T][]): Promise<void> {
  if (!rows.length) return;
  const cols = Object.keys(toSql(table, rows[0])).filter((c) => c !== 'seq');
  const set = cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ');
  for (let i = 0; i < rows.length; i += CHUNK) {
    const params: unknown[] = [];
    const values = rows.slice(i, i + CHUNK).map((r) => {
      const sql = toSql(table, r);
      const ph = cols.map((c) => { params.push(sql[c]); return `$${params.length}`; });
      return `(${ph.join(', ')}, nextval('change_seq'))`;
    });
    await db.query(
      `insert into ${table} (${cols.join(', ')}, seq) values ${values.join(', ')}
       on conflict (id) do update set ${set}, seq = nextval('change_seq')`,
      params,
    );
  }
}
