import { describe, expect, it } from 'vitest';
import { parseCsv, readNotion } from '../lib/notion';

describe('parseCsv', () => {
  it('strips BOM, parses quotes and escaped quotes with commas', () => {
    expect(parseCsv('﻿a,"b,""c"""\n')).toEqual([['a', 'b,"c"']]);
  });

  it('handles newlines inside quoted fields', () => {
    expect(parseCsv('"a\nb",c')).toEqual([['a\nb', 'c']]);
  });
});

describe('readNotion', () => {
  const rows = readNotion('test/fixtures/notion');

  it('reads all _all.csv files and maps rows', () => {
    const movies = rows.filter((r) => r.db === 'movies');
    expect(movies).toHaveLength(2);
    expect(movies[0]).toMatchObject({
      db: 'movies',
      name: 'Disney, Hoạt hình',
      status: 'later',
      rating: 8,
      watchedOn: '2026-11-10',
      tags: ['Disney', 'Hoạt hình'],
    });
    expect(movies[1]).toMatchObject({
      db: 'movies',
      name: 'Phim B',
      status: 'done',
      rating: 6,
      watchedOn: '2026-11-02',
    });
  });

  it('maps shows rows with status and link', () => {
    const shows = rows.filter((r) => r.db === 'shows');
    expect(shows).toHaveLength(1);
    expect(shows[0]).toMatchObject({
      db: 'shows',
      name: 'Phim Show',
      status: 'watching',
      link: 'https://ex1.test/s/1',
      tags: ['Hành động', 'Drama'],
    });
  });

  it('maps youtube rows with date and source as link', () => {
    const yt = rows.filter((r) => r.db === 'youtube');
    expect(yt).toHaveLength(1);
    expect(yt[0]).toMatchObject({
      db: 'youtube',
      name: 'Meme Clip',
      status: 'done',
      watchedOn: '2026-11-15',
      link: 'https://ex1.test/y/1',
      tags: ['Phim lẻ', 'Phim us-uk'],
    });
  });

  it('missing dir returns empty array', () => {
    expect(readNotion('test/fixtures/notion/nonexistent')).toEqual([]);
  });
});