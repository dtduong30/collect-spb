import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/lib/db';
import type { Item } from '@/lib/types';
import { NextRequest } from 'next/server';
import { testDb } from './helpers';
import { checkLinks } from '@/lib/link-check';

process.env.DATABASE_URL = 'postgres://test'; // the mock ignores it

const h = vi.hoisted(() => ({
  db: undefined as unknown as Db,
  after: [] as (() => Promise<void>)[],
}));

vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>();
  return { ...actual, neonDb: () => h.db };
});

vi.mock('@/lib/link-check', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/link-check')>();
  return { ...actual, checkLinks: vi.fn(actual.checkLinks) };
});

// DNS + fetch are stubbed so checkLinks never touches the network in route tests.
vi.mock('node:dns/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:dns/promises')>();
  return { ...actual, lookup: vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]) };
});

vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return { ...actual, after: (fn: () => unknown) => h.after.push(fn as () => Promise<void>) };
});

import { GET as cronGET } from '@/app/api/cron/route';
import { POST as linksPOST } from '@/app/api/links/route';
import { POST as syncPOST } from '@/app/api/sync/route';

const item = (id: string, o: Partial<Item> = {}): Item => ({
  id, kind: 'watch', title: 'clip ' + id, url: null, urlCanon: null, private: false,
  tags: [], people: [], note: '', archived: false, sources: [],
  addedAt: '2026-11-26T10:00:00.000Z', format: null, code: null, status: null, rating: null, keyword: null,
  linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false,
  updatedAt: '2026-11-26T10:00:00.000Z', deletedAt: null, seq: 0, ...o,
});

const T = `insert into items (id, kind, title, url, url_canon, private, tags, people, note, archived, sources, added_at, updated_at, seq,
  format, code, status, rating, keyword, link_state, link_checked_at, link_fail_count, fetched_title, review, deleted_at)
  values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`;

const seed = async (rows: Item[]) => {
  const db = h.db;
  await db.transaction(async (tx) => {
    for (const row of rows) {
      await tx.query(T, [
        row.id, row.kind, row.title, row.url, row.urlCanon, row.private, row.tags, row.people, row.note, row.archived, JSON.stringify(row.sources),
        row.addedAt, row.updatedAt, row.seq ?? 0, row.format, row.code, row.status, row.rating, row.keyword,
        row.linkState ?? null, row.linkCheckedAt ?? null, row.linkFailCount ?? 0, row.fetchedTitle ?? null, row.review ?? false,
        row.deletedAt,
      ]);
    }
    await tx.query(`select setval('change_seq', greatest(coalesce((select max(seq) from items), 0), 1))`);
  });
};

const stripped = async (res: Response) => ({ status: res.status, json: await res.json() });

beforeEach(async () => {
  h.db = await testDb();
  h.after = [];
  vi.mocked(checkLinks).mockClear();
  vi.stubGlobal('fetch', vi.fn(async (_url: string) => new Response('<title>Clip</title>', { status: 200 })));
});

afterEach(() => void vi.unstubAllGlobals());

describe('POST /api/links', () => {
  it('links route rejects 0 and 21 ids', async () => {
    for (const body of [{ ids: [] }, { ids: Array.from({ length: 21 }, (_, i) => `id-${i}`) }]) {
      const res = await stripped(await linksPOST(new NextRequest('http://localhost/api/links', { method: 'POST', body: JSON.stringify(body) })));
      expect(res.status).toBe(400);
      expect(res.json).toHaveProperty('error');
    }
    expect(checkLinks).not.toHaveBeenCalled();
  });

  it('rejects missing, non-array and non-string ids', async () => {
    for (const body of [{}, { ids: 'a' as any }, { ids: ['a', 1 as any] }, { ids: null as any }]) {
      const res = await stripped(await linksPOST(new NextRequest('http://localhost/api/links', { method: 'POST', body: JSON.stringify(body) })));
      expect(res.status).toBe(400);
      expect(res.json).toHaveProperty('error');
    }
  });

  it('links route returns verdict counts', async () => {
    await seed([
      item('a', { url: 'https://pub.test/a', urlCanon: 'pub.test/a' }),
      item('b', { url: 'https://pub.test/b', urlCanon: 'pub.test/b' }),
      item('c', { url: 'https://pub.test/c', urlCanon: 'pub.test/c' }),
    ]);

    const fetchMock = globalThis.fetch as any;
    fetchMock
      .mockImplementationOnce((u: string) => u.endsWith('/a') ? new Response('<title>Alive Clip</title>', { status: 200 }) : undefined as any)
      .mockImplementationOnce(() => new Response('', { status: 404 }))
      .mockImplementationOnce(() => new Response('', { status: 500 }));

    const res = await stripped(await linksPOST(new NextRequest('http://localhost/api/links', { method: 'POST', body: JSON.stringify({ ids: ['a', 'b', 'c'] }) })));
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ alive: 1, dead: 1, unknown: 1 });
    expect(checkLinks).toHaveBeenCalledWith(h.db, ['a', 'b', 'c'], 20);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('GET /api/cron', () => {
  it('cron route checks at most 90', async () => {
    const res = await stripped(await cronGET());
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ link_check: { alive: 0, dead: 0, unknown: 0 }, purged: 0 });
    expect(checkLinks).toHaveBeenCalledTimes(1);
    expect(checkLinks).toHaveBeenCalledWith(h.db, 'cron', 90);
  });
});

describe('POST /api/sync', () => {
  it('checks new items in after()', async () => {
    const res = await stripped(await syncPOST(new NextRequest('http://localhost/api/sync', {
      method: 'POST',
      body: JSON.stringify({ cursor: 0, changes: [{ table: 'items', row: item('a', { url: 'https://pub.test/a', urlCanon: 'pub.test/a', status: 'later' }) }] }),
    })));
    expect(res.status).toBe(200);
    expect(h.after).toHaveLength(1);
    await h.after[0]();
    expect(checkLinks).toHaveBeenCalledTimes(1);
    expect(checkLinks).toHaveBeenCalledWith(h.db, ['a'], 10, { newIds: ['a'] });
  });
});