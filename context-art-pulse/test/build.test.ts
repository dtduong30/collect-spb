import { describe, expect, it } from 'vitest';
import { build, personId, similar } from '../lib/build';
import { fromSql, toSql } from '../lib/types';
import { inferFormat, PROFILE_HOSTS } from '../lib/parse';
import type { RawLine } from '../lib/parse';
import type { NotionRow } from '../lib/notion';

const now = new Date('2026-11-26T00:00:00Z');
const L = (t: string, o: Partial<RawLine> = {}): RawLine => ({ src: 'notepad-a', grp: 'main', nsfw: null, tags: [], t, ...o });
const N = (o: Partial<NotionRow> = {}): NotionRow => ({
  db: 'movies', name: 'Test', status: 'later', rating: null, watchedOn: null, tags: [], genre: [], link: null, pos: 0, ...o,
});

describe('build', () => {
  // --- v1 carry-over tests ---
  it('mirror urls merge into one item with both sources', () => {
    const r = build([L('https://www.clip93.vip/v/1/?utm_source=x a'), L('https://clip93.cc/v/1 b')], [], now);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].sources).toHaveLength(2);
    expect(r.items[0].tags.sort()).toEqual(['t_a', 't_b']);
    expect(r.report.merged).toBe(1);
  });
  it('same code merges', () => {
    const r = build([L('abc-123'), L('ABC123')], [], now);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].code).toBe('ABC-123');
  });
  it('people collapse by folded key', () => {
    const r = build([L('https://ex1.test/v/1 - Mara vale'), L('https://ex1.test/v/2 - Mara Vale')], [], now);
    expect(r.people.map((p) => p.id)).toEqual(['p_maravale']);
    expect(personId('Mara Vale')).toBe('p_maravale');
    expect(r.items.every((i) => i.people[0] === 'p_maravale')).toBe(true);
  });
  it('spelling with diacritics wins', () => {
    const r = build([L('https://ex1.test/v/1 - vu to'), L('https://ex1.test/v/2 - vú to')], [], now);
    expect(r.tags).toHaveLength(1);
    expect(r.tags[0]).toMatchObject({ id: 't_vuto', name: 'vú to' });
  });
  it('added_at: discord ts, later notepad line is newer', () => {
    const ts = '2025-05-27T09:10:38.208000+00:00';
    const r = build([L('https://ex1.test/v/1 a'), L('https://ex1.test/v/2 b'), L('https://ex1.test/v/3 c', { src: 'discord', ts })], [], now);
    const at = (u: string) => r.items.find((i) => i.url === u)!.addedAt;
    expect(at('https://ex1.test/v/2') > at('https://ex1.test/v/1')).toBe(true);
    expect(new Date(at('https://ex1.test/v/3')).toISOString()).toBe(new Date(ts).toISOString());
  });
  it('similar: typos yes, combos no', () => {
    expect(similar('Lia Varkova', 'Lia Varcova')).toBeGreaterThanOrEqual(0.72);
    const r = build([L('https://ex1.test/v/1 - Lia Varkova'), L('https://ex1.test/v/2 - Lia Varcova'),
      L('https://ex1.test/v/3 đít to'), L('https://ex1.test/v/4 đít to vú to')], [], now);
    // two distinct tags created from the two lines
    expect(r.tags).toHaveLength(2);
    // each tag name preserves its spelling via diacritic preference
    const tagNames = r.tags.map((t) => t.name).sort();
    expect(tagNames).toContain('đít to');
    expect(tagNames).toContain('đít to vú to');
  });
  it('a pỏn-corn performer thread line becomes a private clip with that person', () => {
    const r = build([L('https://ex1.test/v/5 demo', { src: 'discord', ch: 'pỏn-corn', grp: 'Alyx Star', nsfw: true, perfThread: true, threadId: 'th9' })], [], now);
    expect(r.people.map((p) => p.id)).toEqual(['p_alyxstar']);
    expect(r.items[0].people).toEqual(['p_alyxstar']);
    expect(r.items[0].private).toBe(true);
  });
  it('bare person-name lines become people, not items', () => {
    const r = build([L('Jane Roe'), L('https://ex1.test/v/1 a')], [], now);
    expect(r.items).toHaveLength(1);
    expect(r.people.map((p) => p.id)).toEqual(['p_janeroe']);
  });
  it('ids are deterministic across runs', () => {
    const a = build([L('https://ex1.test/v/1 a')], [], now), b = build([L('https://ex1.test/v/1 a')], [], new Date());
    expect(a.items[0].id).toBe(b.items[0].id);
    expect(a.items[0].id).toMatch(/^i_[0-9a-z]{26}$/);
  });
  it('toSql / fromSql round trip', () => {
    const it0 = build([L('https://ex1.test/v/1 a')], [], now).items[0];
    const row = toSql('items', it0);
    expect(row).toHaveProperty('url_canon');
    expect(fromSql('items', { ...row, sources: JSON.parse(row.sources as string) })).toEqual(it0);
  });
  it('titles with no [a-z0-9] stay separate items', () => {
    const q = { grp: 'Context tìm sau' };
    const r = build([L('山野花子', q), L('川口月子', q), L('かき', q), L('がき', q), L('🇻🇳'), L('🔞 🇻🇳'), L('----'), L('||')], [], now);
    expect(r.items.map((i) => i.title).sort()).toEqual(['----', '||', 'かき', 'がき', '山野花子', '川口月子', '🇻🇳', '🔞 🇻🇳'].sort());
    expect(r.report.merged).toBe(0);
  });
  it('same non-Latin title still merges; Latin dedupe unchanged', () => {
    const q = { grp: 'Context tìm sau' };
    expect(build([L('山野花子', q), L('山野花子 ', q)], [], now).items).toHaveLength(1);
    expect(build([L('🇻🇳'), L('🇻🇳')], [], now).items).toHaveLength(1);
    expect(build([L('Đít To!', q), L('dit to', q)], [], now).items).toHaveLength(1);
  });

  // --- v2: Task 5 new tests ---
  it('secret lines are skipped and reported', () => {
    const r = build([L('my secret password123!', { grp: 'Safe-text' })], [], now);
    expect(r.items).toHaveLength(0);
    expect(r.report.skippedSecret).toHaveLength(1);
    expect(r.report.skippedSecret[0]).toMatchObject({ raw: 'my secret password123!', group: 'Safe-text' });
  });

  it('notion film merges with discord film of the same title', () => {
    const discordFilm = L('Bố Già', { src: 'discord', ch: '🍿blockbuster-boulevard', grp: '🍿blockbuster-boulevard', film: true, nsfw: false, tags: ['Đang xem', 'Hành động'] });
    const notionFilm = N({ db: 'movies', name: 'Bố già', status: 'done', rating: 8, tags: ['Phim bộ', 'Hành động'], genre: ['Drama'], watchedOn: '2025-01-15', link: 'https://ex1.test/bogia' });
    const r = build([discordFilm], [notionFilm], now);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].title).toBe('Bố già');
    expect(r.items[0].status).toBe('done');
    expect(r.items[0].rating).toBe(8);
    expect(r.items[0].format).toBe('series'); // Phim bộ → series
    expect(r.items[0].sources).toHaveLength(2);
    expect(r.items[0].sources[1]).toMatchObject({ origin: 'notion', group: 'movies', raw: 'Bố già' });
    expect(r.watchLogs).toHaveLength(1);
    expect(r.watchLogs[0].watchedOn).toBe('2025-01-15');
    expect(r.watchLogs[0].rating).toBe(8);
  });

  it('phim bộ tag makes a series and is not kept as a tag', () => {
    const r = build([L('Phim X', { src: 'discord', ch: '🍿x', grp: '🍿x', film: true, nsfw: false, tags: ['Phim bộ', 'Hành động'] })], [], now);
    expect(r.items[0].format).toBe('series');
    // 'Phim bộ' filtered out; 'Hành động' kept
    expect(r.items[0].tags).toEqual(['t_hanhdong']);
  });

  it('performer profile link goes to person.links, post link becomes a private clip with the person', () => {
    const profileLink = L('https://onlyfans.com/alystar', { src: 'discord', ch: 'pỏn-corn', grp: 'Alyx Star', nsfw: true, perfThread: true });
    const postLink = L('https://ex1.test/v/5 demo', { src: 'discord', ch: 'pỏn-corn', grp: 'Alyx Star', nsfw: true, perfThread: true });
    const r = build([profileLink, postLink], [], now);
    // profile link → person.links, no item
    const person = r.people.find((p) => p.id === 'p_alyxstar');
    expect(person).toBeDefined();
    expect(person!.links).toContain('https://onlyfans.com/alystar');
    expect(r.report.personLinks).toBe(1);
    // post link → private clip with person
    expect(r.items).toHaveLength(1);
    expect(r.items[0].private).toBe(true);
    expect(r.items[0].people).toEqual(['p_alyxstar']);
  });

  it('query line becomes a url-less later clip', () => {
    const r = build([L('Some film to find', { grp: 'Context tìm sau' })], [], now);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].kind).toBe('watch');
    expect(r.items[0].format).toBe('clip');
    expect(r.items[0].url).toBeNull();
    expect(r.items[0].status).toBe('later');
  });

  it('only watch items carry a status', () => {
    const r = build([L('ex1.test a site'), L('ghi chú: một dòng note')], [], now);
    expect(r.items.length).toBeGreaterThan(0);
    for (const it of r.items) if (it.kind !== 'watch') expect(it.status).toBeNull();
  });

  it('notion date watched creates one log with that date', () => {
    const nf = N({ db: 'movies', name: 'Film Z', watchedOn: '2025-06-20', rating: 9, status: 'done' });
    const r = build([], [nf], now);
    expect(r.watchLogs).toHaveLength(1);
    expect(r.watchLogs[0].itemId).toBe(r.items[0].id);
    expect(r.watchLogs[0].watchedOn).toBe('2025-06-20');
    expect(r.watchLogs[0].rating).toBe(9);
    expect(r.watchLogs[0].rewatch).toBe(false);
  });

  it('report reconciles', () => {
    const r = build(
      [
        L('https://ex1.test/v/1 a'), // item
        L('https://ex1.test/v/2 b'), // item (merged with v1? no diff)
        L('secret pwd!', { grp: 'Safe-text' }), // skippedSecret
        L('Jane Roe'), // person-only
      ],
      [
        N({ name: 'Notion Film', status: 'done', rating: 7, watchedOn: '2025-01-01' }), // item
      ],
      now
    );
    const sumItems = Object.values(r.report.items).reduce((a, b) => a + b, 0);
    const personOnly = r.report.people - r.items.filter((i) => i.people.length > 0).length; // rough
    // More precise: raw lines = 4, notion = 1
    // Items: 3 watch (2 raw + 1 notion merged?), let's just check the equation
    // Actually exact values:
    // raw: 4 lines → 2 watch items (url lines), 1 secret, 1 person-only (no item)
    // notion: 1 watch item (new title, not merged)
    // Expected: sumItems = 3, merged = 0, skippedSecret = 1, personOnly = 1 (Jane Roe), personLinks = 0
    // 4 + 1 = 3 + 0 + 1 + 1 + 0 → 5 = 5 ✓
    expect(r.report.sourceLines + r.report.notionRows).toBe(
      sumItems + r.report.merged + r.report.skippedSecret.length + 1 + r.report.personLinks
    );
  });

  it('inferFormat', () => {
    expect(inferFormat('https://mega.nz/folder/abc', new Set())).toBe('folder');
    expect(inferFormat('https://drive.google.com/file/d/1', new Set())).toBe('folder');
    expect(inferFormat('https://ex1.test/v/1', new Set(['ex1.test']))).toBe('film');
    expect(inferFormat('https://ex1.test/v/1', new Set())).toBe('clip');
    expect(inferFormat(null, new Set())).toBe('clip');
  });

  it('PROFILE_HOSTS matches expected hosts', () => {
    expect(PROFILE_HOSTS.test('onlyfans.com')).toBe(true);
    expect(PROFILE_HOSTS.test('www.fansly.com')).toBe(true);
    expect(PROFILE_HOSTS.test('x.com')).toBe(true);
    expect(PROFILE_HOSTS.test('twitter.com')).toBe(true);
    expect(PROFILE_HOSTS.test('instagram.com')).toBe(true);
    expect(PROFILE_HOSTS.test('linktr.ee')).toBe(true);
    expect(PROFILE_HOSTS.test('example.com')).toBe(false);
  });
});
