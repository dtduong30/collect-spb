// Server-side link check (spec 6.5): SSRF guard, one probe (state + title), 2-strike rule, review, writes.
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import type { Db } from './db';
import type { Item, LinkState } from './types';

export type Probe = { status: number; finalUrl: string; title: string | null; challenge: boolean; error: string | null };
export type Verdict = 'alive' | 'dead' | 'unknown';
export type Resolve = (host: string, opts: { all: true }) => Promise<{ address: string }[]>;

const MAX_BYTES = 200 * 1024;
const TIMEOUT_MS = 15000;
const MAX_HOPS = 3;
const STRIKE_AGE_HOURS = 20;
const CONCURRENT = 8;
const PER_HOST = 2;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SOFT404 = /not found|removed|deleted|disabled|blocked|no longer available|unavailable|không tồn tại|khong ton tai|đã bị xo|da bi xo|xo[áa]/i;

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 96], ['64:ff9b::', 96], ['2002::', 16], ['fc00::', 7], ['fe80::', 10]] as const) blocked.addSubnet(net, bits, 'ipv6');
const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" })[e as string]!);
const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function extractTitle(html: string, host: string): string | null {
  let raw: string | undefined;
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi))
    if (/\b(?:property|name)\s*=\s*["']og:title["']/i.test(tag)) { raw = /\bcontent\s*=\s*(["'])([\s\S]*?)\1/i.exec(tag)?.[2]; break; }
  raw ??= /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  if (!raw) return null;
  const site = bare(host.replace(/^www\./, '').replace(/\.[^.]+$/, ''));
  let t = decode(raw.slice(0, 1000)).replace(/\s+/g, ' ').trim();
  for (let m; (m = /^(.+?)\s+([|\-–—])\s+([^|\-–—]+)$/.exec(t)) && (m[2] === '|' || bare(m[3]).includes(site));) t = m[1].trim();
  return t && bare(t) !== bare(host.replace(/^www\./, '')) && bare(t) !== site ? t.slice(0, 300) : null;
}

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
  return new TextDecoder().decode(Buffer.concat(chunks, Math.min(n, MAX_BYTES)));
}

function isDeadErrorCode(code: string): boolean {
  return ['ENOTFOUND', 'ECONNREFUSED', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID'].includes(code);
}

function soft404Title(title: string | null): boolean {
  return !!title && SOFT404.test(title.trim());
}

export function classify(url: string, p: Probe): Verdict {
  if (p.status === 404 || p.status === 410) return 'dead';
  if (p.error && isDeadErrorCode(p.error)) return 'dead';
  if (p.status === 401 || p.status === 403 || p.status >= 500) return 'unknown';
  if (p.error) return 'unknown';
  if (p.challenge) return 'unknown';

  const finalHost = new URL(p.finalUrl).hostname;
  const reqHost = new URL(url).hostname;
  if (p.status >= 200 && p.status < 300) {
    if (finalHost !== reqHost) {
      const path = new URL(p.finalUrl).pathname;
      if (path === '/' || path === '') return 'dead';
      // fall through to normal 2xx classification for deeper paths
    }
    if (soft404Title(p.title)) return 'dead';
    // ponytail: only mega serves the same SPA shell for live and dead links; add hosts here when measured
    if (/(^|\.)mega\.nz$/.test(reqHost)) return 'unknown';
    if (!p.title || !p.title.trim()) return 'unknown';
    return 'alive';
  }
  return 'unknown';
}

export function nextState(prev: { linkState: LinkState | null; linkFailCount: number; linkCheckedAt: string | null },
  v: Verdict, mode: 'import' | 'ongoing', now: Date): { linkState: LinkState; linkFailCount: number } {
  if (mode === 'import') {
    return { linkState: v, linkFailCount: v === 'dead' ? 1 : 0 };
  }
  if (v === 'alive') return { linkState: 'alive', linkFailCount: 0 };
  if (v === 'unknown') return { linkState: 'unknown', linkFailCount: prev.linkFailCount };
  // v === 'dead'
  const lastChecked = prev.linkCheckedAt ? new Date(prev.linkCheckedAt).getTime() : 0;
  const hoursSince = lastChecked ? (now.getTime() - lastChecked) / 3600000 : Infinity;
  if (prev.linkState === 'dead' || (prev.linkFailCount >= 1 && hoursSince >= STRIKE_AGE_HOURS)) {
    return { linkState: 'dead', linkFailCount: prev.linkFailCount + 1 };
  }
  return { linkState: 'unknown', linkFailCount: prev.linkFailCount + 1 };
}

export function reviewAfter(item: Pick<Item, 'kind' | 'status' | 'review'>, before: LinkState | null, after: LinkState, isNew: boolean): boolean {
  if (isNew && after === 'dead') return true;
  if (item.kind === 'watch' && (item.status === 'later' || item.status === 'watching') && before !== 'dead' && after === 'dead') return true;
  return item.review;
}

export async function probe(url: string, fetcher?: typeof fetch, resolve?: Resolve): Promise<Probe> {
  const r = resolve || lookup;
  const f = fetcher || fetch;
  let current = url;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('timeout')), TIMEOUT_MS);

  const go = async (u: string, hop: number): Promise<Probe> => {
    if (!(await safeUrl(u, r))) return { status: 0, finalUrl: u, title: null, challenge: true, error: 'blocked' };
    try {
      const res = await f(u, { redirect: 'manual', signal: ac.signal, headers: { 'user-agent': UA, accept: 'text/html,*/*' } });
      const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (loc && hop < MAX_HOPS) {
        await res.body?.cancel().catch(() => {});
        return go(new URL(loc, u).href, hop + 1);
      }
      const final = res.url || u;
      let title: string | null = null;
      let challenge = false;
      if (res.status >= 200 && res.status < 300) {
        const body = await readCapped(res);
        title = extractTitle(body, new URL(final).hostname);
        challenge = /just a moment|cf-chl|attention required|checking your browser|ddos-guard|captcha/i.test(body.slice(0, 20000)) || !!res.headers.get('cf-mitigated');
      }
      if (loc && hop >= MAX_HOPS) return { status: 0, finalUrl: final, title: null, challenge: true, error: 'redirect-limit' };
      return { status: res.status, finalUrl: final, title, challenge, error: null };
    } catch (e: any) {
      const code = e?.cause?.code ?? e?.message ?? e?.name ?? String(e);
      const message = /timeout|abort/i.test(code) ? 'timeout' : code;
      return { status: 0, finalUrl: u, title: null, challenge: false, error: message };
    }
  };

  try {
    const p = await go(current, 0);
    clearTimeout(timer);
    return p;
  } catch (e: any) {
    clearTimeout(timer);
    return { status: 0, finalUrl: url, title: null, challenge: false, error: e?.name || String(e) };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkLinks(db: Db, ids: string[] | 'cron', limit: number, opts?: {
  fetcher?: typeof fetch; resolve?: Resolve; now?: Date; newIds?: string[]
}): Promise<Record<Verdict, number>> {
  const fetcher = opts?.fetcher || fetch;
  const resolve = opts?.resolve || lookup;
  const now = opts?.now || new Date();
  const newIds = new Set(opts?.newIds || []);

  const links: { id: string; url: string; hostname: string }[] = [];
  if (ids === 'cron') {
    const rows = await db.query<{ id: string; url: string }>(
      `select id, url from items where url is not null and deleted_at is null and archived = false order by link_fail_count desc, link_checked_at nulls first, seq limit $1`,
      [limit],
    );
    links.push(...rows.map((r) => ({ id: r.id, url: r.url, hostname: new URL(r.url).hostname })));
  } else {
    for (const id of ids.slice(0, limit)) {
      const row = (await db.query<{ url: string }>(`select url from items where id = $1`, [id]))[0];
      if (row?.url) links.push({ id, url: row.url, hostname: new URL(row.url).hostname });
    }
  }

  const counts: Record<Verdict, number> = { alive: 0, dead: 0, unknown: 0 };
  const queue = [...links];
  const hostActive = new Map<string, number>();

  const runOne = async (it: { id: string; url: string }): Promise<void> => {
    const hostname = new URL(it.url).hostname;
    hostActive.set(hostname, (hostActive.get(hostname) || 0) + 1);
    try {
      const row = (await db.query<{ kind: string; status: string | null; review: boolean; link_state: LinkState | null; link_fail_count: number; link_checked_at: string | null; fetched_title: string | null }>(
        `select kind, status, review, link_state, link_fail_count, link_checked_at, fetched_title from items where id = $1`, [it.id]))[0];
      if (!row) return;
      const prev = { linkState: row.link_state, linkFailCount: row.link_fail_count, linkCheckedAt: row.link_checked_at };
      const p = await probe(it.url, fetcher, resolve);
      const v = classify(it.url, p);
      const isNew = newIds.has(it.id);
      const mode = newIds.size > 0 ? 'import' : 'ongoing';
      const ns = nextState(prev, v, mode, now);
      const review = reviewAfter({ kind: row.kind as Item['kind'], status: row.status as Item['status'], review: row.review }, prev.linkState, ns.linkState, isNew);
      const ft = p.title ?? row.fetched_title;
      await db.query(
        `update items set link_state = $2, link_checked_at = $3, link_fail_count = $4, fetched_title = $5, review = $6, seq = nextval('change_seq') where id = $1`,
        [it.id, ns.linkState, now.toISOString(), ns.linkFailCount, ft, review],
      );
      counts[v]++;
    } catch {
      counts.unknown++;
    } finally {
      hostActive.set(hostname, hostActive.get(hostname)! - 1);
    }
  };

  const runWorker = async () => {
    while (queue.length) {
      let picked = -1;
      for (let i = 0; i < queue.length; i++) {
        const hname = new URL(queue[i].url).hostname;
        const active = hostActive.get(hname) || 0;
        if (active < PER_HOST) { picked = i; break; }
      }
      if (picked === -1) {
        await new Promise((r) => setTimeout(r, 25));
        continue;
      }
      const it = queue.splice(picked, 1)[0];
      await runOne(it);
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENT, links.length) }, runWorker));
  return counts;
}
