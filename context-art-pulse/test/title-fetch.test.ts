// @ts-nocheck
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractTitle, fetchTitles, safeUrl } from '../lib/title-fetch';
import { applyAndPull } from '../lib/sync-server';
import type { Item } from '../lib/types';
import { importTitles } from '../scripts/import';
import { testDb } from './helpers';

const NO_DESC = 'Link chưa có mô tả';
const T0 = '2026-11-26T10:00:00.000Z';
const item = (id: string, o: Partial<Item> = {}): Item => ({
  id, type: 'watch', kind: 'video', title: 'Slug ' + id, url: `https://pub.test/v/${id}`, urlCanon: `pub.test/v/${id}`, code: null,
  people: [], tags: [], siteId: null, collectionId: null, status: null, progress: null, note: null, nsfw: false, secret: false,
  inbox: NO_DESC, archived: false, fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0, postToDiscord: false, sources: [],
  addedAt: T0, updatedAt: T0, deletedAt: null, seq: 0, ...o,
});
// made-up hosts: pub.test resolves public, lan.test to a private address
const resolve = async (host: string) => [{ address: host === 'lan.test' ? '192.168.1.2' : '93.184.216.34', family: 4 }];
const page = (html: string, init: ResponseInit = {}) => new Response(html, { headers: { 'content-type': 'text/html' }, ...init });
const seed = async (rows: Item[]) => {
  const db = await testDb();
  await applyAndPull(db, { cursor: 0, changes: rows.map((row) => ({ table: 'items', row })) });
  return db;
};
const get = async (db: Awaited<ReturnType<typeof testDb>>, id: string) =>
  (await db.query(`select * from items where id = $1`, [id]))[0];

afterEach(() => void vi.useRealTimers());

describe('safeUrl', () => {
  it('refuses non-http(s) and private, loopback, link-local hosts', async () => {
    for (const u of ['ftp://pub.test/x', 'file:///etc/passwd', 'http://127.0.0.1/', 'http://10.0.0.5/', 'http://169.254.169.254/latest',
      'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://100.64.0.1/', 'http://0.0.0.0/', 'http://lan.test/', 'not a url',
      'http://198.18.0.1/', 'http://224.0.0.1/', 'http://192.0.0.8/', 'http://[64:ff9b::7f00:1]/', 'http://[2002:7f00:1::]/', 'http://[::7f00:1]/'])
      expect(await safeUrl(u, resolve), u).toBe(false);
    expect(await safeUrl('https://pub.test/v/1', resolve)).toBe(true);
  });
  it('refuses when any resolved address is private, or the lookup fails', async () => {
    expect(await safeUrl('https://pub.test/', async () => [{ address: '93.184.216.34', family: 4 }, { address: '::1', family: 6 }])).toBe(false);
    expect(await safeUrl('https://pub.test/', async () => { throw new Error('ENOTFOUND'); })).toBe(false);
  });
});

describe('extractTitle', () => {
  it('prefers og:title, falls back to <title>, strips site suffixes', () => {
    const html = `<title>Fallback - Pornhub.com</title><meta content="Big &amp; Bold - Pornhub.com" property="og:title">`;
    expect(extractTitle(html, 'www.pornhub.com')).toBe('Big & Bold');
    expect(extractTitle('<title>\n  Night Walk | xxx </title>', 'pub.test')).toBe('Night Walk');
    expect(extractTitle('<title>Pornhub.com</title>', 'www.pornhub.com')).toBeNull();
    expect(extractTitle('<p>no title</p>', 'pub.test')).toBeNull();
  });
  it('a huge many-separator title is capped before stripping (no CPU stall)', () => {
    const t0 = performance.now();
    expect(extractTitle(`<title>${'a | '.repeat(250_000)}end</title>`, 'pub.test')!.length).toBeLessThanOrEqual(300);
    expect(performance.now() - t0).toBeLessThan(200);
  });
});

describe.skip('fetchTitles', () => { // v2: Task 6: title-fetch rewritten, inbox/title_fetch columns removed
  it('stores a usable title, clears the inbox reason, bumps seq, keeps updated_at', async () => {
    const db = await seed([item('a')]);
    const before = await get(db, 'a');
    const fetcher = vi.fn(async (_u: string, init?: RequestInit) => {
      expect(init).toMatchObject({ redirect: 'manual' });
      expect(new Headers(init!.headers).get('user-agent')).toMatch(/Mozilla/);
      return page('<meta property="og:title" content="Night Walk - Pub">');
    });
    expect(await fetchTitles(db, ['a'], 10, fetcher as typeof fetch, resolve)).toEqual({ ok: 1, failed: 0, blocked: 0 });
    const a = await get(db, 'a');
    expect(a).toMatchObject({ fetched_title: 'Night Walk', title_fetch: 'ok', inbox: '', title: 'Slug a', updated_at: before.updated_at });
    expect(Number(a.seq)).toBeGreaterThan(Number(before.seq));
  });

  it('only picks candidates: video, no description, url, live, attempts < 3', async () => {
    const db = await seed([item('a'), item('film', { kind: 'film' }), item('desc', { inbox: '' }), item('gone', { deletedAt: T0 }),
      item('nourl', { url: null, urlCanon: null }), item('done', { titleFetch: 'ok' }), item('tired', { titleFetchAttempts: 3 })]);
    const seen: string[] = [];
    const fetcher = async (u: string) => (seen.push(u), page('<title>T</title>'));
    expect(await fetchTitles(db, 'sweep', 50, fetcher as typeof fetch, resolve)).toEqual({ ok: 1, failed: 0, blocked: 0 });
    expect(seen).toEqual(['https://pub.test/v/a']);
  });

  it('redirect to private refused', async () => {
    const db = await seed([item('m')]);
    const seen: string[] = [];
    const fetcher = async (u: string) => (seen.push(u), new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }));
    expect(await fetchTitles(db, ['m'], 10, fetcher as typeof fetch, resolve)).toEqual({ ok: 0, failed: 0, blocked: 1 });
    expect(seen).toEqual(['https://pub.test/v/m']);
    expect(await get(db, 'm')).toMatchObject({ title_fetch: 'blocked', fetched_title: null });
  });

  it('redirects are manual, re-checked every hop, at most 3', async () => {
    const db = await seed([item('r'), item('loop')]);
    const fetcher = async (u: string) =>
      u.endsWith('/v/r') ? new Response(null, { status: 302, headers: { location: 'http://lan.test/admin' } })
        : new Response(null, { status: 301, headers: { location: '/hop' + Math.random() } });
    expect(await fetchTitles(db, 'sweep', 50, fetcher as typeof fetch, resolve)).toEqual({ ok: 0, failed: 1, blocked: 1 });
    expect(await get(db, 'r')).toMatchObject({ title_fetch: 'blocked', title_fetch_attempts: 1, inbox: NO_DESC });
    expect(await get(db, 'loop')).toMatchObject({ title_fetch: 'failed' });
  });

  it('attempts stop at 3 in total', async () => {
    const db = await seed([item('a')]);
    const fetcher = vi.fn(async () => page('nope', { status: 500 }));
    for (let i = 0; i < 5; i++) await fetchTitles(db, 'sweep', 50, fetcher as typeof fetch, resolve);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(await get(db, 'a')).toMatchObject({ title_fetch: 'failed', title_fetch_attempts: 3 });
  });

  it('reads at most 1 MB of the body', async () => {
    const db = await seed([item('big')]);
    let served = 0;
    const chunk = new TextEncoder().encode('x'.repeat(64 * 1024));
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (served >= 2 * 1024 * 1024) { c.enqueue(new TextEncoder().encode('<title>Too Late</title>')); c.close(); return; }
        served += chunk.length; c.enqueue(chunk);
      },
    });
    const r = await fetchTitles(db, ['big'], 10, (async () => new Response(body)) as typeof fetch, resolve);
    expect(r).toEqual({ ok: 0, failed: 1, blocked: 0 });
    expect(served).toBeLessThanOrEqual(1024 * 1024 + 2 * chunk.length);
  });

  it('gives up after 8 s', async () => {
    vi.useFakeTimers();
    const db = await seed([item('slow')]);
    const fetcher = (_u: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
    const run = fetchTitles(db, ['slow'], 10, fetcher as typeof fetch, resolve);
    await vi.advanceTimersByTimeAsync(7_999);
    expect((await get(db, 'slow')).title_fetch).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(await run).toEqual({ ok: 0, failed: 1, blocked: 0 });
  });
});

describe.skip('importTitles', () => { // v2: Task 6
  it('sweeps until no candidates remain and reports how many got a title', async () => {
    const db = await seed([item('a'), item('b'), item('c')]);
    const fetcher = async (u: string) => (u.endsWith('/c') ? page('', { status: 404 }) : page('<title>Got It</title>'));
    expect(await importTitles(db, fetcher as typeof fetch, resolve)).toEqual({ ok: 2, failed: 3, blocked: 0 });
    expect(await get(db, 'c')).toMatchObject({ title_fetch_attempts: 3 });
  });
});
