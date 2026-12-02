// Copy every v2 row from one database to another, unchanged (ids, timestamps, seq, link state, review queue).
// Used once to promote the accepted `dev` data to production (RUNBOOK §2.5).
// Usage: FROM_DATABASE_URL=… TO_DATABASE_URL=… npx tsx scripts/copy-db.ts [--apply] [--replace]
//   dry-run by default: prints both sides, writes nothing.
//   --apply   copies; refuses unless the target has the v2 schema and its five tables are empty.
//   --replace with --apply: empties the target's five tables first (in the same transaction).
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { neonDb, type Db } from '../lib/db';

type Q = Pick<Db, 'query'>;
// parents before children: watch_logs.item_id references items
export const ORDER = ['tags', 'people', 'items', 'watch_logs', 'saved_filters'] as const;
const NEEDED = ['010_v2.sql', '011_tag_group.sql'];
const CHUNK = 200;

export type Side = { migrations: string[]; tables: Record<string, { n: number; maxSeq: number; hash: string }> };

/** Row count, max seq and an md5 over (id, updated_at, seq) per table: equal on both sides = same data. */
export async function describe(q: Q): Promise<Side> {
  const migrations = (await q.query<{ name: string }>('select name from _migrations order by name').catch(() => [])).map((r) => r.name);
  const tables: Side['tables'] = {};
  for (const t of ORDER) {
    const [r] = await q.query<{ n: number; max: string | null; hash: string | null }>(
      `select count(*)::int n, max(seq)::text max,
              md5(coalesce(string_agg(id || '|' || updated_at::text || '|' || seq::text, ',' order by id), '')) hash from ${t}`,
    ).catch(() => [{ n: -1, max: null, hash: null }]);
    tables[t] = { n: r.n, maxSeq: Number(r.max ?? 0), hash: r.hash ?? '' };
  }
  return { migrations, tables };
}

export async function copyDb(from: Db, to: Db, opts: { replace?: boolean } = {}): Promise<{ copied: Record<string, number>; same: boolean }> {
  const target = await describe(to);
  const missing = NEEDED.filter((m) => !target.migrations.includes(m));
  if (missing.length) throw new Error(`target schema is not v2 (missing ${missing.join(', ')}): run scripts/migrate.ts --apply on it first`);
  const filled = ORDER.filter((t) => target.tables[t].n > 0);
  if (filled.length && !opts.replace) throw new Error(`target already has rows in ${filled.join(', ')}: pass --replace to empty them first`);

  const copied: Record<string, number> = {};
  await to.transaction(async (tx) => {
    if (opts.replace) await tx.query(`truncate ${[...ORDER].reverse().join(', ')}`);
    for (const t of ORDER) {
      // row_to_json on the source and json_populate_recordset on the target: Postgres converts every type itself
      const rows = await from.query<{ r: unknown }>(`select row_to_json(x) r from ${t} x order by seq`);
      for (let i = 0; i < rows.length; i += CHUNK) {
        const json = JSON.stringify(rows.slice(i, i + CHUNK).map((x) => x.r));
        await tx.query(`insert into ${t} select * from json_populate_recordset(null::${t}, $1::json)`, [json]);
      }
      copied[t] = rows.length;
    }
    // new writes on the target continue after the copied cursor, so devices pull everything once
    await tx.query(`select setval('change_seq', greatest((select coalesce(max(m), 0) from (${ORDER.map((t) => `select max(seq) m from ${t}`).join(' union all ')}) s), 1))`);
  });
  const [a, b] = [await describe(from), await describe(to)];
  return { copied, same: ORDER.every((t) => JSON.stringify(a.tables[t]) === JSON.stringify(b.tables[t])) };
}

const show = (name: string, s: Side) =>
  console.log(`${name}: migrations [${s.migrations.join(', ')}]\n` + ORDER.map((t) => `  ${t.padEnd(14)} ${String(s.tables[t].n).padStart(5)} rows · max seq ${s.tables[t].maxSeq}`).join('\n'));

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { FROM_DATABASE_URL: fromUrl, TO_DATABASE_URL: toUrl } = process.env;
  if (!fromUrl || !toUrl) throw new Error('set FROM_DATABASE_URL and TO_DATABASE_URL');
  if (fromUrl === toUrl) throw new Error('FROM and TO are the same database');
  const args = process.argv.slice(2);
  const from = neonDb(fromUrl), to = neonDb(toUrl);
  try {
    show('FROM', await describe(from));
    show('TO  ', await describe(to));
    if (!args.includes('--apply')) console.log('dry-run: nothing written (pass --apply)');
    else {
      const r = await copyDb(from, to, { replace: args.includes('--replace') });
      console.log('copied', JSON.stringify(r.copied));
      console.log(r.same ? 'verify: TO matches FROM in every table' : 'verify: MISMATCH, compare the two listings above');
      show('TO  ', await describe(to));
      if (!r.same) process.exitCode = 1;
    }
  } finally {
    await from.close?.(); await to.close?.();
  }
}
