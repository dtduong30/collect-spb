import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMessage } from '../src/parse.js';

test('trailing tags are split off', () => {
  assert.deepEqual(parseMessage('Xuân này anh vẫn một mình #tết #tự-trào'),
    { text: 'Xuân này anh vẫn một mình', tags: ['tết', 'tự-trào'] });
});
test('inline tag is kept in text', () => {
  assert.deepEqual(parseMessage('hôm nay #tết vui quá'), { text: 'hôm nay #tết vui quá', tags: [] });
});
test('multiline, dedupe, lowercase', () => {
  assert.deepEqual(parseMessage('Dòng 1\nDòng 2\n#Tết #TẾT'), { text: 'Dòng 1\nDòng 2', tags: ['tết'] });
});
test('only tags', () => {
  assert.deepEqual(parseMessage('#chỉ #tag'), { text: '', tags: ['chỉ', 'tag'] });
});
test('empty', () => {
  assert.deepEqual(parseMessage(''), { text: '', tags: [] });
});
