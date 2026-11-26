import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDB } from './d1.mjs';
import { makeDiscord } from '../src/discord.js';
import { runSync } from '../src/sync.js';
import { ensureCollection, upsertThreadStmt, getThreads } from '../src/db.js';

const env = { GUILD_ID: 'g', FORUM_ID: 'f' };
const msg = (id, content, type = 0) => ({
  id: String(id), type, content, timestamp: `2026-01-01T00:00:${String(id).padStart(2, '0')}Z`,
  author: { username: 'u', global_name: id % 2 ? 'Gal' : null },
});

// Fake Discord: threads = [{id, name, parent_id, last_message_id}], msgs = {threadId: [message]}.
function fakeFetch(threads, msgs, { status429 = false } = {}) {
  const calls = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', auth: init.headers?.Authorization });
    const u = new URL(url);
    if (u.pathname.endsWith('/threads/active')) return json({ threads });
    let m = u.pathname.match(/channels\/(\w+)\/messages$/);
    if (m) {
      if (status429) return json({ retry_after: 1 }, 429);
      const after = BigInt(u.searchParams.get('after'));
      const page = (msgs[m[1]] ?? [])
        .filter((x) => BigInt(x.id) > after)
        .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
        .slice(0, Number(u.searchParams.get('limit')));
      return json(page.reverse()); // newest first, like Discord
    }
    if (u.pathname.includes('/reactions/')) return new Response(null, { status: 204 });
    return json({}, 404);
  };
  return { fetch, calls };
}

const quotes = async (db) =>
  (await db.prepare('SELECT q.*, c.name AS coll FROM quotes q JOIN collections c ON c.id = q.collection_id ORDER BY q.id').all()).results;

test('imports a new thread into a new collection', async () => {
  const db = makeDB();
  const { fetch, calls } = fakeFetch(
    [{ id: 't1', name: 'Caption biển', parent_id: 'f', last_message_id: '2' }, { id: 'x', name: 'other', parent_id: 'zz', last_message_id: '9' }],
    { t1: [msg(1, 'Một'), msg(2, 'Hai')] },
  );
  const r = await runSync(env, makeDiscord('tok', { fetch }), db);
  assert.deepEqual(r, { added: 2, reacted: 2, more: false });
  const qs = await quotes(db);
  assert.deepEqual(qs.map((q) => [q.text, q.coll, q.reacted, q.channel_id]), [['Một', 'Caption biển', 1, 't1'], ['Hai', 'Caption biển', 1, 't1']]);
  assert.deepEqual(qs.map((q) => q.author), ['Gal', 'u']);
  assert.equal((await getThreads(db)).get('t1').cursor, '2');
  assert.ok(calls.every((c) => c.auth === 'Bot tok' && c.url.startsWith('https://discord.com/api/v10/')));
  assert.ok(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/channels/t1/messages/1/reactions/%E2%9C%85/@me')));
  assert.ok(!calls.some((c) => c.url.includes('/channels/x/')));
});

test('reuses collection with the same name', async () => {
  const db = makeDB();
  const c = await ensureCollection(db, 'Ngẫm');
  const before = (await db.prepare('SELECT COUNT(*) AS n FROM collections').first()).n;
  const { fetch } = fakeFetch([{ id: 't1', name: 'Ngẫm', parent_id: 'f', last_message_id: '1' }], { t1: [msg(1, 'a')] });
  await runSync(env, makeDiscord('tok', { fetch }), db);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM collections').first()).n, before);
  assert.equal((await quotes(db))[0].collection_id, c);
});

test('skips threads with nothing new', async () => {
  const db = makeDB();
  const c = await ensureCollection(db, 'A');
  await db.batch([upsertThreadStmt(db, { thread_id: 't1', name: 'A', collection_id: c, cursor: '5' })]);
  const { fetch, calls } = fakeFetch([{ id: 't1', name: 'A', parent_id: 'f', last_message_id: '5' }], { t1: [msg(5, 'x')] });
  const r = await runSync(env, makeDiscord('tok', { fetch }), db);
  assert.deepEqual(r, { added: 0, reacted: 0, more: false });
  assert.equal(calls.filter((c) => c.url.includes('/messages')).length, 0);
});

test('routes merged/dropped thread by stored map', async () => {
  const db = makeDB();
  const inbox = await ensureCollection(db, 'Inbox');
  await db.batch([upsertThreadStmt(db, { thread_id: 'X', name: 'Old', collection_id: inbox, cursor: '1' })]);
  const { fetch } = fakeFetch([{ id: 'X', name: 'Old', parent_id: 'f', last_message_id: '2' }], { X: [msg(1, 'old'), msg(2, 'new')] });
  await runSync(env, makeDiscord('tok', { fetch }), db);
  const qs = await quotes(db);
  assert.deepEqual(qs.map((q) => [q.text, q.coll]), [['new', 'Inbox']]);
});

test('skips empty messages but advances cursor', async () => {
  const db = makeDB();
  const { fetch } = fakeFetch([{ id: 't1', name: 'A', parent_id: 'f', last_message_id: '2' }], { t1: [msg(1, '#a #b'), msg(2, 'joined', 7)] });
  const r = await runSync(env, makeDiscord('tok', { fetch }), db);
  assert.equal(r.added, 0);
  assert.equal((await quotes(db)).length, 0);
  assert.equal((await getThreads(db)).get('t1').cursor, '2');
});

test('strips trailing tags', async () => {
  const db = makeDB();
  const { fetch } = fakeFetch([{ id: 't1', name: 'A', parent_id: 'f', last_message_id: '1' }], { t1: [msg(1, 'Câu hay #tết')] });
  await runSync(env, makeDiscord('tok', { fetch }), db);
  const [q] = await quotes(db);
  assert.equal(q.text, 'Câu hay');
  assert.deepEqual(JSON.parse(q.tags), ['tết']);
});

test('resumes after budget stop', async () => {
  const db = makeDB();
  const all = Array.from({ length: 250 }, (_, i) => msg(1000 + i, `q${i}`));
  const threads = [{ id: 't1', name: 'Big', parent_id: 'f', last_message_id: '1249' }];
  const r1 = await runSync(env, makeDiscord('tok', { fetch: fakeFetch(threads, { t1: all }).fetch, limit: 3 }), db);
  assert.equal(r1.more, true);
  assert.equal(r1.added, 200);
  assert.equal((await quotes(db)).length, 200);
  const r2 = await runSync(env, makeDiscord('tok', { fetch: fakeFetch(threads, { t1: all }).fetch, limit: 3 }), db);
  assert.equal(r2.added, 50);
  const qs = await quotes(db);
  assert.equal(qs.length, 250);
  assert.equal(new Set(qs.map((q) => q.text)).size, 250);
  assert.equal((await getThreads(db)).get('t1').cursor, '1249');
});

test('429 stops the run', async () => {
  const db = makeDB();
  const { fetch } = fakeFetch([{ id: 't1', name: 'A', parent_id: 'f', last_message_id: '1' }], { t1: [msg(1, 'a')] }, { status429: true });
  const r = await runSync(env, makeDiscord('tok', { fetch }), db);
  assert.equal(r.more, true);
  assert.equal(r.added, 0);
});

test('defer: answers before reactions, reactions finish in the background', async () => {
  const db = makeDB();
  const { fetch } = fakeFetch([{ id: 't1', name: 'A', parent_id: 'f', last_message_id: '2' }], { t1: [msg(1, 'Một'), msg(2, 'Hai')] });
  let bg;
  const r = await runSync(env, makeDiscord('tok', { fetch }), db, { defer: (p) => { bg = p; } });
  assert.deepEqual(r, { added: 2, reacted: 0, more: false });
  assert.equal(await bg, 2);
  assert.deepEqual((await quotes(db)).map((q) => q.reacted), [1, 1]);
});
