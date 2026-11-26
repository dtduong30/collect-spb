// One-time importer (spec §6.6). Dry-run by default: writes raw/import-report.json and prints stats.
// Usage: npx tsx scripts/import.ts [--apply] [--raw ../raw]    (--apply needs DATABASE_URL)
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../lib/build';
import { neonDb, type Db } from '../lib/db';
import { readRaw } from '../lib/rawlines';
import { upsertRows } from '../lib/upsert';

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
  if (db) {
    await upsertRows(db, 'collections', r.collections);
    await upsertRows(db, 'sites', r.sites);
    await upsertRows(db, 'people', r.people);
    await upsertRows(db, 'tags', r.tags);
    await upsertRows(db, 'items', r.items);
    for (const p of r.links.discordPosts)
      await db.query(`insert into discord_posts (item_id, channel_id, thread_id, managed) values ($1, $2, $3, false)
                      on conflict (item_id) do update set channel_id = excluded.channel_id, thread_id = excluded.thread_id`, [p.itemId, p.channelId, p.threadId]);
    for (const p of r.links.personThreads)
      await db.query(`insert into person_threads (person_id, thread_id) values ($1, $2)
                      on conflict (person_id) do update set thread_id = excluded.thread_id`, [p.personId, p.threadId]);
  }
  return report;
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
  writeFileSync(join(raw, 'import-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.stats, null, 2));
  console.log(apply ? 'applied to DATABASE_URL' : 'dry-run: nothing written to the DB (pass --apply)', '· report:', join(raw, 'import-report.json'));
}
