import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Item } from '../lib/types';
import { checkLinks, classify, extractTitle, nextState, probe, reviewAfter, safeUrl } from '../lib/link-check';
import { testDb } from './helpers';

const T0 = '2026-11-26T10:00:00.000Z';
const item = (id: string, o: Partial<Item> = {}): Item => ({
  id, kind: 'watch', title: 'slug ' + id, url: `https://pub.test/v/${id}`, urlCanon: `pub.test/v/${id}`, private: false,
  tags: [], people: [], note: '', archived: false, sources: [],
  addedAt: T0, format: null, code: null, status: null, rating: null, keyword: null,
  linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false,
  updatedAt: T0, deletedAt: null, seq: 0, ...o,
});
const resolve = async (host: string) => [
  { address: host === 'lan.test' ? '192.168.1.2' : '93.184.216.34', family: 4 },
];
const page = (html: string, init: ResponseInit = {}) =>
  new Response(html, { headers: { 'content-type': 'text/html' }, ...init });
const seed = async (rows: Item[]) => {
  const db = await testDb();
  await db.transaction(async (tx) => {
    for (const row of rows) {
      await tx.query(
        `insert into items (id, kind, title, url, url_canon, private, tags, people, note, archived, sources, added_at, updated_at, seq,
          format, code, status, rating, keyword, link_state, link_checked_at, link_fail_count, fetched_title, review, deleted_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
        [row.id, row.kind, row.title, row.url, row.urlCanon, row.private, row.tags, row.people, row.note, row.archived, JSON.stringify(row.sources),
          row.addedAt, row.updatedAt, row.seq ?? 0, row.format, row.code, row.status, row.rating, row.keyword,
          row.linkState ?? null, row.linkCheckedAt ?? null, row.linkFailCount ?? 0, row.fetchedTitle ?? null, row.review ?? false,
          row.deletedAt]
      );
    }
    // nextval must stay ahead of manually-seeded seq values (production: seq always comes from nextval)
    await tx.query(`select setval('change_seq', greatest(coalesce((select max(seq) from items), 0), 1))`);
  });
  return db;
};
const get = async (db: Awaited<ReturnType<typeof testDb>>, id: string) => {
  const row = (await db.query(`select * from items where id = $1`, [id]))[0];
  for (const k of Object.keys(row)) if (row[k] instanceof Date) row[k] = row[k].toISOString();
  return row;
};
const probeOf = (o: Partial<Parameters<typeof classify>[1]>): Parameters<typeof classify>[1] =>
  ({ status: 200, finalUrl: 'https://pub.test/v/1', title: 'Some clip', challenge: false, error: null, ...o });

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
    const html = '<title>Fallback - Pornhub.com</title><meta content="Big & Bold - Pornhub.com" property="og:title">';
    expect(extractTitle(html, 'www.pornhub.com')).toBe('Big & Bold');
    expect(extractTitle('<title>\n  Night Walk | xxx </title>', 'pub.test')).toBe('Night Walk');
    expect(extractTitle('<title>Pornhub.com</title>', 'www.pornhub.com')).toBeNull();
    expect(extractTitle('<p>no title</p>', 'pub.test')).toBeNull();
  });
  it('a huge many-separator title is capped before stripping (no CPU stall)', () => {
    const t0 = performance.now();
    expect(extractTitle('<title>' + 'a | '.repeat(250000) + 'end</title>', 'pub.test')!.length).toBeLessThanOrEqual(300);
    expect(performance.now() - t0).toBeLessThan(200);
  });
});

describe('classify', () => {
  it('404 and 410 are dead', () => {
    expect(classify('https://pub.test/v/1', probeOf({ status: 404, title: null }))).toBe('dead');
    expect(classify('https://pub.test/v/1', probeOf({ status: 410, title: null }))).toBe('dead');
  });
  it('DNS not found and other dead codes are dead', () => {
    for (const error of ['ENOTFOUND', 'ECONNREFUSED', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID'])
      expect(classify('https://pub.test/v/1', probeOf({ status: 0, finalUrl: '', title: null, error })), error).toBe('dead');
  });
  it('2xx with a removed/disabled/blocked title is dead (soft 404)', () => {
    expect(classify('https://pub.test/v/1', probeOf({ title: 'Video Disabled - Pornhub.com' }))).toBe('dead');
    expect(classify('https://pub.test/v/1', probeOf({ title: 'Link blocked - Yandex Disk' }))).toBe('dead');
    expect(classify('https://pub.test/v/1', probeOf({ title: 'Page Not Found' }))).toBe('dead');
    expect(classify('https://pub.test/v/1', probeOf({ title: 'This video was removed' }))).toBe('dead');
    expect(classify('https://pub.test/v/1', probeOf({ title: 'Video khong ton tai' }))).toBe('dead');
    expect(classify('https://pub.test/v/1', probeOf({ title: 'Da bi xoa' }))).toBe('dead');
    expect(classify('https://pub.test/v/1', probeOf({ title: 'Unavailable' }))).toBe('dead');
  });
  it('403 with a challenge is unknown, not dead', () => {
    expect(classify('https://pub.test/v/1', probeOf({ status: 403, title: 'Just a moment...', challenge: true }))).toBe('unknown');
  });
  it('401, 403 and 5xx are unknown', () => {
    expect(classify('https://pub.test/v/1', probeOf({ status: 401, title: null }))).toBe('unknown');
    expect(classify('https://pub.test/v/1', probeOf({ status: 403, title: 'Forbidden' }))).toBe('unknown');
    expect(classify('https://pub.test/v/1', probeOf({ status: 500, title: null }))).toBe('unknown');
    expect(classify('https://pub.test/v/1', probeOf({ status: 503, title: null }))).toBe('unknown');
  });
  it('timeouts and other errors are unknown', () => {
    expect(classify('https://pub.test/v/1', probeOf({ status: 0, finalUrl: '', title: null, error: 'timeout' }))).toBe('unknown');
    expect(classify('https://pub.test/v/1', probeOf({ status: 0, finalUrl: '', title: null, error: 'EAI_AGAIN' }))).toBe('unknown');
  });
  it('other folder hosts with a real title are alive', () => {
    expect(classify('https://drive.google.com/drive/folders/x', probeOf({ finalUrl: 'https://drive.google.com/drive/folders/x', title: 'Kay - Google Drive' }))).toBe('alive');
  });

  it('mega.nz is unknown (an SPA shell, never a title)', () => {
    expect(classify('https://mega.nz/folder/x', probeOf({ finalUrl: 'https://mega.nz/folder/x', title: 'Mega' }))).toBe('unknown');
    expect(classify('https://mega.nz/file/AbCd', probeOf({ finalUrl: 'https://mega.nz/file/AbCd', title: '' }))).toBe('unknown');
  });
  it('a redirect to another host root is dead, a deeper hop is not', () => {
    expect(classify('https://a.com/v/1', probeOf({ finalUrl: 'https://b.com/', title: 'Home' }))).toBe('dead');
    expect(classify('https://a.com/v/1', probeOf({ finalUrl: 'https://b.com/' }))).toBe('dead');
    expect(classify('https://a.com/v/1', probeOf({ finalUrl: 'https://b.com/watch/2', title: 'Nice' }))).toBe('alive');
    expect(classify('https://a.com/v/1', probeOf({ finalUrl: 'https://a.com/', title: 'Home' }))).toBe('alive');
  });
  it('empty or null title on 2xx is unknown, a real one is alive', () => {
    expect(classify('https://pub.test/v/1', probeOf({ title: null }))).toBe('unknown');
    expect(classify('https://pub.test/v/1', probeOf({ title: '  ' }))).toBe('unknown');
    expect(classify('https://pub.test/v/1', probeOf({ title: 'Some clip' }))).toBe('alive');
  });
});

describe('nextState', () => {
  const now = new Date('2026-12-01T12:00:00.000Z');
  const ago = (h: number) => new Date(now.getTime() - h * 3600000).toISOString();
  const prev = (o: Partial<{ linkState: Item['linkState']; linkFailCount: number; linkCheckedAt: string | null }> = {}) =>
    ({ linkState: null, linkFailCount: 0, linkCheckedAt: null, ...o });

  it('import mode applies the verdict directly', () => {
    expect(nextState(prev(), 'dead', 'import', now)).toEqual({ linkState: 'dead', linkFailCount: 1 });
    expect(nextState(prev(), 'alive', 'import', now)).toEqual({ linkState: 'alive', linkFailCount: 0 });
    expect(nextState(prev(), 'unknown', 'import', now)).toEqual({ linkState: 'unknown', linkFailCount: 0 });
  });
  it('ongoing: a first dead is unknown with fail_count 1', () => {
    expect(nextState(prev({ linkState: 'alive', linkCheckedAt: ago(25) }), 'dead', 'ongoing', now))
      .toEqual({ linkState: 'unknown', linkFailCount: 1 });
  });
  it('ongoing: a second dead 25 h later is dead', () => {
    expect(nextState(prev({ linkState: 'unknown', linkFailCount: 1, linkCheckedAt: ago(25) }), 'dead', 'ongoing', now))
      .toEqual({ linkState: 'dead', linkFailCount: 2 });
  });
  it('ongoing: a second dead only 2 h later is unknown (2 strikes must be a day apart)', () => {
    expect(nextState(prev({ linkState: 'unknown', linkFailCount: 1, linkCheckedAt: ago(2) }), 'dead', 'ongoing', now))
      .toEqual({ linkState: 'unknown', linkFailCount: 2 });
  });
  it('ongoing: an alive result resets the count', () => {
    expect(nextState(prev({ linkState: 'dead', linkFailCount: 2, linkCheckedAt: ago(48) }), 'alive', 'ongoing', now))
      .toEqual({ linkState: 'alive', linkFailCount: 0 });
  });
  it('ongoing: an unknown result leaves the count alone', () => {
    expect(nextState(prev({ linkState: 'alive', linkFailCount: 0, linkCheckedAt: ago(1) }), 'unknown', 'ongoing', now))
      .toEqual({ linkState: 'unknown', linkFailCount: 0 });
    expect(nextState(prev({ linkState: 'unknown', linkFailCount: 1, linkCheckedAt: ago(1) }), 'unknown', 'ongoing', now))
      .toEqual({ linkState: 'unknown', linkFailCount: 1 });
  });
  it('ongoing: a first dead with no previous check is still unknown', () => {
    expect(nextState(prev(), 'dead', 'ongoing', now)).toEqual({ linkState: 'unknown', linkFailCount: 1 });
  });
});

describe('reviewAfter', () => {
  const mk = (o: Partial<Item> = {}) => ({ kind: 'watch', status: 'later', review: false, ...o } as Pick<Item, 'kind' | 'status' | 'review'>);
  it('a later or watching item that turns dead goes to review', () => {
    expect(reviewAfter(mk({ status: 'later' }), 'alive', 'dead', false)).toBe(true);
    expect(reviewAfter(mk({ status: 'watching' }), 'unknown', 'dead', false)).toBe(true);
    expect(reviewAfter(mk({ status: 'later' }), null, 'dead', false)).toBe(true);
  });
  it('a done item that turns dead stays as it was', () => {
    expect(reviewAfter(mk({ status: 'done' }), 'alive', 'dead', false)).toBe(false);
  });
  it('unknown never sets review', () => {
    expect(reviewAfter(mk({ status: 'later' }), 'alive', 'unknown', false)).toBe(false);
    expect(reviewAfter(mk({ status: 'watching' }), 'dead', 'unknown', false)).toBe(false);
  });
  it('a new item whose first check is dead goes to review', () => {
    expect(reviewAfter(mk({ status: 'later' }), null, 'dead', true)).toBe(true);
    expect(reviewAfter(mk({ status: 'later' }), null, 'alive', true)).toBe(false);
    expect(reviewAfter(mk({ status: 'later' }), null, 'unknown', true)).toBe(false);
  });
  it('review is otherwise unchanged', () => {
    expect(reviewAfter(mk({ status: 'done', review: true }), 'alive', 'dead', false)).toBe(true);
    expect(reviewAfter(mk({ status: 'later' }), 'dead', 'dead', false)).toBe(false);
  });
});

describe('probe', () => {
  it('reads the status, the final url and the title, with a browser UA', async () => {
    const fetcher = vi.fn(async (_u: string, init?: RequestInit) => {
      expect(new Headers(init!.headers).get('user-agent')).toMatch(/Mozilla/);
      return page('<title>Test Clip</title>', { status: 200 });
    });
    expect(await probe('https://pub.test/v/1', fetcher as typeof fetch, resolve))
      .toEqual({ status: 200, finalUrl: 'https://pub.test/v/1', title: 'Test Clip', challenge: false, error: null });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('follows up to 3 guarded redirects, then gives up', async () => {
    const seen: string[] = [];
    const fetcher = async (u: string) => (seen.push(u), new Response(null, { status: 302, headers: { location: '/hop' + Math.random() } }));
    const p = await probe('https://pub.test/v/1', fetcher as typeof fetch, resolve);
    expect(p.error).toMatch(/redirect/i);
    expect(seen).toHaveLength(4);
  });
  it('follows a hop and reports the final url', async () => {
    let n = 0;
    const fetcher = async (u: string) => (n++ === 0
      ? page('', { status: 301, headers: { location: 'https://pub.test/v/2' } })
      : page('<title>Final</title>', { status: 200 }));
    expect(await probe('https://pub.test/v/1', fetcher as typeof fetch, resolve))
      .toMatchObject({ status: 200, finalUrl: 'https://pub.test/v/2', title: 'Final' });
  });
  it('refuses a private host without fetching it', async () => {
    const fetcher = vi.fn(async () => page('x'));
    expect(await probe('http://127.0.0.1/', fetcher as typeof fetch, resolve)).toMatchObject({ status: 0, error: 'blocked' });
    expect(await probe('http://lan.test/', fetcher as typeof fetch, resolve)).toMatchObject({ status: 0, error: 'blocked' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('refuses a redirect into a private ip', async () => {
    const fetcher = async () => page('', { status: 302, headers: { location: 'http://169.254.169.254/' } });
    expect(await probe('https://pub.test/v/1', fetcher as typeof fetch, resolve)).toMatchObject({ status: 0, error: 'blocked' });
  });
  it('a 404 carries no error and no title', async () => {
    const fetcher = async () => page('', { status: 404 });
    expect(await probe('https://pub.test/v/1', fetcher as typeof fetch, resolve))
      .toMatchObject({ status: 404, finalUrl: 'https://pub.test/v/1', title: null, challenge: false, error: null });
  });
  it('a dead code is reported as the error', async () => {
    const fetcher = async () => { throw Object.assign(new Error('getaddrinfo'), { cause: { code: 'ENOTFOUND' } }); };
    expect(await probe('https://pub.test/v/1', fetcher as typeof fetch, resolve)).toMatchObject({ status: 0, error: 'ENOTFOUND' });
  });
  it('gives up after 15 s', async () => {
    vi.useFakeTimers();
    const fetcher = (_u: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
    const run = probe('https://pub.test/v/1', fetcher as typeof fetch, resolve);
    await vi.advanceTimersByTimeAsync(14999);
    await vi.advanceTimersByTimeAsync(1);
    expect(await run).toMatchObject({ status: 0, error: 'timeout' });
  });
  it('reads at most 200 KB of the body', async () => {
    let served = 0;
    const chunk = new TextEncoder().encode('x'.repeat(64 * 1024));
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (served >= 2 * 1024 * 1024) { c.enqueue(new TextEncoder().encode('<title>Too Late</title>')); c.close(); return; }
        served += chunk.length; c.enqueue(chunk);
      },
    });
    const fetcher = async () => new Response(body, { status: 200 });
    await probe('https://pub.test/v/1', fetcher as typeof fetch, resolve);
    expect(served).toBeLessThanOrEqual(200 * 1024 + 2 * chunk.length);
  });
});

describe('checkLinks', () => {
  it('cron picks the pending strikes first, then the oldest link_checked_at, and stops at limit', async () => {
    const db = await seed([
      item('a', { linkState: 'alive', linkFailCount: 0, linkCheckedAt: '2026-11-20T00:00:00.000Z' }),
      item('b', { linkState: 'unknown', linkFailCount: 1, linkCheckedAt: '2026-11-25T00:00:00.000Z' }),
      item('c', { linkState: 'alive', linkFailCount: 0, linkCheckedAt: '2026-11-15T00:00:00.000Z' }),
      item('d', { linkState: 'unknown', linkFailCount: 1, linkCheckedAt: '2026-11-28T00:00:00.000Z' }),
      item('e', { archived: true, linkState: 'alive', linkFailCount: 0, linkCheckedAt: '2026-11-10T00:00:00.000Z' }),
      item('f', { deletedAt: T0, linkState: 'alive', linkFailCount: 0, linkCheckedAt: '2026-11-10T00:00:00.000Z' }),
    ]);
    const seen: string[] = [];
    const fetcher = async (u: string) => {
      seen.push(u);
      return /\/[bd]$/.test(u) ? page('<title>Video Disabled</title>') : page('<title>Alive Clip</title>');
    };
    expect(await checkLinks(db, 'cron', 3, { fetcher: fetcher as typeof fetch, resolve, now: new Date('2026-12-01T12:00:00.000Z') }))
      .toEqual({ alive: 1, dead: 2, unknown: 0 });
    expect(seen.sort()).toEqual(['https://pub.test/v/b', 'https://pub.test/v/c', 'https://pub.test/v/d']);
    expect(await get(db, 'b')).toMatchObject({ link_state: 'dead', link_fail_count: 2 });
    expect(await get(db, 'd')).toMatchObject({ link_state: 'dead', link_fail_count: 2 });
    expect(await get(db, 'c')).toMatchObject({ link_state: 'alive', link_fail_count: 0 });
    expect(await get(db, 'a')).toMatchObject({ link_checked_at: '2026-11-20T00:00:00.000Z' });
    expect(await get(db, 'e')).toMatchObject({ link_checked_at: '2026-11-10T00:00:00.000Z' });
  });

  it('runs at most 8 at a time and at most 2 per host', async () => {
    const db = await seed([
      item('a1', { url: 'https://host1.test/a1' }), item('a2', { url: 'https://host1.test/a2' }), item('a3', { url: 'https://host1.test/a3' }),
      item('b1', { url: 'https://host2.test/b1' }), item('b2', { url: 'https://host2.test/b2' }),
      item('c1', { url: 'https://host3.test/c1' }), item('c2', { url: 'https://host3.test/c2' }),
      item('d1', { url: 'https://host4.test/d1' }), item('d2', { url: 'https://host4.test/d2' }),
      item('e1', { url: 'https://host5.test/e1' }),
    ]);
    let inFlight = 0, maxInFlight = 0;
    const hostInFlight = new Map<string, number>();
    const maxHost = new Map<string, number>();
    const fetcher = async (u: string) => {
      const h = new URL(u).hostname;
      const cur = (hostInFlight.get(h) || 0) + 1;
      hostInFlight.set(h, cur);
      maxHost.set(h, Math.max(maxHost.get(h) || 0, cur));
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight--; hostInFlight.set(h, cur - 1);
      return page('<title>Clip</title>');
    };
    await checkLinks(db, 'cron', 10, { fetcher: fetcher as typeof fetch, resolve, now: new Date() });
    expect(maxInFlight).toBeLessThanOrEqual(8);
    for (const h of ['host1.test', 'host2.test', 'host3.test', 'host4.test', 'host5.test'])
      expect(maxHost.get(h), h).toBeLessThanOrEqual(2);
  });

  it('writes the server-owned columns and review, bumps seq, leaves updated_at alone', async () => {
    const db = await seed([
      item('a', { linkState: 'unknown', linkFailCount: 1, linkCheckedAt: '2026-11-25T00:00:00.000Z',
        url: 'https://pub.test/v/a', status: 'later', updatedAt: '2026-11-01T00:00:00.000Z', seq: 10, review: false }),
    ]);
    const before = await get(db, 'a');
    const fetcher = async () => page('', { status: 404 });
    await checkLinks(db, 'cron', 1, { fetcher: fetcher as typeof fetch, resolve, now: new Date('2026-12-01T12:00:00.000Z') });
    const a = await get(db, 'a');
    expect(a).toMatchObject({ link_state: 'dead', link_fail_count: 2, review: true, fetched_title: null });
    expect(new Date(a.link_checked_at as string).toISOString()).toBe('2026-12-01T12:00:00.000Z');
    expect(new Date(a.updated_at as string).toISOString()).toBe(new Date(before.updated_at as string).toISOString());
    expect(Number(a.seq)).toBeGreaterThan(Number(before.seq));
  });

  it('stores a fetched title even when the link is alive', async () => {
    const db = await seed([item('a', { linkState: 'alive', linkCheckedAt: '2026-11-20T00:00:00.000Z', fetchedTitle: null })]);
    const fetcher = async () => page('<title>Night Walk</title>');
    await checkLinks(db, 'cron', 1, { fetcher: fetcher as typeof fetch, resolve, now: new Date('2026-12-01T12:00:00.000Z') });
    expect(await get(db, 'a')).toMatchObject({ link_state: 'alive', fetched_title: 'Night Walk' });
  });

  it('keeps the previous fetched_title when this probe has no title', async () => {
    const db = await seed([item('a', { linkState: 'unknown', linkFailCount: 1, linkCheckedAt: '2026-11-25T00:00:00.000Z', fetchedTitle: 'Night Walk' })]);
    const fetcher = async () => page('', { status: 404 });
    await checkLinks(db, 'cron', 1, { fetcher: fetcher as typeof fetch, resolve, now: new Date('2026-12-01T12:00:00.000Z') });
    expect(await get(db, 'a')).toMatchObject({ link_state: 'dead', fetched_title: 'Night Walk' });
  });

  it('newIds: checks only the new ids, in import mode (one dead result marks dead, new dead goes to review)', async () => {
    const db = await seed([
      item('a', { linkState: null, linkFailCount: 0, linkCheckedAt: null, status: 'later' }),
      item('b', { linkState: null, linkFailCount: 0, linkCheckedAt: null, status: 'later' }),
      item('c', { linkState: 'alive', linkFailCount: 0, linkCheckedAt: '2026-11-20T00:00:00.000Z', status: 'later' }),
    ]);
    const seen: string[] = [];
    const fetcher = async (u: string) => {
      seen.push(u);
      return u.endsWith('/a') ? page('<title>Video Disabled</title>') : page('<title>Alive</title>');
    };
    const newIds = ['a', 'b'];
    expect(await checkLinks(db, ['a', 'b'], 10, { fetcher: fetcher as typeof fetch, resolve, now: new Date('2026-12-01T12:00:00.000Z'), newIds }))
      .toEqual({ alive: 1, dead: 1, unknown: 0 });
    expect(seen).toEqual(['https://pub.test/v/a', 'https://pub.test/v/b']);
    expect(await get(db, 'a')).toMatchObject({ link_state: 'dead', link_fail_count: 1, review: true });
    expect(await get(db, 'b')).toMatchObject({ link_state: 'alive', link_fail_count: 0, review: false });
    expect(await get(db, 'c')).toMatchObject({ link_state: 'alive', link_checked_at: '2026-11-20T00:00:00.000Z' });
  });
});
