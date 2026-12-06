// Port of docs/superpowers/specs/art-pulse-prototype/parse.js (parseLine and helpers). Shared by importer and quick add.
import { fold, key } from './fold';
import type { Format } from './types';

export type RawLine = {
  src: string; grp: string; ch?: string; nsfw: boolean | null; tags: string[]; t: string; ts?: string;
  film?: boolean; perfThread?: boolean; notes?: string[];
  threadId?: string; channelId?: string;
};
export type Status = '' | 'Sẽ xem' | 'Đang xem' | 'Đã xem';
export type Kind = 'video' | 'film' | 'code' | 'query' | 'note' | 'site' | 'folder' | 'person';
export type Source = { origin: string; group: string; raw: string; pos?: number };
export type Draft = {
  kind: Kind; title: string; url: string; code: string; people: string[]; tags: string[];
  status: Status; progress: string; nsfw: boolean; secret: boolean; collection: string;
  channel: string; sources: Source[]; ts: string | null; titleFromSlug: boolean; flag?: boolean; maybe?: boolean; note?: string;
};

const cleanName = (s: string) => (s || '').replace(/[^\p{L}\p{N}\s\-.:/!&']/gu, '').replace(/:$/, '').trim();
const titleCase = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

export const URL_RE = /https?:\/\/[^\s)\]]+/;
const MD_RE = /^\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)\s*(.*)$/;
const BARE_DOMAIN = /^[\w-]+(\.[\w-]+)+(\/\S*)?$/i;
// ponytail: `ppv` optional so `fc2 3692007` is a code too (ruling, asked the author)
const CODE_RE = /^(fc2[- ]?(?:ppv[- ]?)?\d{5,8}|[a-z]{2,6}[- ]?\d{3,5})\b\s*(.*)$/i;
const CODE_STOP = new Set(['tap', 'top', 'phim', 'duong', 'missav', 'part', 'ep', 'full', 'best', 'pic']);
const STATUS: Record<string, Status> = { 'da xem': 'Đã xem', 'se xem': 'Sẽ xem', 'chua xem': 'Sẽ xem', 'dag xem do': 'Đang xem', 'dang xem do': 'Đang xem' };
const NOTEPAD = /sealnotes|hypernotepad|protectedtext/i;

export const PERF_THREADS = new Set(['Alyx Star', 'Kayden kross', 'Blake Blossoms', 'Kylie Shay']);
// Profile/social hosts whose links belong on a person record, not as watch items.
export const PROFILE_HOSTS = /(?:^|\.)(?:onlyfans\.com|fansly\.com|x\.com|twitter\.com|instagram\.com|linktr\.ee)$/;

/** Shared with Task 10: folder hosts → folder, known film hosts → film, otherwise clip; null → clip. */
export function inferFormat(url: string | null, filmHosts: Set<string>): Format {
  if (!url) return 'clip';
  if (isPlaylist(url)) return 'playlist';
  if (siteOf(url).folder) return 'folder';
  if (filmHosts.has(host(url))) return 'film';
  return 'clip';
}

/** A list of videos: YouTube playlist pages or a video opened inside a list (&list=), Spotify playlists. */
export function isPlaylist(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  const h = u.hostname.replace(/^(www|m|music)\./, '');
  if (h === 'youtube.com') return u.pathname === '/playlist' || u.searchParams.has('list');
  if (h === 'youtu.be') return u.searchParams.has('list');
  return h === 'open.spotify.com' && u.pathname.startsWith('/playlist/');
}

// folder hosts get a fixed site; every other host collapses mirrors by label (porn93.cc = porn93.vip, missav123 = missav)
const FOLDER_SITES: [RegExp, string][] = [[/mega\.nz/, 'Mega'], [/drive\.google|docs\.google/, 'Google Drive'], [/disk\.yandex|yadi\.sk/, 'Yandex Disk'], [/fshare/, 'Fshare'], [/mypikpak/, 'PikPak'], [/terabox/, 'TeraBox'], [/bunkr\./, 'Bunkr']];
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

export function siteOf(url: string): { key: string; name: string; folder: boolean; domain: string } {
  const h = host(url);
  for (const [re, name] of FOLDER_SITES) if (re.test(h)) return { key: key(name), name, folder: true, domain: h };
  const parts = h.split('.');
  const label = (parts.length > 2 && parts[0].length <= 3 ? parts[1] : parts[0]) || h;
  const bare = label.replace(/\d+$/, '');
  const k = bare.length >= 5 ? bare : label; // missav123 -> missav, but porn93 != porn00
  return { key: k, name: k.charAt(0).toUpperCase() + k.slice(1), folder: false, domain: h };
}

export function canonUrl(u: string): string {
  try {
    const x = new URL(u);
    [...x.searchParams.keys()].filter((k) => /^utm_|^pvs$|^fbclid$/.test(k)).forEach((k) => x.searchParams.delete(k));
    return (siteOf(u).key + x.pathname.replace(/\/$/, '') + x.search + x.hash).toLowerCase();
  } catch {
    return u.toLowerCase();
  }
}

const isName = (s: string) => /^[A-Z][a-zA-Z'.-]+(\s+[A-Za-z][a-zA-Z'.-]+){1,2}$/.test(s) && !/\b(of|and|the|vu|da|link|full|hot|best|new)\b/i.test(s);

export function normCode(c: string): string {
  const m = c.match(/^fc2[- ]?(?:ppv[- ]?)?(\d+)$/i);
  if (m) return 'FC2-PPV-' + m[1];
  const n = c.match(/^([a-z]+)[- ]?(\d+)$/i);
  return n ? n[1].toUpperCase() + '-' + n[2] : c.toUpperCase();
}

/** No spaces, 8–40 chars, ≥ 3 of {lower, upper, digit, symbol}, and not a URL, domain or whole code. */
function passwordLike(t: string): boolean {
  if (/\s/.test(t) || t.length < 8 || t.length > 40 || URL_RE.test(t) || BARE_DOMAIN.test(t)) return false;
  const c = t.match(CODE_RE);
  if (c && !c[2]) return false;
  return [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/].filter((re) => re.test(t)).length >= 3;
}

function collectionOf(r: RawLine): string {
  if (r.src === 'discord') return cleanName(r.grp) || cleanName(r.ch || '');
  if (r.grp === 'main') return r.src.replace(/^(\w+)-n?_?(\w{4}).*/, '$1 $2');
  return cleanName(r.grp);
}

function slugTitle(url: string): string {
  const seg = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
  let s = seg;
  try { s = decodeURIComponent(seg); } catch { /* keep raw segment */ }
  const slug = s.replace(/\.(html?|php)$/, '').replace(/[-_]+/g, ' ').replace(/\b\d{4,}\b/g, '').trim();
  return slug.length < 4 || /^[0-9a-z]{10,}$/i.test(slug) || /^(index|search|view video|post)$/i.test(slug) ? '' : slug.charAt(0).toUpperCase() + slug.slice(1);
}

/** One raw line → one draft item. */
export function parseLine(r: RawLine): Draft {
  const t = (r.t || '').trim();
  const channel = r.src === 'discord' ? (r.ch || '') : r.src.split('-')[0];
  const it: Draft = {
    kind: 'note', title: '', url: '', code: '', people: [], tags: [], status: '', progress: '', nsfw: true, secret: false,
    collection: collectionOf(r), channel, sources: [{ origin: r.src, group: r.grp, raw: r.t }], ts: r.ts || null, titleFromSlug: false,
  };
  const notes = r.notes || [];
  if (r.nsfw === false && !/🔞/.test(r.grp)) it.nsfw = false;
  if (/Lành mạnh/.test(r.grp)) it.nsfw = false;
  for (const tag of r.tags || []) {
    const s = STATUS[fold(tag).replace(/[^a-z ]/g, '').trim()];
    if (s) it.status = s;
    else if (tag) it.tags.push(tag.toLowerCase());
  }
  if (r.film) {
    it.kind = 'film'; it.title = t; it.nsfw = false;
    const prog = notes.find((n) => /t[aậ]p\s*\d|\d+p\d+/i.test(n));
    if (prog) { it.progress = prog; it.status ||= 'Đang xem'; }
    it.url = (notes.join(' ').match(URL_RE) || [''])[0];
    if (notes.length) it.note = notes.join('\n');
    return it;
  }
  let desc = '';
  const md = t.match(MD_RE), u = t.match(URL_RE);
  if (md) { it.title = md[1].trim(); it.url = md[2]; desc = md[3]; }
  else if (u) {
    it.url = u[0];
    it.title = t.slice(0, u.index).replace(/(link xem|link)\s*:?\s*$/i, '').replace(/[\s\-–:|]+$/, '').trim();
    desc = t.slice(u.index! + u[0].length).replace(/^[\s\-–:|,]+/, '');
  } else if (BARE_DOMAIN.test(t)) it.url = 'https://' + t.toLowerCase();
  let parsed: URL | null = null;
  if (it.url) { try { parsed = new URL(it.url); } catch { it.url = ''; } }
  if (parsed) {
    const s = siteOf(it.url), path = parsed.pathname.replace(/\/$/, '');
    it.kind = NOTEPAD.test(s.domain) ? 'site' : s.folder ? 'folder' : path === '' ? 'site' : 'video';
    if (NOTEPAD.test(s.domain)) it.secret = true;
    for (const tok of desc.split(/,|\s+-\s+/).map((x) => x.trim()).filter(Boolean)) {
      if (isName(tok)) it.people.push(titleCase(tok));
      else if (fold(tok) === 'chua xem') it.status = 'Sẽ xem';
      else if (/^[a-z]{3,}\s+[a-z]{3,}$/.test(tok) && !/\b(vu|to|da|trang|mong|dit|xinh|oke|dep|dang|vua|nho|fake|ngon|hot|sex|xem|hay|tam|must|try|old|gold|star|art|gu|sao|len|nhanh|tau|luu|tru|chung|nhan)\b/.test(fold(tok))) { it.maybe = true; it.tags.push(tok.toLowerCase()); }
      else if (tok.length <= 28) it.tags.push(tok.toLowerCase());
      else it.title ||= tok;
    }
    if (!it.title && it.people.length) it.title = it.people.join(' & ');
    if (!it.title && it.kind === 'video') { it.title = slugTitle(it.url); it.titleFromSlug = true; }
    if (!it.title) it.title = it.kind === 'site' ? s.domain : s.name + ' · ' + (path.split('/').pop() || '').slice(0, 14);
  } else {
    const c = t.match(CODE_RE);
    if (passwordLike(t)) { it.title = t; it.secret = true; }
    else if (c && !CODE_STOP.has(fold(c[1]).replace(/[^a-z]/g, '')) && t.length < 60) {
      it.kind = 'code'; it.code = normCode(c[1].replace(/\s+/g, '')); it.title = it.code;
      if (c[2] && isName(titleCase(c[2]))) it.people.push(titleCase(c[2]));
      else if (c[2]) it.tags.push(c[2].toLowerCase());
    } else {
      it.title = t;
      if (/tìm sau/i.test(r.grp)) it.kind = 'query';
      else if (r.ch === '📌note' || /phim/i.test(r.grp)) { it.kind = 'film'; it.nsfw = r.nsfw ?? false; it.title = titleCase(t); }
      else if (isName(t) && t.length < 30) { it.kind = 'person'; it.people.push(titleCase(t)); }
      else if (r.src === 'app') it.kind = r.nsfw ? 'query' : 'film'; // typed on purpose: a title to watch / to look up
    }
  }
  if (r.perfThread && PERF_THREADS.has(r.grp) && !it.people.some((x) => key(x) === key(r.grp))) it.people.push(titleCase(r.grp));
  if (/Safe-text/.test(r.grp) || /^[0-9a-f]{12,}$/i.test(t) || /^[a-z]+\s+-\s+\d{3,}$/.test(t)) it.secret = true;
  if (/girlsdoporn/i.test(t)) it.flag = true;
  return it;
}

// a title with no letters/digits (emoji, punctuation) falls back to its folded text so different lines stay apart
const titleKey = (t: string) => key(t) || fold(t).replace(/\s+/g, ' ').trim();
export const itemKey = (d: Draft): string => (d.url ? 'u:' + canonUrl(d.url) : d.code ? 'c:' + d.code : d.kind + ':' + titleKey(d.title));

/** A link typed by hand: trimmed, https:// added when the scheme is missing; null unless it parses to a dotted host. */
export function normLink(raw: string): string | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'https://' + s);
    return u.hostname.includes('.') ? u.href.replace(/\/$/, '') : null;
  } catch { return null; }
}

/** Short label for a link: host without www + path, no trailing slash. */
export function linkLabel(url: string): string {
  try {
    const u = new URL(url);
    return (u.hostname.replace(/^www\./, '') + u.pathname).replace(/\/$/, '');
  } catch { return url; }
}
