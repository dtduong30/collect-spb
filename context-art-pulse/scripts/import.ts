// One-time importer (spec §6.6). Dry-run by default: writes raw/import-report.json and prints stats.
// Usage: npx tsx scripts/import.ts [--apply [--titles]] [--raw ../raw]    (--apply needs DATABASE_URL)
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../lib/build';
import { neonDb, type Db } from '../lib/db';
import { readRaw } from '../lib/rawlines';
import { insertNewRows } from '../lib/insert-new-rows';
import { fetchTitles, safeUrl } from '../lib/title-fetch';

export async function runImport({ raw, db, now = new Date() }: { raw: string; db?: Db; now?: Date }) {
  const r = build(readRaw(raw), now);
  const name = new Map([...r.people, ...r.tags].map((x) => [x.id, x.name]));
  const inbox: Record<string, { id: string; title: string }[]> = {};
  for (const it of r.items) if (it.inbox) (inbox[it.inbox] ||= []).push({ id: it.id, title: it.title });
  const report = {
    stats: r.stats,
    merges: r.items.filter((i) => i.sources.length > 1).map((i) => ({ id: i.id, title: i.title, lines: i.sources.map((s) => s.raw) })),
    suggestions: r.suggestions.map((s) => ({ ...s, aName: name.get(s.a), bName: name.get(s.b) })),
    inbox,
  };
  // one transaction: a url_canon/code collision anywhere rolls back every table
  await db?.transaction(async (tx) => {
    await insertNewRows(tx, 'collections', r.collections);
    for (const c of r.collections) if (c.channel)
      await tx.query(`update collections set channel = $2, updated_at = now(), seq = nextval('change_seq') where id = $1 and channel = ''`, [c.id, c.channel]);
    await insertNewRows(tx, 'sites', r.sites);
    await insertNewRows(tx, 'people', r.people);
    await insertNewRows(tx, 'tags', r.tags);
    await insertNewRows(tx, 'items', r.items);
    for (const p of r.links.discordPosts)
      await tx.query(`insert into discord_posts (item_id, channel_id, thread_id, managed) values ($1, $2, $3, false)
                      on conflict (item_id) do nothing`, [p.itemId, p.channelId, p.threadId]);
    for (const p of r.links.personThreads)
      await tx.query(`insert into person_threads (person_id, thread_id) values ($1, $2)
                      on conflict (person_id) do nothing`, [p.personId, p.threadId]);
  });
  return report;
}

/** Title-fetch sweeps of 50 until no candidate is left (failed ones drop out after 3 attempts). */
export async function importTitles(db: Db, fetcher?: typeof fetch, resolve?: Parameters<typeof safeUrl>[1]) {
  const total = { ok: 0, failed: 0, blocked: 0 };
  for (;;) {
    const r = await fetchTitles(db, 'sweep', 50, fetcher, resolve);
    if (!r.ok && !r.failed && !r.blocked) return total;
    total.ok += r.ok; total.failed += r.failed; total.blocked += r.blocked;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const raw = resolve(args.includes('--raw') ? args[args.indexOf('--raw') + 1] : join(import.meta.dirname, '..', 'raw'));
  let db: Db | undefined;
  if (apply) {
    if (!process.env.DATABASE_URL) throw new Error('--apply needs DATABASE_URL');
    db = neonDb(process.env.DATABASE_URL);
  }
  const report = await runImport({ raw, db });
  if (db && args.includes('--titles')) {
    const t = await importTitles(db);
    console.log(`titles: ${t.ok} items got a title (fetch attempts: ${t.failed} failed, ${t.blocked} blocked)`);
  } else if (args.includes('--titles')) console.log('--titles needs --apply: skipped');
  await db?.close?.();
  writeFileSync(join(raw, 'import-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.stats, null, 2));
  console.log(apply ? 'applied to DATABASE_URL' : 'dry-run: nothing written to the DB (pass --apply)', '· report:', join(raw, 'import-report.json'));
}
