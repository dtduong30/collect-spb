import { describe, expect, it } from 'vitest';
import { applyEdit, homeSections, library, sortItems, tagFacets } from '../lib/selectors';
import type { Item, Tag } from '../lib/types';

const NOW = Date.parse('2026-11-26T12:00:00Z');
let n = 0;
const item = (p: Partial<Item> = {}): Item => {
  n++;
  const t = new Date(NOW - n * 60_000).toISOString();
  return {
    id: 'i' + String(n).padStart(3, '0'), type: 'watch', kind: 'film', title: 'Phim ' + n, url: null, urlCanon: null, code: null,
    people: [], tags: [], siteId: null, collectionId: null, status: null, progress: null, note: null,
    nsfw: false, secret: false, inbox: '', archived: false, fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0,
    postToDiscord: false, sources: [], addedAt: t, updatedAt: t, deletedAt: null, seq: 0, ...p,
  };
};
const tag = (id: string, grp = 'gu'): Tag => ({ id, name: id.slice(2), grp, aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0 });

describe('homeSections', () => {
  it('returns 5 per section, newest first', () => {
    const items = [
      ...Array.from({ length: 7 }, () => item({ status: 'Đang xem' })),
      ...Array.from({ length: 6 }, () => item({ status: 'Sẽ xem' })),
      ...Array.from({ length: 3 }, () => item({ status: 'Đã xem' })),
    ];
    const h = homeSections(items, NOW);
    expect(h.doing).toHaveLength(5);
    expect(h.next).toHaveLength(5);
    expect(h.recent).toHaveLength(5);
    expect(h.doing.every((i) => i.status === 'Đang xem')).toBe(true);
    expect(h.next.every((i) => i.status === 'Sẽ xem')).toBe(true);
    expect(h.recent.map((i) => i.id)).toEqual(sortItems(items, 'new').slice(0, 5).map((i) => i.id));
  });

  it('skips inbox, archived, deleted and source items', () => {
    const items = [
      item({ inbox: 'mơ hồ', status: 'Sẽ xem' }), item({ archived: true, status: 'Sẽ xem' }),
      item({ deletedAt: 'x', status: 'Sẽ xem' }), item({ type: 'source', kind: 'site' }),
    ];
    const h = homeSections(items, NOW);
    expect([...h.doing, ...h.next, ...h.recent]).toEqual([]);
  });

  it('never shows secret items, even with the vault open', () => {
    const items = [item({ secret: true, status: 'Sẽ xem' }), item({ secret: true, status: 'Đang xem' })];
    const h = homeSections(items, NOW);
    expect([...h.doing, ...h.next, ...h.recent, ...library(items)]).toEqual([]);
  });
});

describe('applyEdit', () => {
  it('keeps an unsaved note draft when a status click saves right after', () => {
    const stale = item({ note: null, status: null });
    const r = applyEdit(stale, { note: 'phút 12' }, { status: 'Đã xem' });
    expect(r.note).toBe('phút 12');
    expect(r.status).toBe('Đã xem');
  });

  it('merges onto the current row, normalises blank drafts, leaves clean fields alone', () => {
    const cur = item({ note: 'cũ', progress: '10:00', archived: false });
    const r = applyEdit(cur, { progress: '   ' }, { archived: true });
    expect(r).toEqual({ ...cur, progress: null, archived: true });
  });
});

describe('tagFacets', () => {
  const tags = [tag('t_a'), tag('t_b'), tag('t_c'), tag('t_d'), tag('t_e'), tag('t_f'), tag('t_g'), tag('t_one'), tag('t_x', 'body')];
  const items = [
    ...['t_a', 't_b', 't_c', 't_d', 't_e', 't_f', 't_g'].flatMap((t, i) => Array.from({ length: 9 - i }, () => item({ tags: [t, 't_x'] }))),
    item({ tags: ['t_one'] }),
  ];

  it('top 5 by count, drops count-1 tags, reports +N', () => {
    const f = tagFacets(items, tags, 'gu');
    expect(f.top.map((x) => x.tag.id)).toEqual(['t_a', 't_b', 't_c', 't_d', 't_e']);
    expect(f.top[0].n).toBe(9);
    expect(f.more).toBe(2); // t_f, t_g; t_one has count 1 and is not counted
  });

  it('only the asked group', () => {
    const f = tagFacets(items, tags, 'body');
    expect(f.top).toEqual([{ tag: tags[8], n: items.length - 1 }]);
    expect(f.more).toBe(0);
  });
});

describe('sortItems', () => {
  it('A–Z uses fold so diacritics sort with their base letter', () => {
    const a = [item({ title: 'Zorro' }), item({ title: 'Đêm trắng' }), item({ title: 'Ánh sáng' }), item({ title: 'bóng' }), item({ title: 'Em' })];
    expect(sortItems(a, 'az').map((i) => i.title)).toEqual(['Ánh sáng', 'bóng', 'Đêm trắng', 'Em', 'Zorro']);
  });

  it('A–Z prefers the fetched title', () => {
    const a = [item({ title: 'https://a.example/x', fetchedTitle: 'Zeta' }), item({ title: 'Beta' })];
    expect(sortItems(a, 'az').map((i) => i.title)).toEqual(['Beta', 'https://a.example/x']);
  });

  it('new = addedAt desc, does not mutate input', () => {
    const a = [item({ addedAt: '2026-01-01T00:00:00Z' }), item({ addedAt: '2026-03-01T00:00:00Z' })];
    const copy = [...a];
    expect(sortItems(a, 'new')[0].addedAt).toBe('2026-03-01T00:00:00Z');
    expect(a).toEqual(copy);
  });
});
