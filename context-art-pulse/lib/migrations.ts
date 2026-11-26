import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db';

export const MIGRATIONS_DIR = join(import.meta.dirname, '..', 'db');

/** Applies db/*.sql in name order, once each, recorded in _migrations. Returns the names applied now. */
export async function migrate(db: Db, exec: (sql: string) => Promise<void>, dir = MIGRATIONS_DIR): Promise<string[]> {
  await db.query('create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await db.query<{ name: string }>('select name from _migrations')).map((r) => r.name));
  const applied: string[] = [];
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    await exec(readFileSync(join(dir, name), 'utf8'));
    await db.query('insert into _migrations (name) values ($1)', [name]);
    applied.push(name);
  }
  return applied;
}
