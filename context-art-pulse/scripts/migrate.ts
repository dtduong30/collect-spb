// Usage: DATABASE_URL=... npx tsx scripts/migrate.ts [--apply]   (dry-run by default)
import { Pool } from '@neondatabase/serverless';
import { readdirSync } from 'node:fs';
import { neonDb } from '../lib/db';
import { migrate, MIGRATIONS_DIR } from '../lib/migrations';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const db = neonDb(url);
if (!process.argv.includes('--apply')) {
  const done = await db.query<{ name: string }>('select name from _migrations').catch(() => []);
  const names = new Set(done.map((r) => r.name));
  const todo = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql') && !names.has(f)).sort();
  console.log('dry-run, would apply:', todo.length ? todo.join(', ') : 'nothing', '(pass --apply)');
} else {
  // multi-statement files need the Pool (websocket) client; the HTTP `neon()` runs one statement per call
  const pool = new Pool({ connectionString: url });
  const applied = await migrate(db, async (sql) => void (await pool.query(sql)));
  await pool.end();
  console.log('applied:', applied.length ? applied.join(', ') : 'nothing');
}
