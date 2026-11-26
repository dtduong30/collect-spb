import test from 'node:test';
import assert from 'node:assert/strict';
import { toSql } from '../scripts/import.mjs';
import { makeDB } from './d1.mjs';

const msg = (id, content, extra = {}) => ({ id, at: `2024-01-0${id}T00:00:00.000Z`, author: 'A', content, ...extra });
const data = {
  threads: [
    { id: 't1', name: 'Keep', messages: [msg('1', "it's fine #x"), msg('2', '', { files: ['a.png'] })] },
    { id: 't2', name: 'Merge', messages: [msg('3', 'line1; drop\nline2'), msg('4', 'second')] },
    { id: 't3', name: 'Gone', messages: [msg('5', 'dropped')] },
  ],
};
const mapping = { Keep: 'keep', Merge: { to: 'Ngẫm' }, Gone: 'drop' };

async function load(sql) {
  const db = makeDB();
  await db.batch(sql.split('\n').filter(Boolean).map((s) => db.prepare(s)));
  const rows = async (q) => (await db.prepare(q).all()).results;
  return { db, rows };
}

test('toSql imports collections, threads, quotes', async () => {
  const { rows } = await load(toSql(data, mapping));
  const q = await rows('SELECT q.id, q.text, q.tags, q.reacted, q.channel_id, q.source_at, c.name cn FROM quotes q JOIN collections c ON c.id = q.collection_id ORDER BY q.id');
  assert.deepEqual(q.map((r) => [r.id, r.cn, r.reacted, r.channel_id]), [['1', 'Keep', 0, 't1'], ['3', 'Ngẫm', 0, 't2'], ['4', 'Ngẫm', 0, 't2']]);
  assert.equal(q[0].text, "it's fine");
  assert.equal(q[0].tags, '["x"]');
  assert.equal(q[0].source_at, '2024-01-01T00:00:00.000Z');
  assert.equal(q[1].text, 'line1; drop\nline2');
  const t = await rows('SELECT t.thread_id, t.cursor, c.name cn FROM threads t JOIN collections c ON c.id = t.collection_id ORDER BY t.thread_id');
  assert.deepEqual(t.map((r) => [r.thread_id, r.cursor, r.cn]), [['t1', '2', 'Keep'], ['t2', '4', 'Ngẫm'], ['t3', '5', 'Inbox']]);
});

test('missing mapping entry throws naming the thread', () => {
  assert.throws(() => toSql(data, { Keep: 'keep' }), /Merge/);
});
