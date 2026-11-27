import { describe, expect, it } from 'vitest';
import { discordApi, route, type DiscordApi } from '../lib/discord';
import { drain } from '../lib/discord-queue';
import { applyAndPull, type Change } from '../lib/sync-server';
import type { Item, Tag } from '../lib/types';
import { testDb } from './helpers';

// made-up ids throughout; the real Discord API is never called
const T0 = '2026-11-26T10:00:00.000Z';
const at = (min: number) => new Date(Date.parse(T0) + min * 60_000).toISOString();
const CH = { '⭐phim-việt-đỉnk-kout': 'c-viet', '🍿blockbuster-boulevard': 'c-bb', 'pỏn-corn': 'c-porn', '🔍sites': 'c-sites', '🔞sites-nsfw': 'c-sites18' };
const item = (id: string, o: Partial<Item> = {}): Item => ({
  id, type: 'watch', kind: 'film', title: 'Phim ' + id, url: null, urlCanon: null, code: null, people: [], tags: [],
  siteId: null, collectionId: null, status: 'Sẽ xem', progress: null, note: null, nsfw: false, secret: false, inbox: '',
  archived: false, fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0, postToDiscord: true, sources: [],
  addedAt: T0, updatedAt: T0, deletedAt: null, seq: 0, ...o,
});
const tag = (id: string, name: string, grp: string): Tag => ({ id, name, grp, aliases: [], mergedInto: null, updatedAt: T0, deletedAt: null, seq: 0 });
const TAGS = [tag('t_viet', 'việt', 'vùng'), tag('t_drama', 'drama', 'thể loại'), tag('t_noir', 'noir', 'thể loại'), tag('t_milf', 'milf', 'gu')];

type Db = Awaited<ReturnType<typeof testDb>>;
const push = (db: Db, rows: Item[]) => applyAndPull(db, { cursor: 0, changes: rows.map((row): Change => ({ table: 'items', row })) });
async function setup() {
  const db = await testDb();
  await applyAndPull(db, { cursor: 0, changes: TAGS.map((row): Change => ({ table: 'tags', row })) });
  return db;
}

function fake(fail = false) {
  const calls: [string, ...unknown[]][] = [];
  let n = 0, tagFetches = 0;
  const rec = <T>(name: string, ret: T) => async (...a: unknown[]) => {
    calls.push([name, ...a]);
    if (fail) throw new Error('boom');
    return ret;
  };
  const api: DiscordApi = {
    createForumPost: async (...a) => { calls.push(['createForumPost', ...a]); if (fail) throw new Error('boom'); return 'th' + ++n; },
    sendMessage: async (...a) => { calls.push(['sendMessage', ...a]); if (fail) throw new Error('boom'); return 'm' + ++n; },
    editThread: rec('editThread', undefined), editMessage: rec('editMessage', undefined),
    deleteMessage: rec('deleteMessage', undefined), archiveThread: rec('archiveThread', undefined),
    deleteThread: rec('deleteThread', undefined),
    forumTags: async (channelId) => (tagFetches++, channelId) === 'c-viet' ? [{ id: 'f-se', name: 'Sẽ xem' }, { id: 'f-da', name: 'Đã xem' }, { id: 'f-drama', name: 'Drama' }] : [],
  };
  let sleeps = 0;
  const run = (db: Db, k = 10, ok = true) => drain(lock(db, ok), k, api, CH, async () => void sleeps++);
  return { api, calls, run, names: () => calls.map((c) => c[0]), requests: () => calls.length + tagFetches, sleeps: () => sleeps };
}
// PGlite is one connection: a query on db inside its own transaction deadlocks, so the drain lock runs here as a plain
// statement (the real advisory lock SQL, auto-released) or, for ok=false, as a lock held by another drain
const lock = (db: Db, ok: boolean): Db => ({ ...db, transaction: (fn) => fn({ query: ok ? db.query : async () => [{ ok: false }] as any }) });
const queue = (db: Db) => db.query(`select item_id, op, attempts, last_error from discord_queue order by id`);

describe('route', () => {
  const ctx = { channels: CH, personThreads: new Map([['p_jane', 'th-jane']]), tags: new Map(TAGS.map((t) => [t.id, t])) };
  it('follows the §6.8 table', () => {
    expect(route(item('a', { tags: ['t_viet', 't_drama'] }), ctx)).toEqual({ kind: 'forumPost', channelId: 'c-viet', tagNames: ['Sẽ xem', 'drama'] });
    expect(route(item('a', { sources: [{ origin: 'discord', group: '⭐phim-việt-đỉnk-kout', raw: 'x' }] }), ctx)?.channelId).toBe('c-viet');
    expect(route(item('a', { status: null }), ctx)).toEqual({ kind: 'forumPost', channelId: 'c-bb', tagNames: [] });
    expect(route(item('a', { kind: 'video', nsfw: true, people: ['p_jane'] }), ctx)).toEqual({ kind: 'threadMessage', channelId: 'c-porn', threadId: 'th-jane', tagNames: [] });
    expect(route(item('a', { kind: 'video', nsfw: true, tags: ['t_milf', 't_drama'] }), ctx)).toEqual({ kind: 'forumPost', channelId: 'c-porn', tagNames: ['milf'] });
    expect(route(item('a', { type: 'source', kind: 'video', siteId: 's_x' }), ctx)).toEqual({ kind: 'sitePost', channelId: 'c-sites', tagNames: [] });
    expect(route(item('a', { type: 'source', kind: 'video', nsfw: true, siteId: 's_x' }), ctx)?.channelId).toBe('c-sites18');
    expect(route(item('a', { kind: 'video' }), ctx)).toBeNull(); // SFW non-film watch item has no target
  });
});

describe('discord queue', () => {
  it('a Vietnamese SFW film posts to ⭐phim-việt-đỉnk-kout with the status tag; title and status edits update the same post', async () => {
    const db = await setup();
    const f = fake();
    await push(db, [item('a', { tags: ['t_viet', 't_drama'] })]);
    expect(await queue(db)).toEqual([{ item_id: 'a', op: 'upsert', attempts: 0, last_error: null }]);
    expect(await f.run(db)).toEqual({ done: 1, failed: 0 });
    expect(f.calls[0]).toEqual(['createForumPost', 'c-viet', { name: 'Phim a', content: 'Phim a', tags: ['f-se', 'f-drama'] }]);
    expect(await db.query(`select channel_id, thread_id, managed from discord_posts where item_id = 'a'`)).toEqual([{ channel_id: 'c-viet', thread_id: 'th1', managed: true }]);
    expect(await queue(db)).toEqual([]);

    await push(db, [item('a', { tags: ['t_viet', 't_drama'], title: 'Mới', status: 'Đã xem', updatedAt: at(1) })]);
    await f.run(db);
    expect(f.names()).toEqual(['createForumPost', 'editThread', 'editMessage']);
    expect(f.calls).toContainEqual(['editThread', 'th1', { name: 'Mới', tags: ['f-da', 'f-drama'], archived: false }]);
    expect(f.sleeps()).toBe(f.requests()); // 1 request per second: a pause before every request
  });

  it('an unchanged hash makes no call', async () => {
    const db = await setup();
    const f = fake();
    await push(db, [item('a')]);
    await f.run(db);
    f.calls.length = 0;
    await push(db, [item('a', { updatedAt: at(1) })]);
    expect(await f.run(db)).toEqual({ done: 1, failed: 0 });
    expect(f.calls).toEqual([]);
  });

  it('a secret item never gets a queue row; flipping a posted item to secret queues a delete', async () => {
    const db = await setup();
    await push(db, [item('s', { secret: true }), item('off', { postToDiscord: false })]);
    expect(await queue(db)).toEqual([]);
    const f = fake();
    await push(db, [item('a')]);
    await f.run(db);
    await push(db, [item('a', { secret: true, updatedAt: at(1) })]);
    expect(await queue(db)).toEqual([{ item_id: 'a', op: 'delete', attempts: 0, last_error: null }]);
    await f.run(db);
    expect(f.calls.at(-1)).toEqual(['deleteThread', 'th1']);
    expect(await db.query(`select * from discord_posts`)).toEqual([]);
    await push(db, [item('a', { updatedAt: at(2) })]); // flipped back: a fresh post, never the old thread
    await f.run(db);
    expect(f.calls.at(-1)).toEqual(['createForumPost', 'c-bb', expect.anything()]);
  });

  it('an nsfw video for a person with a thread becomes a message in that thread', async () => {
    const db = await setup();
    await db.query(`insert into person_threads (person_id, thread_id) values ('p_jane', 'th-jane')`);
    const f = fake();
    await push(db, [item('v', { kind: 'video', nsfw: true, people: ['p_jane'], url: 'https://pub.test/v/1', status: null })]);
    await f.run(db);
    expect(f.calls).toEqual([['sendMessage', 'th-jane', 'Phim v\nhttps://pub.test/v/1']]);
  });

  it('an unmanaged film gets a "Trạng thái: Đã xem" message and no edit', async () => {
    const db = await setup();
    await push(db, [item('imp', { postToDiscord: false })]);
    await db.query(`insert into discord_posts (item_id, channel_id, thread_id, managed) values ('imp', 'c-bb', 'th-old', false)`);
    const f = fake();
    await push(db, [item('imp', { status: 'Đã xem', title: 'Renamed', updatedAt: at(1) })]);
    await f.run(db);
    expect(f.calls).toEqual([['sendMessage', 'th-old', 'Trạng thái: Đã xem']]);
    await push(db, [item('imp', { status: 'Đã xem', title: 'Renamed again', updatedAt: at(2) })]);
    await f.run(db);
    expect(f.calls).toHaveLength(1); // title edits never touch an unmanaged post
  });

  it('a drain that finds the lock taken does nothing and leaves the jobs queued', async () => {
    const db = await setup();
    const f = fake();
    await push(db, [item('a')]);
    expect(await f.run(db, 10, false)).toEqual({ done: 0, failed: 0 });
    expect(f.calls).toEqual([]);
    expect(await queue(db)).toHaveLength(1);
  });

  it('stops starting jobs at the deadline and leaves the rest queued', async () => {
    const db = await setup();
    const f = fake();
    await push(db, [item('a'), item('b'), item('c')]);
    let t = 0; // each started job's checks advance the fake clock by 10
    const now = () => (t += 10) - 10;
    expect(await drain(lock(db, true), 10, f.api, CH, async () => {}, 20, now)).toEqual({ done: 2, failed: 0 }); // checks at 0, 10 pass; 20 stops
    expect((await queue(db)).map((q) => q.item_id)).toEqual(['c']);
    expect(f.calls.filter((c) => c[0] === 'createForumPost')).toHaveLength(2);
  });

  it('a 5th failure keeps the row with last_error and stops retrying', async () => {
    const db = await setup();
    const f = fake(true);
    await push(db, [item('a')]);
    for (let i = 0; i < 5; i++) expect(await f.run(db)).toEqual({ done: 0, failed: 1 });
    expect(await queue(db)).toEqual([{ item_id: 'a', op: 'upsert', attempts: 5, last_error: 'boom' }]);
    expect(await f.run(db)).toEqual({ done: 0, failed: 0 });
  });

  it('tags missing from the forum, or past the 5 a post can carry, go into the message body', async () => {
    const db = await setup();
    const f = fake();
    await push(db, [item('a', { tags: ['t_viet', 't_drama', 't_noir'], url: 'https://pub.test/f' })]);
    await f.run(db);
    expect(f.calls[0]).toEqual(['createForumPost', 'c-viet', { name: 'Phim a', content: 'Phim a\nhttps://pub.test/f\nTags: noir', tags: ['f-se', 'f-drama'] }]);
  });

  it('a channel move deletes the old post then creates the new one; archive archives the thread', async () => {
    const db = await setup();
    const f = fake();
    await push(db, [item('a')]);
    await f.run(db);
    await push(db, [item('a', { kind: 'video', nsfw: true, updatedAt: at(1) })]);
    await f.run(db);
    expect(f.names()).toEqual(['createForumPost', 'deleteThread', 'createForumPost']);
    expect(f.calls[2][1]).toBe('c-porn');
    await push(db, [item('a', { kind: 'video', nsfw: true, archived: true, updatedAt: at(2) })]);
    await f.run(db);
    expect(f.calls.at(-1)).toEqual(['archiveThread', 'th2']);
  });
});

describe('discordApi', () => {
  // fake fetch: every request answers 404, as for a thread or message deleted by hand
  const api = discordApi('tok', (async () => new Response('{"message":"Unknown Message"}', { status: 404 })) as typeof fetch);
  it('a DELETE answered 404 counts as done; other 404s still throw', async () => {
    await expect(api.deleteMessage('th1', 'm1')).resolves.toBeUndefined();
    await expect(api.deleteThread('th1')).resolves.toBeUndefined();
    await expect(api.editMessage('th1', 'm1', 'x')).rejects.toThrow(/404/);
  });
  it('a request Discord never answers aborts after 2.5 s', async () => {
    // fake fetch that hangs until its signal aborts
    const hang = ((_u: string, init: RequestInit) => new Promise((_, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason)))) as typeof fetch;
    const t = Date.now();
    await expect(discordApi('tok', hang).deleteThread('th1')).rejects.toThrow();
    expect(Date.now() - t).toBeGreaterThanOrEqual(2400);
  }, 6000);
});
