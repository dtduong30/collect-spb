// Server-side title fetch for slug-titled videos (spec §6.7), with an SSRF guard.
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import type { Db } from './db';
import { NO_DESC } from './sync-server';

type Resolve = (host: string, opts: { all: true }) => Promise<{ address: string }[]>;
type Status = 'ok' | 'failed' | 'blocked';

const MAX_BYTES = 1024 * 1024, TIMEOUT_MS = 8000, MAX_HOPS = 3;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 96], ['64:ff9b::', 96], ['2002::', 16], ['fc00::', 7], ['fe80::', 10]] as const) blocked.addSubnet(net, bits, 'ipv6');
// BlockList matches IPv4-mapped IPv6 (::ffff:7f00:1) against the IPv4 rules itself

/** http(s) only, and every address the host resolves to (or the IP literal) must be public. */
export async function safeUrl(url: string, resolve: Resolve = lookup): Promise<boolean> {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  try {
    const ips = isIP(host) ? [host] : (await resolve(host, { all: true })).map((a) => a.address);
    return ips.length > 0 && !ips.some((ip) => blocked.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4'));
  } catch {
    return false;
  }
}

const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" })[e as string]!);
const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** og:title, else <title>; drops a trailing "| anything" and "- <site name>"; null when nothing usable is left. */
export function extractTitle(html: string, host: string): string | null {
  let raw: string | undefined;
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi))
    if (/\b(?:property|name)\s*=\s*["']og:title["']/i.test(tag)) { raw = /\bcontent\s*=\s*(["'])([\s\S]*?)\1/i.exec(tag)?.[2]; break; }
  raw ??= /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  if (!raw) return null;
  const site = bare(host.replace(/^www\./, '').replace(/\.[^.]+$/, ''));
  // cap before stripping: each pass of the loop below is O(length), one pass per separator
  let t = decode(raw.slice(0, 1000)).replace(/\s+/g, ' ').trim();
  for (let m; (m = /^(.+?)\s+([|\-–—])\s+([^|\-–—]+)$/.exec(t)) && (m[2] === '|' || bare(m[3]).includes(site));) t = m[1].trim();
  return t && bare(t) !== bare(host.replace(/^www\./, '')) && bare(t) !== site ? t.slice(0, 300) : null;
}

/** Reads at most MAX_BYTES, then stops the stream. */
async function readCapped(res: Response): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader(), chunks: Uint8Array[] = [];
  let n = 0;
  while (n < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks, Math.min(n, MAX_BYTES))); // ponytail: assumes UTF-8
}

// ponytail: DNS rebinding between safeUrl and the fetch's own lookup is not covered.
// Upgrade: an undici Agent whose connect.lookup re-checks the address it actually dials.
async function fetchOne(url: string, fetcher: typeof fetch, resolve: Resolve): Promise<{ status: Status; title?: string }> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('timeout')), TIMEOUT_MS); // one budget for every hop and the body
  try {
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      if (!(await safeUrl(url, resolve))) return { status: 'blocked' };
      // node fetch keeps no cookie jar, so none are sent
      const res = await fetcher(url, { redirect: 'manual', signal: ac.signal, headers: { 'user-agent': UA, accept: 'text/html' } });
      const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (loc) { await res.body?.cancel().catch(() => {}); url = new URL(loc, url).href; continue; }
      if (!res.ok) return { status: 'failed' };
      const title = extractTitle(await readCapped(res), new URL(url).hostname);
      return title ? { status: 'ok', title } : { status: 'failed' };
    }
    return { status: 'failed' }; // more than MAX_HOPS redirects
  } catch {
    return { status: 'failed' };
  } finally {
    clearTimeout(timer);
  }
}

/** Items per cron / settings sweep. */
export const SWEEP = 50;

/**
 * Fetches titles for candidates (given ids, or a 'sweep' of any), at most `limit`, in parallel.
 * Writes bump seq so devices pull the change, and leave updated_at alone (R12).
 */
// ponytail: no 'pending' claim, so overlapping runs may fetch one item twice (it just costs an extra attempt).
export async function fetchTitles(db: Db, ids: string[] | 'sweep', limit: number, fetcher: typeof fetch = fetch, resolve: Resolve = lookup) {
  // failed/blocked rows stay candidates until their 3rd attempt (spec: at most 3 in total)
  const where = `kind = 'video' and inbox = $1 and url is not null and deleted_at is null
    and (title_fetch is null or title_fetch in ('failed', 'blocked')) and title_fetch_attempts < 3`;
  const rows = await db.query<{ id: string; url: string }>(
    ids === 'sweep'
      ? `select id, url from items where ${where} order by seq limit $2`
      : `select id, url from items where ${where} and id = any($3) order by seq limit $2`,
    ids === 'sweep' ? [NO_DESC, limit] : [NO_DESC, limit, ids],
  );
  const out = { ok: 0, failed: 0, blocked: 0 };
  await Promise.all(rows.map(async ({ id, url }) => {
    const r = await fetchOne(url, fetcher, resolve);
    out[r.status]++;
    await db.query(
      `update items set title_fetch = $2, title_fetch_attempts = title_fetch_attempts + 1, seq = nextval('change_seq'),
         fetched_title = coalesce($3, fetched_title), inbox = case when $3::text is not null and inbox = $4 then '' else inbox end
       where id = $1`,
      [id, r.status, r.title ?? null, NO_DESC],
    );
  }));
  return out;
}
