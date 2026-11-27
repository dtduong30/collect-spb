// Usage: DATABASE_URL=... DISCORD_BOT_TOKEN=... DISCORD_CHANNELS=... npx tsx scripts/discord-backfill.ts [--apply]   (dry-run by default)
// One post per non-secret site in 🔍sites / 🔞sites-nsfw, the site's links as messages (spec §6.8, AC 10).
// Resumable and idempotent: site_posts / discord_posts rows are written right after each post / message, and skipped on the next run.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { neonDb, type Db } from '../lib/db';
import { discordFromEnv, type DiscordApi } from '../lib/discord';
import { slowed, upsert } from '../lib/discord-queue';
import { fromSql } from '../lib/types';

const LIVE = `i.deleted_at is null and not i.secret and not i.archived`;

// ponytail: no drain lock; a queue drain posting a link of the same site meanwhile could double it. Run it once, when the queue is quiet.
export async function backfill(db: Db, api: DiscordApi | null, { apply, channels = {}, sleep }: { apply: boolean; channels?: Record<string, string>; sleep?: (ms: number) => Promise<void> }) {
  const sites = await db.query<{ id: string; nsfw: boolean; links: number; posted: boolean }>(
    `select s.id, s.nsfw, count(*)::int as links, exists (select 1 from site_posts p where p.site_id = s.id) as posted
     from sites s join items i on i.site_id = s.id where s.deleted_at is null and ${LIVE} group by s.id, s.nsfw order by s.id`);
  const planned = sites.map((s) => ({ siteId: s.id, channel: s.nsfw ? '🔞sites-nsfw' : '🔍sites', links: s.links }));
  let created = 0;
  if (!apply) return { planned, created };
  if (!api) throw new Error('--apply needs DISCORD_BOT_TOKEN and DISCORD_CHANNELS');
  const slow = slowed(api, sleep);
  for (const [k, s] of sites.entries()) {
    const channelId = channels[planned[k].channel];
    if (!channelId) throw new Error(`DISCORD_CHANNELS has no id for ${planned[k].channel}`);
    const todo = await db.query(
      `select i.* from items i where i.site_id = $1 and ${LIVE} and not exists (select 1 from discord_posts d where d.item_id = i.id)
       order by i.added_at, i.id`, [s.id]);
    if (todo.length && !s.posted) created++; // the first upsert creates the site post
    for (const row of todo) {
      // the queue's own upsert: same message text, site post on first use, discord_posts row (managed) after each message
      await upsert(db, slow, fromSql('items', row), { kind: 'sitePost', channelId, tagNames: [] }, undefined, slow.forumTags);
      created++;
    }
  }
  return { planned, created };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const apply = process.argv.includes('--apply');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const db = neonDb(process.env.DATABASE_URL);
  const d = discordFromEnv();
  try {
    const { planned, created } = await backfill(db, d?.api ?? null, { apply, channels: d?.channels });
    for (const p of planned) console.log(`${p.siteId}\t${p.channel}\t${p.links} links`);
    console.log(`${planned.length} sites, ${planned.reduce((n, p) => n + p.links, 0)} links ·`,
      apply ? `created ${created} posts + messages` : 'dry-run: nothing posted (pass --apply)');
  } finally {
    await db.close?.();
  }
}
