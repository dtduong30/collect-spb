import { PGlite } from '@electric-sql/pglite';
import type { Db } from '../lib/db';
import { migrate } from '../lib/migrations';

/** In-process Postgres with db/*.sql applied. */
export async function testDb(): Promise<Db> {
  const pg = new PGlite();
  const db: Db = {
    query: async (text, params) => (await pg.query<any>(text, params as any[])).rows,
    transaction: (fn) => pg.transaction((tx) => fn({ query: async (text, params) => (await tx.query<any>(text, params as any[])).rows })),
  };
  await migrate(db, async (sql) => void (await pg.exec(sql)));
  return db;
}
