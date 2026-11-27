import { describe, expect, it } from 'vitest';
import { suggestPairs } from '../lib/build';
import { addTag, archive, inboxGroups, keep, markPerson, mergeEntities } from '../lib/triage';
import type { Item, Person, Tag } from '../lib/types';

let n = 0;
const item = (p: Partial<Item> = {}): Item => {
  n++;
  return {
    id: 'i' + String(n).padStart(3, '0'), type: 'watch', kind: 'video', title: 'Clip ' + n, url: null, urlCanon: null, code: null,
    people: [], tags: [], siteId: null, collectionId: null, status: null, progress: null, note: null,
    nsfw: false, secret: false, inbox: 'Link chưa có mô tả', archived: false, fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0,
    postToDiscord: false, sources: [], addedAt: new Date(1e12 + n * 1000).toISOString(), updatedAt: '', deletedAt: null, seq: 0, ...p,
  };
};
const person = (id: string, name: string, o: Partial<Person> = {}): Person => ({ id, name, aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0, ...o });
const tag = (id: string, name: string, o: Partial<Tag> = {}): Tag => ({ id, name, grp: 'khác', aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0, ...o });

describe('inboxGroups', () => {
  it('groups live inbox items by reason, count desc, with bySite; skips archived, deleted, secret and kept', () => {
    const items = [
      item({ inbox: 'A', siteId: 's_x' }), item({ inbox: 'B', siteId: 's_x' }), item({ inbox: 'B', siteId: 's_y' }), item({ inbox: 'B' }),
      item({ inbox: 'A', archived: true }), item({ inbox: 'A', deletedAt: 'x' }), item({ inbox: 'A', secret: true }), item({ inbox: '' }),
    ];
    const g = inboxGroups(items);
    expect(g.map((x) => [x.reason, x.items.length])).toEqual([['B', 3], ['A', 1]]);
    expect([...g[0].bySite].map(([k, v]) => [k, v.length])).toEqual([['s_x', 1], ['s_y', 1], ['', 1]]);
  });
});

describe('keep / archive', () => {
  it('keep clears inbox and leaves status alone', () => {
    const r = keep(item({ status: 'Đã xem' }));
    expect(r.inbox).toBe('');
    expect(r.status).toBe('Đã xem');
  });
  it('S: keep + watch later sets status Sẽ xem', () => {
    const r = keep(item(), { watchLater: true });
    expect(r).toMatchObject({ inbox: '', status: 'Sẽ xem' });
  });
  it('archive sets archived and clears inbox', () => {
    expect(archive(item())).toMatchObject({ inbox: '', archived: true });
  });
  it('archive all by site touches only that site', () => {
    const items = [item({ inbox: 'A', siteId: 's_x' }), item({ inbox: 'A', siteId: 's_y' }), item({ inbox: 'A', siteId: 's_x' })];
    const g = inboxGroups(items)[0];
    const out = g.bySite.get('s_x')!.map((i) => archive(i));
    expect(out.map((i) => i.id)).toEqual([items[0].id, items[2].id]);
    expect(out.every((i) => i.archived && !i.inbox)).toBe(true);
    expect(inboxGroups([...out, items[1]])[0].items.map((i) => i.id)).toEqual([items[1].id]);
  });
});

describe('markPerson / addTag', () => {
  it('creates the person, links it, drops the same-named tag and clears inbox', () => {
    const it0 = item({ inbox: 'Có phải tên người?', tags: ['t_maravale', 't_vuto'] });
    const { item: r, person: p } = markPerson(it0, 'mara vale');
    expect(p).toMatchObject({ id: 'p_maravale', name: 'Mara Vale', aliases: [], mergedInto: null, deletedAt: null });
    expect(r).toMatchObject({ people: ['p_maravale'], tags: ['t_vuto'], inbox: '', kind: 'video', type: 'watch' });
  });
  it('reuses an existing person row and does not duplicate the id', () => {
    const ex = person('p_maravale', 'Mara Vale', { aliases: ['mara v'] });
    const { item: r, person: p } = markPerson(item({ people: ['p_maravale'] }), 'mara vale', ex);
    expect(p).toBe(ex);
    expect(r.people).toEqual(['p_maravale']);
  });
  it('addTag creates a tag row when new, dedupes, keeps inbox', () => {
    const { item: r, tag: t } = addTag(item(), 'Vú To');
    expect(t).toMatchObject({ id: 't_vuto', name: 'Vú To', grp: expect.any(String), mergedInto: null });
    expect(r.tags).toEqual(['t_vuto']);
    expect(r.inbox).toBe('Link chưa có mô tả');
    expect(addTag(r, 'vu to', t!).item.tags).toEqual(['t_vuto']);
    expect(addTag(r, 'vu to', t!).tag).toBeNull(); // existing row: nothing to write
  });
});

describe('mergeEntities', () => {
  it('person: rewrites ids, dedupes, aliases the winner, tombstones the loser', () => {
    const w = person('p_liavarkova', 'Lia Varkova', { aliases: ['lia v'] });
    const l = person('p_liavarcova', 'Lia Varcova', { aliases: ['lia varcova!'] });
    const items = [
      item({ people: ['p_liavarcova'] }),
      item({ people: ['p_liavarkova', 'p_liavarcova'] }),
      item({ people: ['p_other'] }),
      item({ people: ['p_liavarcova'], nsfw: true, secret: true }),
    ];
    const r = mergeEntities('person', w, l, items);
    expect(r.items.map((i) => i.id)).toEqual([items[0].id, items[1].id, items[3].id]);
    expect(r.items.map((i) => i.people)).toEqual([['p_liavarkova'], ['p_liavarkova'], ['p_liavarkova']]);
    expect(r.winner.aliases).toEqual(['lia v', 'Lia Varcova', 'lia varcova!']);
    expect(r.loser).toMatchObject({ id: 'p_liavarcova', mergedInto: 'p_liavarkova', deletedAt: expect.any(String) });
    expect(items[0].people).toEqual(['p_liavarcova']); // pure
  });
  it('tag: rewrites tags, not people; no duplicate alias', () => {
    const w = tag('t_ab', 'ab', { aliases: ['Ac'] });
    const l = tag('t_ac', 'Ac');
    const items = [item({ tags: ['t_ac', 't_x'], people: ['t_ac'] })];
    const r = mergeEntities('tag', w, l, items);
    expect(r.items[0].tags).toEqual(['t_ab', 't_x']);
    expect(r.items[0].people).toEqual(['t_ac']);
    expect(r.winner.aliases).toEqual(['Ac']);
  });
});

describe('suggestPairs', () => {
  it('typos yes, containment no, similar ≥ 0.72', () => {
    const rows = [{ id: 'a', name: 'Lia Varkova' }, { id: 'b', name: 'Lia Varcova' }, { id: 'c', name: 'đít to' }, { id: 'd', name: 'đít to vú to' }, { id: 'e', name: 'Zed' }];
    const s = suggestPairs('person', rows);
    expect(s.map((x) => [x.a, x.b])).toEqual([['a', 'b']]);
    expect(s[0].score).toBeGreaterThanOrEqual(0.72);
  });
});
