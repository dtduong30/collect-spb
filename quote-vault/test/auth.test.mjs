import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCookie, isAuthed, checkPassword } from '../src/auth.js';

const S = 'secret';
const req = (c) => new Request('https://x/', c ? { headers: { Cookie: c } } : {});
const val = (c) => c.split(';')[0];

test('cookie roundtrip', async () => {
  const c = await makeCookie(S);
  assert.match(c, /; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000$/);
  assert.equal(await isAuthed(req(val(c)), S), true);
  assert.equal(await isAuthed(req(val(c)), 'other'), false);
});

test('tampered sig rejected', async () => {
  const v = val(await makeCookie(S));
  const dot = v.indexOf('.') + 1; // flip the sig's FIRST char: the last one carries only 4 bits
  const bad = v.slice(0, dot) + (v[dot] === 'A' ? 'B' : 'A') + v.slice(dot + 1);
  assert.equal(await isAuthed(req(bad), S), false);
});

test('expired rejected', async () => {
  const v = val(await makeCookie(S, 0));
  assert.equal(await isAuthed(req(v), S, 365 * 864e5 + 1), false);
  assert.equal(await isAuthed(req(v), S, 1000), true);
});

test('malformed rejected', async () => {
  for (const c of [null, 'qv=garbage', 'qv=1.2.3', 'qv=', 'qv=1.!!!', 'a=b'])
    assert.equal(await isAuthed(req(c), S), false, String(c));
});

test('checkPassword', async () => {
  assert.equal(await checkPassword('a', 'a'), true);
  assert.equal(await checkPassword('a', 'b'), false);
  assert.equal(await checkPassword('a', 'aa'), false);
});
