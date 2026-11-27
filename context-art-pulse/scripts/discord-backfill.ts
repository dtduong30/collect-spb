// Usage: DATABASE_URL=... DISCORD_BOT_TOKEN=... DISCORD_CHANNELS=... npx tsx scripts/discord-backfill.ts [--apply]   (dry-run by default)
// One post per site and channel in 🔍sites / 🔞sites-nsfw, the site's source links as messages (spec §6.8, AC 10).
// Resumable and idempotent: site_posts / discord_posts rows are written right after each post / message, and skipped on the next run.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { neonDb, type Db } from '../lib/db';
import { discordFromEnv, route, type DiscordApi } from '../lib/discord';
import { slowed, upsert, withDrainLock } from '../lib/discord-queue';
import { fromSql, type Item } from '../lib/types';

const SITES = ['🔍sites', '🔞sites-nsfw'];

/**
 * Messages = exactly the items route() sends to a site post (R20), one post per (site, channel) (R23).
 * Posted items get post_to_discord = true so later edits go through the queue (R21). Runs under the drain lock (R22).
 */
export async function backfill(db: Db, api: DiscordApi | null, { apply, channels, sleep }: { apply: boolean; channels?: Record<string, string>; sleep?: (ms: number) => Promise<void> }) {
  channels ??= Object.fromEntries(SITES.map((n) => [n, n])); // dry run without DISCORD_CHANNELS: names stand in for ids
  const nameOf = new Map(SITES.map((n) => [channels[n], n]));
  // ponytail: empty person/tag maps, route() reads them only for non-source items, which the SQL already leaves out
  const ctx = { channels, personThreads: new Map(), tags: new Map() };
  // read under the lock on apply, so a drain that ran just before cannot leave a stale todo list
  const scan = async () => {
    const rows = await db.query(
      `select i.*, exists (select 1 from discord_posts d where d.item_id = i.id) as posted from items i join sites s on s.id = i.site_id
       where i.type = 'source' and s.deleted_at is null and i.deleted_at is null and not i.secret and not i.archived
       order by i.site_id, i.added_at, i.id`);
    const groups = new Map<string, { siteId: string; channelId: string; links: number; todo: Item[]; unflagged: string[] }>();
    for (const row of rows) {
      const it = fromSql('items', row);
      const r = route(it, ctx);
      if (r?.kind !== 'sitePost') continue;
      const k = it.siteId + ' ' + r.channelId;
      const g = groups.get(k) ?? groups.set(k, { siteId: it.siteId!, channelId: r.channelId, links: 0, todo: [], unflagged: [] }).get(k)!;
      g.links++;
      if (!row.posted) g.todo.push(it);
      else if (!it.postToDiscord) g.unflagged.push(it.id); // posted by a run cut off before its flag update
    }
    return { groups, planned: [...groups.values()].map((g) => ({ siteId: g.siteId, channel: nameOf.get(g.channelId)!, links: g.links })) };
  };
  if (!apply) return { planned: (await scan()).planned, created: 0 };
  if (!api) throw new Error('--apply needs DISCORD_BOT_TOKEN and DISCORD_CHANNELS');
  const slow = slowed(api, sleep);
  const out = await withDrainLock(db, async () => {
    const { groups, planned } = await scan();
    const hasPost = new Set((await db.query(`select site_id, channel_id from site_posts`)).map((p) => p.site_id + ' ' + p.channel_id));
    let n = 0;
    for (const [k, g] of groups) {
      if (g.todo.length && !hasPost.has(k)) n++; // the first upsert creates the site post
      const flag = (ids: string[]) => db.query(`update items set post_to_discord = true, seq = nextval('change_seq') where id = any($1)`, [ids]); // updated_at kept (R12)
      if (g.unflagged.length) await flag(g.unflagged);
      for (const it of g.todo) {
        // the queue's own upsert: same message text, site post on first use, discord_posts row (managed) after each message
        await upsert(db, slow, it, { kind: 'sitePost', channelId: g.channelId, tagNames: [] }, undefined, slow.forumTags);
        await flag([it.id]);
        n++;
      }
    }
    return { planned, created: n };
  });
  if (!out) throw new Error('a Discord queue drain is running (drain lock taken): try again in a minute');
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const apply = process.argv.includes('--apply');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const db = neonDb(process.env.DATABASE_URL);
  const d = discordFromEnv();
  try {
    const { planned, created } = await backfill(db, d?.api ?? null, { apply, channels: d?.channels });
    for (const p of planned) console.log(`${p.siteId}\t${p.channel}\t${p.links} links`);
    console.log(`${planned.length} site posts, ${planned.reduce((n, p) => n + p.links, 0)} links ·`,
      apply ? `created ${created} posts + messages` : 'dry-run: nothing posted (pass --apply)');
  } finally {
    await db.close?.();
  }
}
