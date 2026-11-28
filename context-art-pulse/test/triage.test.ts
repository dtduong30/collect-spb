import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { suggestPairs } from '../lib/build';
import { db, updateMany } from '../lib/local';
import { key } from '../lib/fold';
import { resolve, similar } from '../lib/names';
import { addTag, addTagStored, archive, inboxGroups, keep, snapshotFields, restoreFields, snapshotTriage, restoreTriage, markPerson, markPersonStored, mergeEntities, mergeSite, mergeSiteStored, mergeStored, setUrl, deleteThreadStored } from '../lib/triage';
import type { Item, Person, Site, Tag } from '../lib/types';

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
const site = (id: string, name: string, o: Partial<Site> = {}): Site => ({ id, name, domains: [id + '.test'], folder: false, nsfw: false, aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0, ...o });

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

describe('mergeSite', () => {
  it('rewrites siteId, unions domains (winner first), aliases the winner, tombstones the loser', () => {
    const w = site('s_new', 'New', { domains: ['new.test', 'both.test'], aliases: ['new alias'] });
    const l = site('s_old', 'Old', { domains: ['old.test', 'both.test'], aliases: ['old alias'] });
    const items = [
      item({ siteId: 's_old' }),
      item({ siteId: 's_new' }),
      item({ siteId: 's_other' }),
      item({ siteId: 's_old', nsfw: true, secret: true }),
    ];
    const r = mergeSite(w, l, items);
    expect(r.items.map((i) => i.id)).toEqual([items[0].id, items[3].id]);
    expect(r.items.every((i) => i.siteId === 's_new')).toBe(true);
    expect(r.winner.domains).toEqual(['new.test', 'both.test', 'old.test']);
    expect(r.winner.aliases).toEqual(['new alias', 'Old', 'old alias']);
    expect(r.loser).toMatchObject({ id: 's_old', mergedInto: 's_new', deletedAt: expect.any(String) });
    expect(items[0].siteId).toBe('s_old'); // pure
  });
});

describe('suggestPairs', () => {
  it('typos yes, containment no, similar ≥ 0.72', () => {
    const rows = [{ id: 'a', name: 'Lia Varkova' }, { id: 'b', name: 'Lia Varcova' }, { id: 'c', name: 'đít to' }, { id: 'd', name: 'đít to vú to' }, { id: 'e', name: 'Zed' }];
    const s = suggestPairs('person', rows);
    expect(s.map((x) => [x.a, x.b])).toEqual([['a', 'b']]);
    expect(s[0].score).toBeGreaterThanOrEqual(0.72);
  });
  it('output identical to the per-pair reference implementation', () => {
    const names = ['Lia Varkova', 'Lia Varcova', 'Mia Kalhifa', 'Mia Khalifa', 'Zed', 'đít to', 'đít to vú to', 'Anna Lee', 'Ana Lee', 'Tori Black', 'Tory Black', 'Ana Lea'];
    const rows = names.map((name, i) => ({ id: 'r' + i, name }));
    const ref: any[] = [];
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
      const A = key(rows[i].name), B = key(rows[j].name);
      if (A.includes(B) || B.includes(A)) continue;
      const score = similar(rows[i].name, rows[j].name);
      if (score >= 0.72) ref.push({ kind: 'tag', a: rows[i].id, b: rows[j].id, score });
    }
    expect(ref.length).toBeGreaterThanOrEqual(2);
    expect(suggestPairs('tag', rows)).toEqual(ref);
  });
});

describe('resolve (merge chains)', () => {
  const m = new Map([
    person('p_a', 'A', { mergedInto: 'p_b', deletedAt: 'x' }), person('p_b', 'B', { mergedInto: 'p_c', deletedAt: 'x' }), person('p_c', 'C'),
    person('p_d', 'D', { mergedInto: 'p_e', deletedAt: 'x' }), person('p_e', 'E', { deletedAt: 'x' }),
    person('p_x', 'X', { mergedInto: 'p_y', deletedAt: 'x' }), person('p_y', 'Y', { mergedInto: 'p_x', deletedAt: 'x' }),
  ].map((p) => [p.id, p]));
  const get = (id: string) => m.get(id);
  it('follows A→B→C to the live end; dead end, cycle or missing is undefined', async () => {
    expect((await resolve(get, 'p_a'))?.id).toBe('p_c');
    expect((await resolve(get, 'p_c'))?.id).toBe('p_c');
    expect(await resolve(get, 'p_d')).toBeUndefined();
    expect(await resolve(get, 'p_x')).toBeUndefined();
    expect(await resolve(get, 'p_nope')).toBeUndefined();
  });
});

describe('stored triage actions', () => {
  beforeEach(async () => { await Promise.all([db.items, db.people, db.tags, db.outbox].map((t) => t.clear())); });
  const chain = () => db.people.bulkPut([
    person('p_annlee', 'Ann Lee', { mergedInto: 'p_annle', deletedAt: 'x' }),
    person('p_annle', 'Ann Le', { mergedInto: 'p_anlee', deletedAt: 'x' }),
    person('p_anlee', 'An Lee'),
  ]);
  const outboxIds = async () => (await db.outbox.toArray()).map((e) => e.id);

  it('markPerson on a merged name links the live end and never recreates the loser', async () => {
    await chain();
    const it0 = item({ inbox: 'Có phải tên người?', tags: ['t_annlee'] });
    await db.items.put(it0);
    await markPersonStored(it0.id, 'ann lee');
    expect((await db.items.get(it0.id))!.people).toEqual(['p_anlee']);
    expect((await db.people.get('p_annlee'))!.mergedInto).toBe('p_annle');
    expect(await outboxIds()).toEqual([it0.id]);
  });

  it('markPerson on a name merged into a deleted row writes nothing', async () => {
    await db.people.bulkPut([person('p_annlee', 'Ann Lee', { mergedInto: 'p_anlee', deletedAt: 'x' }), person('p_anlee', 'An Lee', { deletedAt: 'x' })]);
    const it0 = item({ inbox: 'Có phải tên người?' });
    await db.items.put(it0);
    await markPersonStored(it0.id, 'ann lee');
    expect((await db.people.get('p_annlee'))!.mergedInto).toBe('p_anlee');
    expect(await outboxIds()).toEqual([]);
  });

  it('addTag with stale ctx keeps the stored tag aliases', async () => {
    await db.tags.put(tag('t_vuto', 'vú to', { aliases: ['vu-to'] }));
    const it0 = item();
    await db.items.put(it0);
    await addTagStored(it0.id, 'Vú To');
    expect((await db.tags.get('t_vuto'))!.aliases).toEqual(['vu-to']);
    expect((await db.items.get(it0.id))!.tags).toEqual(['t_vuto']);
    expect(await outboxIds()).toEqual([it0.id]);
  });

  it('merge resolves the winner along its chain', async () => {
    await chain();
    await db.people.put(person('p_zed', 'Zed'));
    const it0 = item({ people: ['p_zed'] });
    await db.items.put(it0);
    await mergeStored('person', 'p_annlee', 'p_zed');
    expect((await db.items.get(it0.id))!.people).toEqual(['p_anlee']);
    expect((await db.people.get('p_zed'))!.mergedInto).toBe('p_anlee');
  });

  it('merge onto or with a dead row is a no-op', async () => {
    await db.people.bulkPut([
      person('p_w', 'W'), person('p_l', 'L', { mergedInto: 'p_w', deletedAt: 'x' }), person('p_d', 'D', { deletedAt: 'x' }), person('p_v', 'V'),
    ]);
    await db.items.put(item({ people: ['p_l', 'p_v'] }));
    await mergeStored('person', 'p_w', 'p_l'); // loser already merged
    await mergeStored('person', 'p_d', 'p_v'); // winner deleted
    await mergeStored('person', 'p_v', 'p_d'); // loser deleted
    expect(await outboxIds()).toEqual([]);
  });
});

describe('mergeSiteStored', () => {
  beforeEach(async () => { await Promise.all([db.items, db.sites, db.outbox].map((t) => t.clear())); });
  const outboxIds = async () => (await db.outbox.toArray()).map((e) => e.id);
  it('rewrites items on the loser, unions domains into the winner, tombstones the loser', async () => {
    await db.sites.bulkPut([
      site('s_new', 'New', { domains: ['new.test'], aliases: ['new alias'] }),
      site('s_old', 'Old', { domains: ['old.test'] }),
    ]);
    await db.items.bulkPut([item({ id: 'i1', siteId: 's_old' }), item({ id: 'i2', siteId: 's_new' }), item({ id: 'i3', siteId: 's_other' })]);
    await mergeSiteStored('s_new', 's_old');
    expect((await db.items.get('i1'))!.siteId).toBe('s_new');
    expect((await db.items.get('i2'))!.siteId).toBe('s_new');
    expect((await db.items.get('i3'))!.siteId).toBe('s_other');
    const s = await db.sites.get('s_new');
    expect(s!.domains).toEqual(['new.test', 'old.test']);
    expect(s!.aliases).toEqual(['new alias', 'Old']);
    expect(await db.sites.get('s_old')).toMatchObject({ mergedInto: 's_new', deletedAt: expect.any(String) });
  });
  it('a dead side is a no-op', async () => {
    await db.sites.bulkPut([site('s_w', 'W'), site('s_l', 'L', { mergedInto: 's_w', deletedAt: 'x' }), site('s_d', 'D', { deletedAt: 'x' })]);
    await db.items.put(item({ siteId: 's_l' }));
    await mergeSiteStored('s_w', 's_l'); // loser already merged
    await mergeSiteStored('s_d', 's_d'); // winner deleted
    expect(await outboxIds()).toEqual([]);
  });
});

describe('undo snapshot', () => {
  beforeEach(async () => { await db.items.clear(); await db.outbox.clear(); });
  it('restores each row\'s own previous inbox/archived/status in one transaction', async () => {
    const a = item({ inbox: 'A', status: null }), b = item({ inbox: 'B', archived: true, status: 'Sẽ xem' }), c = item({ inbox: 'A', status: 'Đang xem' });
    await db.items.bulkPut([a, b, c]);
    const ids = [a.id, b.id, c.id];
    const snap = snapshotTriage([a, b, c]);
    await updateMany('items', ids, (i) => keep(i, { watchLater: true }));
    expect((await db.items.get(a.id))!.status).toBe('Sẽ xem');
    await updateMany('items', ids, restoreTriage(snap));
    for (const o of [a, b, c]) {
      const r = (await db.items.get(o.id))!;
      expect([r.inbox, r.archived, r.status]).toEqual([o.inbox, o.archived, o.status]);
    }
  });

  it('snapshotFields captures only the given keys per row', () => {
    const a = item({ tags: ['t1', 't2'], people: ['p1'], status: 'Sẽ xem', collectionId: 'c1', inbox: 'x', archived: true });
    const b = item({ tags: [], people: [], status: null, collectionId: null, inbox: '', archived: false });
    const snap = snapshotFields([a, b], ['tags', 'people']);
    expect([...snap.keys()]).toEqual([a.id, b.id]);
    expect(snap.get(a.id)).toEqual({ tags: ['t1', 't2'], people: ['p1'] });
    expect(snap.get(b.id)).toEqual({ tags: [], people: [] });
    expect((snap.get(a.id) as Record<string, unknown>).status).toBeUndefined();
  });

  it('restoreFields restores exactly the captured fields and leaves the rest', async () => {
    await db.items.clear(); await db.outbox.clear();
    const a = item({ tags: ['t1'], people: ['p1'], status: 'Sẽ xem', collectionId: 'c1', inbox: 'x', archived: false });
    const b = item({ tags: ['t2'], people: [], status: null, collectionId: 'c2', inbox: 'y', archived: true });
    await db.items.bulkPut([a, b]);
    const ids = [a.id, b.id];
    const snap = snapshotFields([a, b], ['tags', 'people', 'collectionId', 'archived', 'inbox']);
    await updateMany('items', ids, (i) => ({ ...i, tags: [], people: [], status: 'Đã xem', collectionId: 'new', archived: false, inbox: '' }));
    await updateMany('items', ids, restoreFields(snap));
    for (const o of [a, b]) {
      const r = (await db.items.get(o.id))!;
      expect(r.tags).toEqual(o.tags);
      expect(r.people).toEqual(o.people);
      expect(r.collectionId).toEqual(o.collectionId);
      expect(r.archived).toEqual(o.archived);
      expect(r.inbox).toEqual(o.inbox);
    }
  });
});

describe('setUrl', () => {
  const sites = new Map([['s_youtube', site('s_youtube', 'YouTube')], ['s_old', site('s_old', 'Old', { mergedInto: 's_youtube', deletedAt: 'x' })]]);
  it('sets url + canon and moves to an existing site', () => {
    const r = setUrl(item({ siteId: 's_x' }), ' https://www.youtube.com/watch?v=abc ', sites);
    expect(r.url).toBe('https://www.youtube.com/watch?v=abc');
    expect(r.urlCanon).toBeTruthy();
    expect(r.siteId).toBe('s_youtube');
  });
  it('keeps the old site when the new one is unknown; empty clears the link', () => {
    expect(setUrl(item({ siteId: 's_x' }), 'https://nowhere.example/a', sites).siteId).toBe('s_x');
    const e = setUrl(item({ url: 'https://a.test', urlCanon: 'a.test', siteId: 's_x' }), '  ', sites);
    expect([e.url, e.urlCanon, e.siteId]).toEqual([null, null, 's_x']);
  });
  it('follows a merged site to its winner', () => {
    expect(setUrl(item(), 'https://old.test/x', sites).siteId).toBe('s_youtube');
  });
});

describe('deleteThreadStored', () => {
  beforeEach(async () => { await Promise.all([db.items, db.collections, db.outbox].map((t) => t.clear())); });
  it('unlinks every item of the thread (secret too), keeps them, tombstones the thread', async () => {
    await db.collections.bulkPut([{ id: 'c_a', name: 'A', channel: 'ch', updatedAt: '', deletedAt: null, seq: 0 }]);
    await db.items.bulkPut([item({ id: 'i1', collectionId: 'c_a' }), item({ id: 'i2', collectionId: 'c_a', secret: true }), item({ id: 'i3', collectionId: 'c_b' })]);
    await deleteThreadStored('c_a');
    const rows = await db.items.toArray();
    expect(rows.map((i) => [i.id, i.collectionId, i.deletedAt])).toEqual([['i1', null, null], ['i2', null, null], ['i3', 'c_b', null]]);
    expect((await db.collections.get('c_a'))?.deletedAt).toBeTruthy();
  });
});
