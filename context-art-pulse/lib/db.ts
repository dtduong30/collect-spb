import { neon } from '@neondatabase/serverless';

export type Db = { query<T = any>(text: string, params?: readonly unknown[]): Promise<T[]> };

export const TABLES = ['items', 'people', 'tags', 'sites', 'collections'] as const;
export type Table = (typeof TABLES)[number];

export function neonDb(url: string): Db {
  const sql = neon(url);
  return { query: (text, params = []) => sql.query(text, [...params]) as Promise<any[]> };
}
