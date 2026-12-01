import { neon, Pool } from '@neondatabase/serverless';

type Query = <T = any>(text: string, params?: readonly unknown[]) => Promise<T[]>;
export type Db = {
  query: Query;
  /** Runs fn inside BEGIN … COMMIT; any throw rolls everything back. */
  transaction<T>(fn: (tx: { query: Query }) => Promise<T>): Promise<T>;
  /** Releases pooled connections; call once per request/script. */
  close?(): Promise<void>;
};

export const TABLES = ['items', 'watch_logs', 'people', 'tags', 'saved_filters'] as const;
export type Table = (typeof TABLES)[number];

/** Plain queries go over HTTP; transactions need the websocket Pool, created lazily and shared until close(). */
export function neonDb(url: string): Db {
  const sql = neon(url);
  let pool: Pool | null = null;
  return {
    query: (text, params = []) => sql.query(text, [...params]) as Promise<any[]>,
    async transaction(fn) {
      const client = await (pool ||= new Pool({ connectionString: url })).connect();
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
      }
    },
    async close() {
      await pool?.end();
      pool = null;
    },
  };
}
