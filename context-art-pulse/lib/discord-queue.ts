// Discord queue (spec §6.8): filled on item writes (applyAndPull), drained after each sync and by the daily cron.
import { createHash } from 'node:crypto';
import type { Db } from './db';
import { route, type DiscordApi, type Route } from './discord';
import { fold } from './fold';
import { titleOf } from './selectors';
import { fromSql, type Item } from './types';

type Q = Pick<Db, 'query'>;
type Post = { item_id: string; channel_id: string; thread_id: string; message_id: string | null; managed: boolean; posted_hash: string | null };

export const MAX_ATTEMPTS = 5;
/** Cron stops starting Discord jobs this long after the request began; worst case 45 s + ≤4×(1 s pace + 2.5 s timeout) ≈ 59 s of the 60 s. */
export const CRON_BUDGET_MS = 45_000;
const live = (it: Item) => it.postToDiscord && !it.secret && !it.archived && !it.deletedAt;

/**
 * Called for each item row actually written, with the stored row from before the write (R14).
 * One job per item (job_key = item id): the latest op wins and a new write clears earlier failures.
 * Secret or post_to_discord=false items never get a job, unless they were live before (flip → delete).
 */
export async function enqueue(q: Q, it: Item, prev?: Item) {
  const op = live(it) ? 'upsert' : prev && live(prev) ? 'delete' : null;
  if (!op) return;
  await q.query(
    `insert into discord_queue (item_id, op, job_key) values ($1, $2, $1)
     on conflict (job_key) do update set op = excluded.op, attempts = 0, last_error = null, created_at = now()`,
    [it.id, op],
  );
}

const sleep1 = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const hash = (x: unknown) => createHash('sha1').update(JSON.stringify(x)).digest('hex');

/** The api with a 1 s pause before every request (1 request/second). */
export const slowed = (api: DiscordApi, sleep = sleep1) =>
  Object.fromEntries(Object.entries(api).map(([k, f]) => [k, async (...a: unknown[]) => { await sleep(1000); return (f as (...x: unknown[]) => unknown)(...a); }])) as DiscordApi;

const DRAIN_LOCK = 816_016; // arbitrary advisory lock key, used only by withDrainLock

/** Runs fn while holding the drain lock; null when another drain (or the backfill) holds it. */
// the lock lives as long as this transaction; fn works through db so every save commits as it happens
export const withDrainLock = <T>(db: Db, fn: () => Promise<T>) => db.transaction(async (tx) => {
  const [{ ok }] = await tx.query<{ ok: boolean }>(`select pg_try_advisory_xact_lock(${DRAIN_LOCK}) as ok`);
  return ok ? fn() : null;
});

/** Runs up to n jobs, 1 request per second. A job failing its 5th time stays in the queue with last_error. */
// ponytail: one global lock so two drains never post the same job twice; a drain that finds it taken does nothing and its
// jobs wait for the next sync or the cron. Ceiling: one drain at a time; per-job row locks if the queue ever needs parallel drains.
// deadline (absolute ms, per `now`): no job is started once now() >= deadline; a started job finishes, the rest stay queued.
export async function drain(db: Db, n: number, api: DiscordApi, channels: Record<string, string>, sleep = sleep1, deadline = Infinity, now = Date.now) {
  return (await withDrainLock(db, () => drainLocked(db, n, api, channels, sleep, deadline, now))) ?? { done: 0, failed: 0 };
}

async function drainLocked(db: Q, n: number, api: DiscordApi, channels: Record<string, string>, sleep: typeof sleep1, deadline: number, now: () => number) {
  const jobs = await db.query<{ id: string; item_id: string; op: string; v: string }>(
    `select id, item_id, op, created_at::text as v from discord_queue where attempts < ${MAX_ATTEMPTS} order by id limit $1`, [n]);
  let done = 0, failed = 0;
  if (!jobs.length) return { done, failed };
  const ctx = {
    channels,
    personThreads: new Map((await db.query(`select person_id, thread_id from person_threads`)).map((r) => [r.person_id, r.thread_id] as [string, string])),
    tags: new Map((await db.query(`select * from tags`)).map((r) => { const t = fromSql('tags', r); return [t.id, t]; })),
  };
  const slow = slowed(api, sleep);
  const forums = new Map<string, ReturnType<DiscordApi['forumTags']>>();
  const forumTags = (c: string) => forums.get(c) ?? forums.set(c, slow.forumTags(c)).get(c)!;

  for (const j of jobs) {
    if (now() >= deadline) break;
    try {
      const [row] = await db.query(`select * from items where id = $1`, [j.item_id]);
      const it = row && fromSql('items', row);
      const [post] = await db.query<Post>(`select * from discord_posts where item_id = $1`, [j.item_id]);
      const r = j.op === 'upsert' && it && live(it) ? route(it, ctx) : null;
      if (r) await upsert(db, slow, it, r, post, forumTags);
      // gone or archived: archive the thread; still there but secret, toggled off or unroutable: delete it (R18)
      else if (post) await remove(db, slow, post, !it || !!it.deletedAt || it.archived);
      // a write during this job re-armed it (new created_at): keep it for the next drain
      await db.query(`delete from discord_queue where id = $1 and created_at::text = $2`, [j.id, j.v]);
      done++;
    } catch (e: any) {
      await db.query(`update discord_queue set attempts = attempts + 1, last_error = $2 where id = $1`, [j.id, String(e?.message || e).slice(0, 500)]);
      failed++;
    }
  }
  return { done, failed };
}

/**
 * Takes our post down: a message is always deleted; a thread is archived when archive is set (item deleted or archived),
 * else deleted (moved, secret or toggled off), so its title is not left readable. The author's own posts are never touched.
 */
async function remove(db: Q, api: DiscordApi, post: Post, archive: boolean) {
  if (!post.managed) return; // its row stays, so a toggle-on never makes a second post
  if (!post.message_id && archive) {
    await api.archiveThread(post.thread_id);
    return void (await db.query(`update discord_posts set posted_hash = null where item_id = $1`, [post.item_id])); // a restore re-opens it
  }
  await (post.message_id ? api.deleteMessage(post.thread_id, post.message_id) : api.deleteThread(post.thread_id));
  await db.query(`delete from discord_posts where item_id = $1`, [post.item_id]);
}

export async function upsert(db: Q, api: DiscordApi, it: Item, r: Route, post: Post | undefined, forumTags: DiscordApi['forumTags']) {
  const save = (threadId: string, messageId: string | null, h: string, managed = true) => db.query(
    `insert into discord_posts (item_id, channel_id, thread_id, message_id, managed, posted_hash, synced_at) values ($1, $2, $3, $4, $5, $6, now())
     on conflict (item_id) do update set channel_id = $2, thread_id = $3, message_id = $4, managed = $5, posted_hash = $6, synced_at = now()`,
    [it.id, r.channelId, threadId, messageId, managed, h]);

  if (post && !post.managed) {
    // the author's own post: the bot can only append, and only a status change is worth a message (spec §6.8)
    if (post.channel_id !== r.channelId || !it.status) return;
    const h = hash(it.status);
    if (h === post.posted_hash) return;
    await api.sendMessage(post.thread_id, `Trạng thái: ${it.status}`);
    return void (await save(post.thread_id, post.message_id, h, false));
  }

  // forum tag ids by name; missing ones (a forum has at most 20) and those past the 5 a post can carry go into the body
  const ids = new Map((r.kind === 'forumPost' ? await forumTags(r.channelId) : []).map((t) => [fold(t.name), t.id]));
  const tags: string[] = [], extra: string[] = [];
  for (const name of r.tagNames) { const id = ids.get(fold(name)); if (id && tags.length < 5) tags.push(id); else extra.push(name); }
  const name = titleOf(it).slice(0, 100);
  const content = [titleOf(it), it.url, extra.length ? `Tags: ${extra.join(', ')}` : ''].filter(Boolean).join('\n').slice(0, 2000);
  let thread = r.threadId;
  if (r.kind === 'sitePost') thread = (await db.query(`select thread_id from site_posts where site_id = $1 and channel_id = $2`, [it.siteId, r.channelId]))[0]?.thread_id;
  let h = hash([r.channelId, thread, name, content, tags]);

  const moved = post && (post.channel_id !== r.channelId || (r.kind === 'forumPost' ? !!post.message_id : post.thread_id !== thread));
  if (post && moved) { await remove(db, api, post, false); post = undefined; }
  if (post?.posted_hash === h) return;
  if (post && r.kind === 'forumPost') {
    await api.editThread(post.thread_id, { name, tags, archived: false });
    await api.editMessage(post.thread_id, post.thread_id, content); // starter message id = thread id
    return void (await save(post.thread_id, null, h));
  }
  if (post) {
    await api.editMessage(post.thread_id, post.message_id!, content);
    return void (await save(post.thread_id, post.message_id, h));
  }
  if (r.kind === 'forumPost') return void (await save(await api.createForumPost(r.channelId, { name, content, tags }), null, h));
  if (!thread) {
    // ponytail: a site with no post in this channel gets one here, titled by the site name (scripts/discord-backfill.ts does the rest)
    const [s] = await db.query(`select name from sites where id = $1`, [it.siteId]);
    thread = await api.createForumPost(r.channelId, { name: (s?.name ?? it.siteId).slice(0, 100), content: s?.name ?? it.siteId, tags: [] });
    await db.query(`insert into site_posts (site_id, channel_id, thread_id) values ($1, $2, $3) on conflict (site_id, channel_id) do update set thread_id = $3`,
      [it.siteId, r.channelId, thread]);
    h = hash([r.channelId, thread, name, content, tags]);
  }
  await save(thread!, await api.sendMessage(thread!, content), h);
}
