// One-time importer v2 (spec §6.6). Dry-run by default: writes raw/import-report.json and prints stats.
// Usage: npx tsx scripts/import.ts [--apply] [--check] [--raw <dir>] [--notion <dir>]    (--apply needs DATABASE_URL)
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, type BuildReport } from '../lib/build';
import { neonDb, type Db } from '../lib/db';
import { readNotion } from '../lib/notion';
import { readRaw } from '../lib/rawlines';
import { insertNewRows } from '../lib/insert-new-rows';
import { checkLinks } from '../lib/link-check';

export type ImportReport = BuildReport & { links?: Record<string, number> };

export async function runImport({
  raw,
  notion,
  db,
  now = new Date(),
  apply = false,
  check = false,
}: {
  raw: string;
  notion: string;
  db?: Db;
  now?: Date;
  apply?: boolean;
  check?: boolean;
}): Promise<ImportReport> {
  const rawLines = readRaw(raw);
  const notionRows = readNotion(notion);
  const { items, watchLogs, people, tags, report } = build(rawLines, notionRows, now);

  // build the result in dry-run form first
  const result: ImportReport = { ...report };

  if (apply && db) {
    // one transaction: idempotent inserts (on conflict do nothing)
    await db.transaction(async (tx) => {
      await insertNewRows(tx, 'people', people);
      await insertNewRows(tx, 'tags', tags);
      await insertNewRows(tx, 'items', items);
      await insertNewRows(tx, 'watch_logs', watchLogs);
    });

    if (check) {
      // import-mode link check over all imported items with a url
      const ids = items.filter((i) => i.url && !i.deletedAt).map((i) => i.id);
      const linkCounts = await checkLinks(db, ids, ids.length, {
        fetcher: globalThis.fetch,
        now,
        newIds: ids,
      });
      result.links = linkCounts;

      // set review = true for every watch item whose link state is not alive
      // or whose title is slug-like
      const slugRe = /^[\w-]+ · [0-9a-z]{8,}$/i;
      const slugItems = items.filter((it) => {
        if (it.kind !== 'watch') return false;
        if (slugRe.test(it.title)) return true;
        if (it.url) {
          try {
            const lastSeg = new URL(it.url).pathname.split('/').filter(Boolean).pop() || '';
            return !!lastSeg && it.title === lastSeg;
          } catch { return false; }
        }
        return false;
      }).map((it) => it.id);

      // get all watch items with non-alive link state after check
      const nonAlive = await db.query<{ id: string }>(
        `select id from items where kind = 'watch' and deleted_at is null and archived = false and link_state <> 'alive'`
      );
      const allReviewIds = new Set([...slugItems, ...nonAlive.map((r) => r.id)]);
      await db.query(`update items set review = true, seq = nextval('change_seq') where id = any($1)`, [[...allReviewIds]]);
    }
  }

  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const check = args.includes('--check');
  const rawArg = args.indexOf('--raw');
  const notionArg = args.indexOf('--notion');
  const raw = resolve(rawArg >= 0 ? args[rawArg + 1] : join(import.meta.dirname, '..', 'raw'));
  const notion = resolve(notionArg >= 0 ? args[notionArg + 1] : join(raw, 'notion'));

  if (check && !apply) throw new Error('--check requires --apply');
  if (apply && !process.env.DATABASE_URL) throw new Error('--apply needs DATABASE_URL');

  let db: Db | undefined;
  if (apply) {
    db = neonDb(process.env.DATABASE_URL!);
  }

  const report = await runImport({ raw, notion, db, now: new Date(), apply, check });
  await db?.close?.();
  writeFileSync(join(raw, 'import-report.json'), JSON.stringify(report, null, 2)); // gitignored

  const stats = { items: report.items.watch + report.items.site + report.items.note, merged: report.merged };
  console.log(JSON.stringify(stats, null, 2));
  const extra = report.links ? ` links: ${JSON.stringify(report.links)}` : '';
  console.log(
    apply
      ? check
        ? `applied + link-checked (import mode)${extra}`
        : 'applied to DATABASE_URL'
      : 'dry-run: nothing written to the DB (pass --apply)',
    '· report:', join(raw, 'import-report.json'),
  );
}
