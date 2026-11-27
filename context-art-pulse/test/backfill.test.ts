import { describe, expect, it } from 'vitest';
import type { DiscordApi } from '../lib/discord';
import { applyAndPull, type Change } from '../lib/sync-server';
import type { Item, Site } from '../lib/types';
import { backfill } from '../scripts/discord-backfill';
import { testDb } from './helpers';

// made-up sites, links and ids; the real Discord API is never called
const T0 = '2026-11-26T10:00:00.000Z';
const CH = { '🔍sites': 'c-sites', '🔞sites-nsfw': 'c-sites18' };
const site = (id: string, o: Partial<Site> = {}): Site => ({ id, name: 'Site ' + id, domains: [id + '.test'], folder: false, nsfw: false, updatedAt: T0, deletedAt: null, seq: 0, ...o });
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
      item('c1', 's_c', { secret: true }), item('d1', 's_d')].map((row): Change => ({ table: 'items', row })),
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

const PLAN = [{ siteId: 's_a', channel: '🔍sites', links: 2 }, { siteId: 's_b', channel: '🔞sites-nsfw', links: 1 }];

describe('discord backfill', () => {
  it('dry run lists one entry per non-secret site with live items and creates nothing', async () => {
    const db = await setup();
    const f = fake();
    expect(await backfill(db, f.api, { apply: false, ...f.opts })).toEqual({ planned: PLAN, created: 0 });
    expect(f.calls).toEqual([]);
    expect(await db.query(`select * from site_posts`)).toEqual([]);
  });

  it('apply creates one post per site with its links as messages; a second apply creates nothing', async () => {
    const db = await setup();
    const f = fake();
    expect(await backfill(db, f.api, { apply: true, ...f.opts })).toEqual({ planned: PLAN, created: 5 });
    expect(f.calls).toEqual([
      ['createForumPost', 'c-sites', { name: 'Site s_a', content: 'Site s_a', tags: [] }],
      ['sendMessage', 'th1', 'Link a1\nhttps://s_a.test/a1'],
      ['sendMessage', 'th1', 'Link a2\nhttps://s_a.test/a2'],
      ['createForumPost', 'c-sites18', { name: 'Site s_b', content: 'Site s_b', tags: [] }],
      ['sendMessage', 'th4', 'Link b1\nhttps://s_b.test/b1'],
    ]);
    expect(f.sleeps()).toBe(5); // 1 request per second
    expect(await db.query(`select site_id, channel_id, thread_id from site_posts order by site_id`)).toEqual([
      { site_id: 's_a', channel_id: 'c-sites', thread_id: 'th1' }, { site_id: 's_b', channel_id: 'c-sites18', thread_id: 'th4' }]);
    expect(await db.query(`select item_id, thread_id, message_id, managed from discord_posts order by item_id`)).toEqual([
      { item_id: 'a1', thread_id: 'th1', message_id: 'm2', managed: true },
      { item_id: 'a2', thread_id: 'th1', message_id: 'm3', managed: true },
      { item_id: 'b1', thread_id: 'th4', message_id: 'm5', managed: true },
    ]);
    f.calls.length = 0;
    expect(await backfill(db, f.api, { apply: true, ...f.opts })).toEqual({ planned: PLAN, created: 0 });
    expect(f.calls).toEqual([]);
  });

  it('an interrupted run resumes: an existing site post and posted messages are skipped', async () => {
    const db = await setup();
    await db.query(`insert into site_posts (site_id, channel_id, thread_id) values ('s_a', 'c-sites', 'th-old')`);
    await db.query(`insert into discord_posts (item_id, channel_id, thread_id, message_id, managed) values ('a1', 'c-sites', 'th-old', 'm-old', true)`);
    const f = fake();
    expect((await backfill(db, f.api, { apply: true, ...f.opts })).created).toBe(3);
    expect(f.calls.map((c) => c.slice(0, 2))).toEqual([['sendMessage', 'th-old'], ['createForumPost', 'c-sites18'], ['sendMessage', 'th2']]);
  });
});
