import { describe, expect, it } from 'vitest';
import { fold, key } from '../lib/fold';
import { canonUrl, linkLabel, normLink, parseLine, siteOf, type RawLine } from '../lib/parse';

const line = (t: string, o: Partial<RawLine> = {}): RawLine => ({ src: 'notepad-a', grp: 'main', nsfw: null, tags: [], t, ...o });
const p = (t: string, o: Partial<RawLine> = {}) => parseLine(line(t, o));

describe('fold', () => {
  it('strips marks, đ, case', () => {
    expect(fold('Vú TO Đẹp')).toBe('vu to dep');
    expect(key('Mara vale')).toBe('maravale');
    expect(key('Vú TO, Đẹp!')).toBe('vutodep');
    expect(key('山野 花子')).toBe('山野花子');
    expect(key('がき')).not.toBe(key('かき'));
  });
});

describe('parseLine', () => {
  it('markdown link with tags', () => {
    const d = p('[Nice clip](https://ex1.test/v/1) a, b');
    expect(d).toMatchObject({ kind: 'video', title: 'Nice clip', url: 'https://ex1.test/v/1', tags: ['a', 'b'] });
  });
  it('label url', () => {
    expect(p('Rainy day clip https://ex1.test/v/3')).toMatchObject({ kind: 'video', title: 'Rainy day clip', url: 'https://ex1.test/v/3' });
    expect(p('Rainy day clip - link: https://ex1.test/v/4').title).toBe('Rainy day clip');
  });
  it('url - person, tag', () => {
    const d = p('https://ex1.test/v/2 - Jane Roe, vu to');
    expect(d.people).toEqual(['Jane Roe']);
    expect(d.tags).toEqual(['vu to']);
  });
  it('bare domain is a site', () => {
    expect(p('ex2.test').kind).toBe('site');
  });
  it('folder hosts', () => {
    expect(p('https://mega.nz/folder/abc').kind).toBe('folder');
  });
  it('codes', () => {
    expect(p('fc2 3692007')).toMatchObject({ kind: 'code', code: 'FC2-PPV-3692007' });
    expect(p('FC2-PPV-1234567').code).toBe('FC2-PPV-1234567');
    expect(p('abc123')).toMatchObject({ kind: 'code', code: 'ABC-123' });
    expect(p('tap 12').kind).not.toBe('code');
    expect(p('tap 123').kind).not.toBe('code');
  });
  it('film thread: status + genre tags', () => {
    const d = p('Phim A', { src: 'discord', ch: '🍿x', grp: '🍿x', film: true, nsfw: false, tags: ['Đã xem', 'Hành động'] });
    expect(d).toMatchObject({ kind: 'film', status: 'Đã xem', tags: ['hành động'], nsfw: false });
  });
  it('query, secret group, notepad url, password-like', () => {
    expect(p('Some title to find', { grp: 'Context tìm sau' }).kind).toBe('query');
    expect(p('anything here', { grp: 'Safe-text' }).secret).toBe(true);
    expect(p('protectedtext.com/x').secret).toBe(true);
    expect(p('Abc123!xyz').secret).toBe(true);
    expect(p('just some words').secret).toBe(false);
    expect(p('abcdefghij').secret).toBe(false);
  });
  it('junk lines', () => {
    for (const t of ['', '   ', '-', 'x'.repeat(2000)]) expect(() => p(t)).not.toThrow();
    for (const t of ['-', 'x'.repeat(2000)]) {
      const d = p(t);
      expect(d.kind).toBe('note');
    }
  });
  it('person name line', () => {
    expect(p('Jane Roe')).toMatchObject({ kind: 'person', people: ['Jane Roe'] });
  });
});

describe('channel from origin', () => {
  it('discord takes the channel name; a notepad takes the source prefix', () => {
    expect(p('https://ex1.test/v/1 a', { src: 'discord', ch: '📍note-nsfw' }).channel).toBe('📍note-nsfw');
    expect(p('https://ex1.test/v/1 a', { src: 'hypernotepad-n_0261abcdef', grp: 'main' }).channel).toBe('hypernotepad');
    expect(p('https://ex1.test/v/1 a', { src: 'protectedtext-purelewd', grp: 'some group' }).channel).toBe('protectedtext');
    expect(p('https://ex1.test/v/1 a', { src: 'discord', ch: '' }).channel).toBe('');
  });
});

describe('urls and sites', () => {
  it('canonUrl collapses mirrors, www, tracking params, trailing slash', () => {
    expect(canonUrl('https://www.clip93.vip/v/1/?utm_source=x')).toBe(canonUrl('https://clip93.cc/v/1'));
    expect(canonUrl('https://vidbox123.com/a')).toBe(canonUrl('https://vidbox.live/a'));
  });
  it('siteOf', () => {
    expect(siteOf('https://clip00.test').key).not.toBe(siteOf('https://clip93.test').key);
    expect(siteOf('https://mega.nz/x')).toMatchObject({ name: 'Mega', folder: true });
  });
  it('yadi.sk and disk.yandex tlds', () => {
    expect(siteOf('https://yadi.sk/d/abc')).toMatchObject({ name: 'Yandex Disk', folder: true });
    expect(siteOf('https://disk.yandex.ru/folder/abc')).toMatchObject({ name: 'Yandex Disk', folder: true });
    expect(siteOf('https://disk.yandex.com/folder/abc')).toMatchObject({ name: 'Yandex Disk', folder: true });
  });
});

describe('person links', () => {
  it('normLink adds https, trims, rejects junk', () => {
    expect(normLink('  sxyprn.net/alyx-star ')).toBe('https://sxyprn.net/alyx-star');
    expect(normLink('http://x.com/a')).toBe('http://x.com/a');
    expect(normLink('not a link')).toBeNull();
    expect(normLink('')).toBeNull();
  });
  it('linkLabel is host + path without www or trailing slash', () => {
    expect(linkLabel('https://www.instagram.com/alyx/')).toBe('instagram.com/alyx');
    expect(linkLabel('https://x.com')).toBe('x.com');
    expect(linkLabel('weird')).toBe('weird');
  });
});
