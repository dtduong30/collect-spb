// Tag groups (spec addendum 2026-12-01): Thể loại · Quốc gia · Cảm giác · Khác.
// A tag's group is `tag.grp` when the author set one, else guessed from its name at display time,
// so existing tags group themselves without a data migration.
import { fold } from './fold';
import type { Tag, TagGroup } from './types';

export const GROUPS: TagGroup[] = ['genre', 'country', 'mood', 'other'];
export const GROUP_NAME: Record<TagGroup, string> = { genre: 'Thể loại', country: 'Quốc gia', mood: 'Cảm giác', other: 'Khác' };

// matched against the folded name (no diacritics, lower case), whole words
const COUNTRY = /\b(us-?uk|au my|my|anh|uk|us|han|han quoc|korea|kdrama|nhat|japan|jav|trung|tau|china|hoa ngu|viet|vn|thai|phap|france|an do|india|asia|chau a|tay ban nha|duc|y|nga)\b/;
const MOOD = /\b(chill|healing|cuon|xoan nao|ngam|he|se|buon|vui|nhe nhang|cam dong|ghe|hay|dinh|top|must|cuc hay|hay vai|toi|ac)\b/;
const OTHER = /\b(phim xua|xua|chieu rap|rap|apple ?tv|netflix|disney|hbo|prime|fpt|vieon|youtube|marvel|dc|ghibli|pixar)\b/;

/** Best guess for a tag name; "Phim hàn" → country, "Chill" → mood, "Disney" → other, else genre. */
export function guessGroup(name: string): TagGroup {
  const f = fold(name).replace(/^phim\s+/, '');
  if (COUNTRY.test(f)) return 'country';
  if (OTHER.test(fold(name))) return 'other';
  if (MOOD.test(f)) return 'mood';
  return 'genre';
}

export const groupOf = (t: Pick<Tag, 'name' | 'grp'>): TagGroup => t.grp ?? guessGroup(t.name);
