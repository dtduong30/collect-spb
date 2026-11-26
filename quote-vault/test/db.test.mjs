import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDB } from './d1.mjs';
import * as q from '../src/db.js';

test('create/list/update/delete', async () => {
  const db = makeDB();
  const c = await q.ensureCollection(db, 'Ngẫm');
  assert.equal(await q.ensureCollection(db, ' Ngẫm '), c);
  const n = await q.createQuote(db, { text: 'hi', collection_id: c, tags: ['x'] });
  const all = await q.listAll(db);
  assert.deepEqual(all.quotes.find((r) => r.id === n.id).tags, ['x']);
  assert.ok(all.collections.length >= 2);
  const u = await q.updateQuote(db, n.id, { text: 'yo', tags: ['y', 'z'] });
  assert.equal(u.text, 'yo');
  assert.deepEqual(u.tags, ['y', 'z']);
  assert.equal(await q.updateQuote(db, 'nope', { text: 'a' }), null);
  assert.equal(await q.deleteQuote(db, n.id), true);
  assert.equal(await q.deleteQuote(db, n.id), false);
});

test('splitQuote', async () => {
  const db = makeDB();
  const c = await q.ensureCollection(db, 'A');
  const n = await q.createQuote(db, { text: 'ab', collection_id: c, tags: ['t'] });
  const out = await q.splitQuote(db, n.id, ['a', 'b']);
  assert.deepEqual(out.map((r) => r.text), ['a', 'b']);
  assert.ok(out.every((r) => r.collection_id === c && r.tags[0] === 't'));
  assert.equal((await q.listAll(db)).quotes.some((r) => r.id === n.id), false);
  assert.equal(await q.splitQuote(db, 'nope', ['a']), null);
});

test('sync helpers', async () => {
  const db = makeDB();
  const c = await q.ensureCollection(db, 'A');
  const row = { id: 'd1', collection_id: c, text: 't', tags: [], author: 'u', source_at: '2020-01-01', channel_id: 'ch' };
  await db.batch([q.insertQuoteStmt(db, row), q.insertQuoteStmt(db, row),
    q.upsertThreadStmt(db, { thread_id: 'T', name: 'n', collection_id: c, cursor: '1' })]);
  await db.batch([q.upsertThreadStmt(db, { thread_id: 'T', name: 'n2', collection_id: c, cursor: '5' })]);
  assert.equal((await q.listAll(db)).quotes.length, 1);
  assert.deepEqual(await q.getThreads(db), new Map([['T', { collection_id: c, cursor: '5' }]]));
  assert.deepEqual(await q.pendingReactions(db, 10), [{ id: 'd1', channel_id: 'ch' }]);
  await db.batch([q.markReactedStmt(db, 'd1')]);
  assert.deepEqual(await q.pendingReactions(db, 10), []);
});

test('split pieces keep their order in listAll', async () => {
  const { makeDB } = await import('./d1.mjs');
  const { createQuote, splitQuote, listAll } = await import('../src/db.js');
  const db = makeDB();
  const q = await createQuote(db, { text: 'x', collection_id: 1, tags: [] });
  await splitQuote(db, q.id, ['p1', 'p2', 'p3', 'p4', 'p5']);
  assert.deepEqual((await listAll(db)).quotes.map((x) => x.text), ['p1', 'p2', 'p3', 'p4', 'p5']);
});
