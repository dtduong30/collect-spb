import { describe, expect, it } from 'vitest';
import type { DiscordApi } from '../lib/discord';
import { applyAndPull, type Change } from '../lib/sync-server';
import type { Item, Site } from '../lib/types';
import { backfill } from '../scripts/discord-backfill';
import { testDb } from './helpers';

// made-up sites, links and ids; the real Discord API is never called
const T0 = '2026-11-26T10:00:00.000Z';
const CH = { '🔍sites': 'c-sites', '🔞sites-nsfw': 'c-sites18' };
const site = (id: string, o: Partial<Site> = {}): Site => ({ id, name: 'Site ' + id, domains: [id + '.test'], folder: false, nsfw: false, aliases: [], mergedInto: null, updatedAt: T0, deletedAt: null, seq: 0, ...o });
const item = (id: string, siteId: string, o: Partial<Item> = {}): Item => ({
  id, type: 'source', kind: 'video', title: 'Link ' + id, url: `https://${siteId}.test/${id}`, urlCanon: null, code: null, people: [], tags: [],
  siteId, collectionId: null, status: null, progress: null, note: null, nsfw: false, secret: false, inbox: '',
  archived: false, fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0, postToDiscord: false, sources: [],
  addedAt: T0, updatedAt: T0, deletedAt: null, seq: 0, ...o,
});

async function setup() {
  const db = await testDb();
  const changes: Change[] = [
    ...[site('s_a'), site('s_b', { nsfw: true }), site('s_c'), site('s_d', { deletedAt: T0 }), site('s_e')].map((row): Change => ({ table: 'sites', row })),
    ...[item('a1', 's_a'), item('a2', 's_a'), item('a3', 's_a', { archived: true }), item('b1', 's_b', { nsfw: true }),
      item('c1', 's_c', { secret: true }), item('d1', 's_d'),
      item('w1', 's_a', { type: 'watch', kind: 'film' }), // not a source: route() sends it to a film forum, never a site post
      item('a4', 's_a', { nsfw: true })].map((row): Change => ({ table: 'items', row })),
  ];
  await applyAndPull(db, { cursor: 0, changes });
  return db;
}

function fake() {
  const calls: [string, ...unknown[]][] = [];
  let n = 0, sleeps = 0;
  const rec = (name: string) => async (...a: unknown[]) => void calls.push([name, ...a]);
  const api: DiscordApi = {
    createForumPost: async (...a) => { calls.push(['createForumPost', ...a]); return 'th' + ++n; },
    sendMessage: async (...a) => { calls.push(['sendMessage', ...a]); return 'm' + ++n; },
    editThread: rec('editThread'), editMessage: rec('editMessage'), deleteMessage: rec('deleteMessage'),
    archiveThread: rec('archiveThread'), deleteThread: rec('deleteThread'), forumTags: async () => [],
  };
  return { api, calls, opts: { channels: CH, sleep: async () => void sleeps++ }, sleeps: () => sleeps };
}
type Db = Awaited<ReturnType<typeof testDb>>;
// PGlite is one connection, so the drain lock runs as a plain statement (as in discord.test.ts), or as taken by a drain (ok=false)
const lock = (db: Db, ok = true): Db => ({ ...db, transaction: (fn) => fn({ query: ok ? db.query : async () => [{ ok: false }] as any }) });

// one post per (site, channel): s_a has sfw and nsfw sources (R23)
const PLAN = [{ siteId: 's_a', channel: '🔍sites', links: 2 }, { siteId: 's_a', channel: '🔞sites-nsfw', links: 1 }, { siteId: 's_b', channel: '🔞sites-nsfw', links: 1 }];

describe('discord backfill', () => {
  it('dry run lists one entry per site and channel with live source items and creates nothing', async () => {
    const db = await setup();
    const f = fake();
    expect(await backfill(db, f.api, { apply: false, ...f.opts })).toEqual({ planned: PLAN, created: 0 });
    expect(await backfill(db, null, { apply: false })).toEqual({ planned: PLAN, created: 0 }); // no Discord env needed
    expect(f.calls).toEqual([]);
    expect(await db.query(`select * from site_posts`)).toEqual([]);
  });

  it('apply creates one post per site and channel with its links as messages; a second apply creates nothing', async () => {
    const db = await setup();
    const f = fake();
    const [{ max }] = await db.query(`select max(seq)::int as max from items`);
    expect(await backfill(lock(db), f.api, { apply: true, ...f.opts })).toEqual({ planned: PLAN, created: 7 });
    expect(f.calls).toEqual([
      ['createForumPost', 'c-sites', { name: 'Site s_a', content: 'Site s_a', tags: [] }],
      ['sendMessage', 'th1', 'Link a1\nhttps://s_a.test/a1'],
      ['sendMessage', 'th1', 'Link a2\nhttps://s_a.test/a2'],
      ['createForumPost', 'c-sites18', { name: 'Site s_a', content: 'Site s_a', tags: [] }],
      ['sendMessage', 'th4', 'Link a4\nhttps://s_a.test/a4'],
      ['createForumPost', 'c-sites18', { name: 'Site s_b', content: 'Site s_b', tags: [] }],
      ['sendMessage', 'th6', 'Link b1\nhttps://s_b.test/b1'],
    ]);
    expect(f.sleeps()).toBe(7); // 1 request per second
    expect(await db.query(`select site_id, channel_id, thread_id from site_posts order by site_id, channel_id`)).toEqual([
      { site_id: 's_a', channel_id: 'c-sites', thread_id: 'th1' }, { site_id: 's_a', channel_id: 'c-sites18', thread_id: 'th4' },
      { site_id: 's_b', channel_id: 'c-sites18', thread_id: 'th6' }]);
    expect(await db.query(`select item_id, thread_id, message_id, managed from discord_posts order by item_id`)).toEqual([
      { item_id: 'a1', thread_id: 'th1', message_id: 'm2', managed: true },
      { item_id: 'a2', thread_id: 'th1', message_id: 'm3', managed: true },
      { item_id: 'a4', thread_id: 'th4', message_id: 'm5', managed: true },
      { item_id: 'b1', thread_id: 'th6', message_id: 'm7', managed: true },
    ]);
    // R21: posted items are now queue-governed and devices pull the change; updated_at is untouched
    expect(await db.query(`select id, post_to_discord, seq > $2 as bumped, updated_at = $1 as same from items where id in ('a1', 'w1') order by id`, [T0, max]))
      .toEqual([{ id: 'a1', post_to_discord: true, bumped: true, same: true }, { id: 'w1', post_to_discord: false, bumped: false, same: true }]);
    f.calls.length = 0;
    expect(await backfill(lock(db), f.api, { apply: true, ...f.opts })).toEqual({ planned: PLAN, created: 0 });
    expect(f.calls).toEqual([]);
  });

  it('an interrupted run resumes: an existing site post and posted messages are skipped', async () => {
    const db = await setup();
    await db.query(`insert into site_posts (site_id, channel_id, thread_id) values ('s_a', 'c-sites', 'th-old')`);
    await db.query(`insert into discord_posts (item_id, channel_id, thread_id, message_id, managed) values ('a1', 'c-sites', 'th-old', 'm-old', true)`);
    // a cut-off run flags an item before posting it: a2 flagged but never posted is posted on resume
    await db.query(`update items set post_to_discord = true where id in ('a1', 'a2')`);
    const f = fake();
    expect((await backfill(lock(db), f.api, { apply: true, ...f.opts })).created).toBe(5);
    expect(f.calls.map((c) => c.slice(0, 2))).toEqual([
      ['sendMessage', 'th-old'], ['createForumPost', 'c-sites18'], ['sendMessage', 'th2'], ['createForumPost', 'c-sites18'], ['sendMessage', 'th4']]);
  });

  it('an item made secret after the scan, before its post, is not posted and gets no flag (F1)', async () => {
    const db = await setup();
    const f = fake();
    const send = f.api.sendMessage;
    let flipped = false;
    f.api.sendMessage = async (...a) => {
      // while a1 is being posted, a device marks a2 secret
      if (!flipped) { flipped = true; await applyAndPull(db, { cursor: 0, changes: [{ table: 'items', row: item('a2', 's_a', { secret: true, updatedAt: '2026-11-26T11:00:00.000Z' }) }] }); }
      return send(...a);
    };
    expect((await backfill(lock(db), f.api, { apply: true, ...f.opts })).created).toBe(6);
    expect(f.calls.filter((c) => String(c[2]).includes('a2'))).toEqual([]);
    expect(await db.query(`select item_id from discord_posts order by item_id`)).toEqual([{ item_id: 'a1' }, { item_id: 'a4' }, { item_id: 'b1' }]);
    expect(await db.query(`select post_to_discord from items where id = 'a2'`)).toEqual([{ post_to_discord: false }]);
    expect(await db.query(`select item_id from discord_queue`)).toEqual([]);
  });

  it('an item made secret right after its flag, while posting, gets a delete job (F1)', async () => {
    const db = await setup();
    const f = fake();
    const send = f.api.sendMessage;
    f.api.sendMessage = async (...a) => {
      if (String(a[1]).includes('a1')) await applyAndPull(db, { cursor: 0, changes: [{ table: 'items', row: item('a1', 's_a', { secret: true, updatedAt: '2026-11-26T11:00:00.000Z' }) }] });
      return send(...a);
    };
    await backfill(lock(db), f.api, { apply: true, ...f.opts });
    expect(await db.query(`select item_id, op from discord_queue`)).toEqual([{ item_id: 'a1', op: 'delete' }]);
  });

  it('a later secret flip of a backfilled item queues a delete (R21)', async () => {
    const db = await setup();
    await backfill(lock(db), fake().api, { apply: true, ...fake().opts });
    await applyAndPull(db, { cursor: 0, changes: [{ table: 'items', row: item('a1', 's_a', { secret: true, updatedAt: '2026-11-26T11:00:00.000Z' }) }] });
    expect(await db.query(`select item_id, op from discord_queue`)).toEqual([{ item_id: 'a1', op: 'delete' }]);
  });

  it('a running drain holds the lock: apply posts nothing and says why (R22)', async () => {
    const db = await setup();
    const f = fake();
    await expect(backfill(lock(db, false), f.api, { apply: true, ...f.opts })).rejects.toThrow(/drain lock/);
    expect(f.calls).toEqual([]);
  });
});
