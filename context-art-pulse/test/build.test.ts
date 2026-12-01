// @ts-nocheck
import { describe, expect, it } from 'vitest';
import { build, personId, similar } from '../lib/build';
import { fromSql, toSql } from '../lib/types';
import type { RawLine } from '../lib/parse';

const now = new Date('2026-11-26T00:00:00Z');
const L = (t: string, o: Partial<RawLine> = {}): RawLine => ({ src: 'notepad-a', grp: 'main', nsfw: null, tags: [], t, ...o });

describe('build', () => {
  it('mirror urls merge into one item with both sources', () => {
    const r = build([L('https://www.clip93.vip/v/1/?utm_source=x a'), L('https://clip93.cc/v/1 b')], now);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].sources).toHaveLength(2);
    expect(r.items[0].tags.sort()).toEqual(['t_a', 't_b']);
    expect(r.stats.merged).toBe(1);
  });
  it('same code merges', () => {
    const r = build([L('abc-123'), L('ABC123')], now);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].code).toBe('ABC-123');
  });
  it('people collapse by folded key', () => {
    const r = build([L('https://ex1.test/v/1 - Mara vale'), L('https://ex1.test/v/2 - Mara Vale')], now);
    expect(r.people.map((p) => p.id)).toEqual(['p_maravale']);
    expect(personId('Mara Vale')).toBe('p_maravale');
    expect(r.items.every((i) => i.people[0] === 'p_maravale')).toBe(true);
  });
  it.skip('spelling with diacritics wins', () => { // v2: Task 5
    const r = build([L('https://ex1.test/v/1 - vu to'), L('https://ex1.test/v/2 - vú to')], now);
    expect(r.tags).toHaveLength(1);
    expect(r.tags[0]).toMatchObject({ id: 't_vuto', name: 'vú to', grp: 'body' });
  });
  it('added_at: discord ts, later notepad line is newer', () => {
    const ts = '2025-05-27T09:10:38.208000+00:00';
    const r = build([L('https://ex1.test/v/1 a'), L('https://ex1.test/v/2 b'), L('https://ex1.test/v/3 c', { src: 'discord', ts })], now);
    const at = (u: string) => r.items.find((i) => i.url === u)!.addedAt;
    expect(at('https://ex1.test/v/2') > at('https://ex1.test/v/1')).toBe(true);
    expect(new Date(at('https://ex1.test/v/3')).toISOString()).toBe(new Date(ts).toISOString());
  });
  it('suggestions: typos yes, combos no', () => {
    expect(similar('Lia Varkova', 'Lia Varcova')).toBeGreaterThanOrEqual(0.72);
    const r = build([L('https://ex1.test/v/1 - Lia Varkova'), L('https://ex1.test/v/2 - Lia Varcova'),
      L('https://ex1.test/v/3 đít to'), L('https://ex1.test/v/4 đít to vú to')], now);
    expect(r.suggestions).toContainEqual(expect.objectContaining({ kind: 'person', a: 'p_liavarkova', b: 'p_liavarcova' }));
    expect(r.suggestions.some((s) => s.kind === 'tag')).toBe(false);
  });
  it('a pỏn-corn performer thread line belongs to that person', () => {
    const r = build([L('https://ex1.test/v/5 demo', { src: 'discord', ch: 'pỏn-corn', grp: 'Alyx Star', nsfw: true, perfThread: true, threadId: 'th9' })], now);
    expect(r.people.map((p) => p.id)).toEqual(['p_alyxstar']);
    expect(r.items[0].people).toEqual(['p_alyxstar']);
    expect(r.links.personThreads).toEqual([{ personId: 'p_alyxstar', threadId: 'th9' }]);
  });
  it('bare person-name lines become people, not items', () => {
    const r = build([L('Jane Roe'), L('https://ex1.test/v/1 a')], now);
    expect(r.items).toHaveLength(1);
    expect(r.people.map((p) => p.id)).toEqual(['p_janeroe']);
  });
  it('ids are deterministic across runs', () => {
    const a = build([L('https://ex1.test/v/1 a')], now), b = build([L('https://ex1.test/v/1 a')], new Date());
    expect(a.items[0].id).toBe(b.items[0].id);
    expect(a.items[0].id).toMatch(/^i_[0-9a-z]{26}$/);
  });
  it.skip('entities: sites, collections, inbox stats', () => { // v2: Task 5
    const r = build([L('https://ex1.test/v/1 a', { grp: 'Lost tape' }), L('-')], now);
    expect(r.sites).toEqual([expect.objectContaining({ id: 's_ex1', domains: ['ex1.test'], nsfw: true })]);
    expect(r.collections.map((c) => c.name).sort()).toEqual(['Lost tape', 'notepad-a']);
    expect(r.stats.inbox).toEqual({ 'Không rõ là gì': 1 });
  });
  it.skip('every collection carries the channel it came from', () => { // v2: Task 5
    const r = build([
      L('https://ex1.test/v/1 a', { src: 'discord', ch: '📍note-nsfw', grp: '📍note-nsfw' }),
      L('https://ex1.test/v/2 b', { src: 'hypernotepad-n_0261abcdef', grp: 'main' }),
    ], now);
    const byName = new Map(r.collections.map((c) => [c.name, c.channel]));
    expect(byName.get('note-nsfw')).toBe('📍note-nsfw');
    expect(byName.get('hypernotepad 0261')).toBe('hypernotepad');
    expect(r.collections.every((c) => c.channel !== '')).toBe(true);
  });
  it.skip('same thread name in two channels is one collection, with the first seen channel', () => { // v2: Task 5
    const r = build([
      L('https://ex1.test/v/1 a', { src: 'discord', ch: 'chan-one', grp: 'Same Thread' }),
      L('https://ex1.test/v/2 b', { src: 'discord', ch: 'chan-two', grp: 'Same Thread' }),
    ], now);
    expect(r.collections).toHaveLength(1);
    expect(r.collections[0]).toMatchObject({ id: 'c_samethread', name: 'Same Thread', channel: 'chan-one' });
  });
  it('toSql / fromSql round trip', () => {
    const it0 = build([L('https://ex1.test/v/1 a')], now).items[0];
    const row = toSql('items', it0);
    expect(row).toHaveProperty('url_canon');
    expect(fromSql('items', { ...row, sources: JSON.parse(row.sources as string) })).toEqual(it0);
  });
  it('titles with no [a-z0-9] stay separate items', () => {
    const q = { grp: 'Context tìm sau' };
    const r = build([L('山野花子', q), L('川口月子', q), L('かき', q), L('がき', q), L('🇻🇳'), L('🔞 🇻🇳'), L('----'), L('||')], now);
    expect(r.items.map((i) => i.title).sort()).toEqual(['----', '||', 'かき', 'がき', '山野花子', '川口月子', '🇻🇳', '🔞 🇻🇳'].sort());
    expect(r.stats.merged).toBe(0);
  });
  it('same non-Latin title still merges; Latin dedupe unchanged', () => {
    const q = { grp: 'Context tìm sau' };
    expect(build([L('山野花子', q), L('山野花子 ', q)], now).items).toHaveLength(1);
    expect(build([L('🇻🇳'), L('🇻🇳')], now).items).toHaveLength(1);
    expect(build([L('Đít To!', q), L('dit to', q)], now).items).toHaveLength(1);
  });
});
