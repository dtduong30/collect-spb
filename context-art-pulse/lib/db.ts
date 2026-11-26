import { neon, Pool } from '@neondatabase/serverless';

type Query = <T = any>(text: string, params?: readonly unknown[]) => Promise<T[]>;
export type Db = {
  query: Query;
  /** Runs fn inside BEGIN … COMMIT; any throw rolls everything back. */
  transaction<T>(fn: (tx: { query: Query }) => Promise<T>): Promise<T>;
};

export const TABLES = ['items', 'people', 'tags', 'sites', 'collections'] as const;
export type Table = (typeof TABLES)[number];

export function neonDb(url: string): Db {
  const sql = neon(url);
  return {
    query: (text, params = []) => sql.query(text, [...params]) as Promise<any[]>,
    // interactive transactions need the websocket Pool; the HTTP driver only batches fixed statement lists
    async transaction(fn) {
      const pool = new Pool({ connectionString: url });
      const client = await pool.connect();
      try {
        await client.query('begin');
        const out = await fn({ query: async (text, params = []) => (await client.query(text, [...params])).rows });
        await client.query('commit');
        return out;
      } catch (e) {
        await client.query('rollback').catch(() => {});
        throw e;
      } finally {
        client.release();
        await pool.end();
      }
    },
  };
}
