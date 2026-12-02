import { describe, expect, it } from 'vitest';
import { suggestTags } from '../lib/tagSuggest';
import type { Item, Tag } from '../lib/types';

const base = { updatedAt: '', deletedAt: null, seq: 0 };
const tag = (id: string, name: string): Tag => ({ ...base, id, name, aliases: [], mergedInto: null });
const item = (id: string, tags: string[], priv = false) => ({ ...base, id, kind: 'watch', private: priv, tags }) as unknown as Item;
const tags = new Map([tag('t_hai', 'Hài'), tag('t_hailey', 'hailey rose'), tag('t_anime', 'Anime'), tag('t_hanh', 'Hành động')].map((t) => [t.id, t]));
const items = [item('a', ['t_hai', 't_hanh']), item('b', ['t_hai']), item('c', ['t_hailey'], true), item('d', ['t_anime'])];
const locked = (it: Item) => !it.private;
const open = () => true;

describe('suggestTags', () => {
  it('a locked app never suggests a tag used only by private items', () => {
    expect(suggestTags('ha', items, tags, locked).map((t) => t.name)).toEqual(['Hài', 'Hành động']);
    expect(suggestTags('ha', items, tags, open).map((t) => t.name)).toContain('hailey rose');
  });
  it('matches word starts accent-insensitively, most used first', () => {
    expect(suggestTags('hai', items, tags, open).map((t) => t.name)).toEqual(['Hài', 'hailey rose']);
    expect(suggestTags('dong', items, tags, open).map((t) => t.name)).toEqual(['Hành động']);
    expect(suggestTags('ime', items, tags, open)).toEqual([]);
  });
  it('drops tags already on the item', () => {
    expect(suggestTags('', items, tags, locked, ['t_hai']).map((t) => t.name)).toEqual(['Anime', 'Hành động']);
  });
});
