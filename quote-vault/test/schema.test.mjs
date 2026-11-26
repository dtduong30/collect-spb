import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDB } from './d1.mjs';

test('migration seeds Inbox', async () => {
  const db = makeDB();
  const { results } = await db.prepare('SELECT name FROM collections').all();
  assert.deepEqual(results, [{ name: 'Inbox' }]);
});

test('collection names are unique', async () => {
  const db = makeDB();
  const ins = () => db.prepare('INSERT INTO collections (name) VALUES (?)').bind('A').run();
  await ins();
  await assert.rejects(ins);
});
