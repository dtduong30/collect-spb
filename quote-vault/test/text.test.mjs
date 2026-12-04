import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fold, tokens, matches, highlight, splitParts } from '../public/text.js';

test('fold strips Vietnamese marks, keeps length', () => {
  assert.equal(fold('Người ĐÀ nẵng'), 'nguoi da nang');
  assert.equal(fold('người').length, 'người'.normalize('NFC').length);
  assert.equal(fold('người'), 'nguoi'); // NFD input
});
test('tokens + matches: every word, any order', () => {
  const hay = fold('Người thâm trầm sâu sắc Câu từ hay');
  assert.equal(matches(hay, tokens('tham nguoi')), true);
  assert.equal(matches(hay, tokens('nguoi voz')), false);
  assert.deepEqual(tokens('   '), []);
  assert.equal(matches(hay, []), true);
});
test('highlight wraps original chars and escapes HTML', () => {
  assert.equal(highlight('Người thâm', tokens('nguoi')), '<mark>Người</mark> thâm');
  assert.equal(highlight('a<b>c', tokens('b')), 'a&lt;<mark>b</mark>&gt;c');
  assert.equal(highlight('aaa', tokens('a aa')), '<mark>aaa</mark>');
  assert.equal(highlight('x (y*', tokens('(y*')), 'x <mark>(y*</mark>');
});

test('splitParts', () => {
  assert.deepEqual(splitParts('a\n\nb'), { parts: ['a', 'b'], mode: 'para' });
  assert.deepEqual(splitParts('a\nb'), { parts: ['a', 'b'], mode: 'line' });
  assert.deepEqual(splitParts('Một câu. Hai câu! Ba?'), { parts: ['Một câu.', 'Hai câu!', 'Ba?'], mode: 'sentence' });
  assert.deepEqual(splitParts('một câu'), { parts: ['một câu'], mode: 'sentence' });
});