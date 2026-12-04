import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { makeDB } from './d1.mjs';
import { makeCookie } from '../src/auth.js';

const mkEnv = () => ({ DB: makeDB(), QV_PASSWORD: 'pw', QV_SECRET: 's', LOGIN_DELAY_MS: 0 });
const cookie = async () => (await makeCookie('s')).split(';')[0];
async function call(env, method, path, body, c) {
  const headers = {};
  if (c) headers.Cookie = c;
  const r = await worker.fetch(
    new Request('https://x' + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }),
    env,
  );
  const text = await r.text();
  return { status: r.status, res: r, json: text ? JSON.parse(text) : null };
}

test('login', async () => {
  const env = mkEnv();
  assert.equal((await call(env, 'POST', '/api/login', { password: 'no' })).status, 401);
  const ok = await call(env, 'POST', '/api/login', { password: 'pw' });
  assert.equal(ok.status, 204);
  assert.match(ok.res.headers.get('Set-Cookie'), /^qv=/);
  assert.equal((await call(env, 'POST', '/api/login', '{bad')).status, 400);
});

test('auth required', async () => {
  const env = mkEnv();
  assert.equal((await call(env, 'GET', '/api/quotes')).status, 401);
  const c = (await cookie()) + 'x';
  assert.equal((await call(env, 'GET', '/api/quotes', undefined, c)).status, 401);
  assert.equal((await call(env, 'GET', '/api/nope', undefined, await cookie())).status, 404);
});

test('create, patch, delete', async () => {
  const env = mkEnv();
  const c = await cookie();
  const r = await call(env, 'POST', '/api/quotes', { text: ' hi ', collection_name: 'Caption biển', tags: ['#Tết'] }, c);
  assert.equal(r.status, 201);
  assert.deepEqual(r.json.tags, ['tết']);
  assert.equal(r.json.text, 'hi');
  assert.equal((await call(env, 'POST', '/api/quotes', { text: '  ' }, c)).json.error, 'text');
  assert.equal((await call(env, 'POST', '/api/quotes', { text: 'a', tags: 'x' }, c)).json.error, 'tags');
  assert.equal((await call(env, 'POST', '/api/quotes', { text: 'inbox' }, c)).status, 201);
  assert.equal((await call(env, 'PATCH', '/api/quotes/zzz', { text: 'a' }, c)).status, 404);
  const p = await call(env, 'PATCH', `/api/quotes/${r.json.id}`, { text: 'new' }, c);
  assert.equal(p.json.text, 'new');
  assert.equal((await call(env, 'DELETE', `/api/quotes/${r.json.id}`, undefined, c)).status, 204);
  assert.equal((await call(env, 'DELETE', `/api/quotes/${r.json.id}`, undefined, c)).status, 404);
});

test('split', async () => {
  const env = mkEnv();
  const c = await cookie();
  const q = (await call(env, 'POST', '/api/quotes', { text: 'ab' }, c)).json;
  const bad = await call(env, 'POST', `/api/quotes/${q.id}/split`, { pieces: ['a', '  '] }, c);
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, 'pieces');
  assert.equal((await call(env, 'GET', '/api/quotes', undefined, c)).json.quotes.length, 1);
  const ok = await call(env, 'POST', `/api/quotes/${q.id}/split`, { pieces: ['a', 'b'] }, c);
  assert.equal(ok.status, 200);
  assert.equal(ok.json.quotes.length, 2);
});

test('list returns guild_id and channel_id', async () => {
  const env = mkEnv();
  env.GUILD_ID = 'g1';
  const c = await cookie();
  await call(env, 'POST', '/api/quotes', { text: 'hi' }, c);
  const json = (await call(env, 'GET', '/api/quotes', undefined, c)).json;
  assert.equal(json.guild_id, 'g1');
  assert.equal(json.quotes[0].channel_id, null);
});
