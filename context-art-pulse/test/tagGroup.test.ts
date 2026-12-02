import { describe, expect, it } from 'vitest';
import { groupOf, guessGroup } from '../lib/tagGroup';

describe('guessGroup (real tag names from the Notion export)', () => {
  it.each([
    ['Phim us-uk', 'country'], ['Phim nhật', 'country'], ['Phim hàn', 'country'], ['Phim pháp', 'country'], ['Phim tàu', 'country'],
    ['Xoắn não', 'mood'], ['Cuốn', 'mood'], ['Chill', 'mood'], ['Healing', 'mood'], ['Ngẫm', 'mood'], ['HE', 'mood'], ['Hay vãi lồn', 'mood'],
    ['Phim xưa', 'other'], ['Chiếu rạp', 'other'], ['AppleTV', 'other'], ['Disney', 'other'],
    ['Anime', 'genre'], ['hoạt hình', 'genre'], ['Sitcom', 'genre'], ['hài', 'genre'], ['Tình cảm', 'genre'], ['Viễn tưởng', 'genre'],
    ['giả tưởng', 'genre'], ['Suy luận', 'genre'],
  ] as const)('%s → %s', (name, group) => expect(guessGroup(name)).toBe(group));

  it('an explicit group wins over the guess', () => {
    expect(groupOf({ name: 'Disney', grp: 'genre' })).toBe('genre');
    expect(groupOf({ name: 'Disney', grp: null })).toBe('other');
  });
});
