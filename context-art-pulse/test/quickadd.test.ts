import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../lib/local';
import { commit, cycleKind, destText, existingMap, hiddenPeople, preview, type QuickCtx } from '../lib/quickadd';
import type { Item, Person, Site } from '../lib/types';

const base = { updatedAt: '', deletedAt: null, seq: 0 };
const item = (p: Partial<Item>): Item => ({
  id: 'i_old', type: 'watch', kind: 'video', title: 'Old clip', url: null, urlCanon: null, code: null,
  people: [], tags: [], siteId: null, collectionId: null, status: null, progress: null, note: null,
  nsfw: false, secret: false, inbox: '', archived: false, fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0,
  postToDiscord: false, sources: [{ origin: 'x', group: 'g', raw: 'old' }], addedAt: '2026-01-01T00:00:00.000Z', ...base, ...p,
});
const site = (id: string, nsfw: boolean): Site => ({ id, name: id, domains: [], folder: false, nsfw, aliases: [], mergedInto: null, ...base });
const ctx = (o: Partial<QuickCtx> = {}): QuickCtx => ({ mode: 'sfw', watchLater: true, adult18: false, existing: new Map(), sites: new Map(), ...o });

beforeEach(async () => { await Promise.all([db.items, db.people, db.tags, db.sites, db.outbox].map((t) => t.clear())); });

describe('preview', () => {
  it('blank and whitespace lines are skipped; junk does not crash', () => {
    const r = preview('\n   \n\t\n' + 'x'.repeat(2048) + '\n', ctx());
    expect(r).toHaveLength(1);
    expect(r.every((l) => l.dest === 'Xem')).toBe(true);
  });

  it('separator lines with no letter or digit are skipped', () => {
    const r = preview('-\n-----\n•\n — \n***\nMidsommar\n', ctx());
    expect(r.map((l) => l.draft.title)).toEqual(['Midsommar']);
  });

  it('a URL whose mirror + tracking params match an existing item is "Đã có"', () => {
    const old = item({ url: 'https://missav123.com/v/abc-123', urlCanon: 'missav/v/abc-123' });
    const [l] = preview('https://www.missav.ws/v/abc-123?utm_source=tw&fbclid=1 - Jane Roe', ctx({ existing: existingMap([old]) }));
    expect(l).toMatchObject({ dest: 'Đã có', existingId: 'i_old' });
  });

  it('a URL on an nsfw site in sfw is nsfw, by site', () => {
    const [l] = preview('https://clipzone.net/watch/xyz - Mara Vale', ctx({ sites: new Map([['s_clipzone', site('s_clipzone', true)]]) }));
    expect(l.draft.nsfw).toBe(true);
    expect(l.nsfwBySite).toBe(true);
    const [s] = preview('https://clipzone.net/watch/xyz - Mara Vale', ctx());
    expect([s.draft.nsfw, s.nsfwBySite]).toEqual([false, false]);
  });

  it('18+ toggle only counts in 18+ mode', () => {
    expect(preview('https://clipzone.net/watch/xyz - Mara Vale', ctx({ adult18: true }))[0].draft.nsfw).toBe(false);
    expect(preview('https://clipzone.net/watch/xyz - Mara Vale', ctx({ mode: 'adult', adult18: true }))[0].draft.nsfw).toBe(true);
  });

  it('text-only: film in sfw, query in 18+, never the inbox', () => {
    const [a] = preview('Midsommar', ctx());
    expect([a.draft.kind, a.dest, a.draft.nsfw]).toEqual(['film', 'Xem', false]);
    const [b] = preview('blonde in red dress beach', ctx({ mode: 'adult', adult18: true }));
    expect([b.draft.kind, b.dest, b.draft.nsfw]).toEqual(['query', 'Xem', true]);
  });

  it('watchLater sets Sẽ xem on watch items; a bare URL goes to the inbox with a reason; a site to Nguồn; a name to Người mới', () => {
    const [v, s, p] = preview('https://clipzone.net/watch/x9k2m7q1p0z8\nhttps://clipzone.net/\nJane Roe', ctx());
    expect(v).toMatchObject({ dest: 'Hộp thư', reason: 'Link chưa có mô tả' });
    expect(v.draft.status).toBe('Sẽ xem');
    expect(s.dest).toBe('Nguồn');
    expect(p.dest).toBe('Người mới');
    expect(preview('Midsommar', ctx({ watchLater: false }))[0].draft.status).toBe('');
  });

  it('cycleKind: video → film → code → query → person → video, dest recomputed', () => {
    let l = preview('https://clipzone.net/watch/abc - Mara Vale', ctx())[0];
    const seen = [l.draft.kind];
    for (let i = 0; i < 5; i++) { l = cycleKind(l, ctx()); seen.push(l.draft.kind); }
    expect(seen).toEqual(['video', 'film', 'code', 'query', 'person', 'video']);
    expect(cycleKind(cycleKind(cycleKind(cycleKind(preview('Jane Doe Smith', ctx())[0], ctx()), ctx()), ctx()), ctx()).dest).toBe('Xem');
    const p = cycleKind(cycleKind(cycleKind(preview('Midsommar', ctx())[0], ctx()), ctx()), ctx());
    expect([p.draft.kind, p.dest]).toEqual(['person', 'Người mới']);
  });
});

describe('commit', () => {
  it('"Đã có" merges sources/people into the fresh row and creates nothing new', async () => {
    const old = item({ url: 'https://missav123.com/v/abc-123', urlCanon: 'missav/v/abc-123', note: 'newer note' });
    await db.items.put(old);
    const stale = item({ url: old.url, urlCanon: old.urlCanon }); // the UI's copy, a render behind
    const lines = preview('https://missav.ws/v/abc-123?utm_medium=x - Jane Roe', ctx({ existing: existingMap([stale]) }));
    expect(await commit(lines)).toEqual([]);
    expect(await db.items.count()).toBe(1);
    const cur = (await db.items.get('i_old'))!;
    expect(cur.note).toBe('newer note');
    expect(cur.sources).toHaveLength(2);
    expect(cur.people).toEqual(['p_janeroe']);
    expect(await db.people.get('p_janeroe')).toMatchObject({ name: 'Jane Roe' });
  });

  it('new item: ULID id, postToDiscord true, people/tags/site rows; existing person keeps its aliases', async () => {
    const jane: Person = { id: 'p_janeroe', name: 'Jane Roe', aliases: ['jane r'], mergedInto: null, ...base };
    await db.people.put(jane);
    const ids = await commit(preview('https://clipzone.net/watch/abc - Jane Roe, Mara Vale, cute', ctx()));
    expect(ids).toHaveLength(1);
    expect(ids[0]).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    const it0 = (await db.items.get(ids[0]))!;
    expect(it0).toMatchObject({ postToDiscord: true, status: 'Sẽ xem', siteId: 's_clipzone', people: ['p_janeroe', 'p_maravale'], tags: ['t_cute'], inbox: '', nsfw: false });
    expect(it0.urlCanon).toBe('clipzone/watch/abc');
    expect((await db.people.get('p_janeroe'))!.aliases).toEqual(['jane r']);
    expect(await db.people.get('p_maravale')).toMatchObject({ name: 'Mara Vale' });
    expect(await db.tags.get('t_cute')).toMatchObject({ name: 'cute' });
    expect(await db.sites.get('s_clipzone')).toMatchObject({ domains: ['clipzone.net'], nsfw: false });
  });

  it('secret lines are not posted; a person line makes a Person and no item; duplicates within one paste merge', async () => {
    const ids = await commit(preview('Xk9#mPq2wL\nLena Hart\nhttps://clipzone.net/watch/dup\nhttps://clipzone.net/watch/dup?utm_source=a', ctx()));
    expect(ids).toHaveLength(2);
    const rows = await db.items.bulkGet(ids);
    expect(rows.map((r) => [r!.secret, r!.postToDiscord])).toEqual([[true, false], [false, true]]);
    expect(rows[1]!.sources).toHaveLength(2);
    expect(await db.people.get('p_lenahart')).toMatchObject({ name: 'Lena Hart' });
    expect(await db.items.count()).toBe(2);
  });

  it('a name merged along a chain links the live end and leaves the losers alone', async () => {
    await db.people.bulkPut([
      { id: 'p_annlee', name: 'Ann Lee', aliases: [], mergedInto: 'p_annle', ...base, deletedAt: 'x' },
      { id: 'p_annle', name: 'Ann Le', aliases: [], mergedInto: 'p_anlee', ...base, deletedAt: 'x' },
      { id: 'p_anlee', name: 'An Lee', aliases: ['ann'], mergedInto: null, ...base },
    ]);
    const [id] = await commit(preview('https://clipzone.net/watch/q1 - Ann Lee', ctx()));
    expect((await db.items.get(id))!.people).toEqual(['p_anlee']);
    expect(await db.people.get('p_annlee')).toMatchObject({ mergedInto: 'p_annle', deletedAt: 'x' });
    expect((await db.people.get('p_anlee'))!.aliases).toEqual(['ann']);
  });

  it('a new site is never marked nsfw by quick add, so a later SFW add stays SFW', async () => {
    const [a] = await commit(preview('https://tubehost.com/watch/a1 - Mara Vale', ctx({ mode: 'adult', adult18: true })));
    expect((await db.items.get(a))!.nsfw).toBe(true);
    expect((await db.sites.get('s_tubehost'))!.nsfw).toBe(false);
    const sites = new Map((await db.sites.toArray()).map((x) => [x.id, x]));
    const [b] = await commit(preview('https://tubehost.com/watch/b2 - Mara Vale', ctx({ sites })));
    expect((await db.items.get(b))!.nsfw).toBe(false);
  });
  describe('merged site', () => {
    it('preview resolves nsfwBySite through a merged site chain', () => {
      const old = { ...site('s_clipzone', true), mergedInto: 's_clipzone2', deletedAt: 'x' };
      const live = site('s_clipzone2', true);
      const sites = new Map([['s_clipzone', old], ['s_clipzone2', live]]);
      const [l] = preview('https://clipzone.net/watch/xyz - Mara Vale', ctx({ sites }));
      expect(l.nsfwBySite).toBe(true);
      expect(l.draft.nsfw).toBe(true);
    });
    it('commit resolves merged site to live end and never writes the loser', async () => {
      await db.sites.bulkPut([
        { id: 's_clipzone', name: 'Clipzone', domains: [], folder: false, nsfw: false, aliases: [], mergedInto: 's_clipzone2', ...base, deletedAt: 'x' },
        { id: 's_clipzone2', name: 'Clipzone', domains: [], folder: false, nsfw: false, aliases: [], mergedInto: null, ...base },
      ]);
      const [id] = await commit(preview('https://clipzone.net/watch/abc - Mara Vale', ctx()));
      expect((await db.items.get(id))!.siteId).toBe('s_clipzone2');
      expect((await db.sites.get('s_clipzone'))!.mergedInto).toBe('s_clipzone2');
      expect(await db.sites.get('s_clipzone2')).toMatchObject({ domains: ['clipzone.net'] });
    });
  });
});

describe('destText (SFW hints)', () => {
  const nsfwSites = new Map([['s_clipzone', site('s_clipzone', true)]]);
  const line = (t: string, o: Partial<QuickCtx> = {}) => preview(t, ctx(o))[0];
  it('a line 18+ by site in SFW says ẩn ở SFW; plain lines and adult mode do not', () => {
    const t = 'https://clipzone.net/watch/xyz - Mara Vale';
    expect(destText(line(t, { sites: nsfwSites }), 'sfw')).toBe('→ Xem · Sẽ xem (ẩn ở SFW)');
    expect(destText(line(t, { sites: nsfwSites, mode: 'adult' }), 'adult')).toBe('→ Xem · Sẽ xem');
    expect(destText(line('Midsommar'), 'sfw')).toBe('→ Xem · Sẽ xem');
  });
  it('a hidden existing person shows Người (ẩn ở SFW), a new one Người mới', () => {
    const hidden = new Set(['p_janeroe']);
    expect(destText(line('Jane Roe', { hiddenPeople: hidden, kinds: new Map([['Jane Roe', 'person']]) }), 'sfw')).toBe('→ Người (ẩn ở SFW)');
    expect(destText(line('Mara Vale', { hiddenPeople: hidden, kinds: new Map([['Mara Vale', 'person']]) }), 'sfw')).toBe('→ Người mới');
  });
  it('hiddenPeople: people only on items the SFW mode hides', () => {
    const items = [item({ id: 'a', people: ['p_x', 'p_y'], nsfw: true }), item({ id: 'b', people: ['p_y'] })];
    expect([...hiddenPeople(items)]).toEqual(['p_x']);
  });
});
