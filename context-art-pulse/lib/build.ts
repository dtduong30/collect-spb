// Port of build() from docs/superpowers/specs/art-pulse-prototype/parse.js: dedupe lines into items, people, tags, sites.
import { createHash } from 'node:crypto';
import { key } from './fold';
import { canonUrl, inboxReason, itemKey, parseLine, siteOf, tagGroup, PERF_THREADS, type Draft, type RawLine } from './parse';
import type { Collection, Item, Person, Site, Tag } from './types';

export const personId = (name: string) => 'p_' + key(name);
export const tagId = (name: string) => 't_' + key(name);
export const siteId = (k: string) => 's_' + k;
export const collectionId = (name: string) => 'c_' + key(name);

const B32 = '0123456789abcdefghjkmnpqrstvwxyz'; // Crockford
/** Imported ids: i_ + 26 base32 chars of sha256(itemKey), so a re-import hits the same rows. */
function importId(k: string): string {
  const bytes = createHash('sha256').update(k).digest();
  let bits = 0, acc = 0, out = '';
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5 && out.length < 26) { out += B32[(acc >> (bits - 5)) & 31]; bits -= 5; }
    acc &= (1 << bits) - 1;
  }
  return 'i_' + out;
}

const trigrams = (s: string) => { const x = '  ' + key(s) + ' '; const g = new Set<string>(); for (let i = 0; i < x.length - 2; i++) g.add(x.slice(i, i + 3)); return g; };
/** Trigram Dice similarity on folded keys. */
export function similar(a: string, b: string): number {
  const A = trigrams(a), B = trigrams(b);
  let n = 0;
  for (const g of A) if (B.has(g)) n++;
  return (2 * n) / (A.size + B.size);
}

type Named = { id: string; name: string; spellings: Set<string> };
const nonAscii = /[^\x00-\x7f]/;
function bump(map: Map<string, Named>, idOf: (n: string) => string, name: string): string | null {
  if (!key(name)) return null;
  const id = idOf(name);
  const cur = map.get(id) || { id, name, spellings: new Set<string>() };
  if (nonAscii.test(name) && !nonAscii.test(cur.name)) cur.name = name; // prefer the spelling with diacritics
  cur.spellings.add(name);
  map.set(id, cur);
  return id;
}

export type Suggestion = { kind: 'person' | 'tag'; a: string; b: string; score: number };
export type BuildResult = {
  items: Item[]; people: Person[]; tags: Tag[]; sites: Site[]; collections: Collection[]; suggestions: Suggestion[];
  stats: { lines: number; items: number; merged: number; inbox: Record<string, number>; people: number; tags: number; sites: number };
  links: { discordPosts: { itemId: string; channelId: string; threadId: string }[]; personThreads: { personId: string; threadId: string }[] };
};

export function build(raw: RawLine[], now: Date): BuildResult {
  const updatedAt = now.toISOString();
  const drafts: { d: Draft; k: string; addedAt: string }[] = [];
  const byKey = new Map<string, (typeof drafts)[number]>();
  const links: BuildResult['links'] = { discordPosts: [], personThreads: [] };
  const threads = new Map<string, string>();
  let merged = 0;

  raw.forEach((r, pos) => {
    if (r.perfThread && r.threadId && PERF_THREADS.has(r.grp)) threads.set(personId(r.grp), r.threadId);
    const t = (r.t || '').trim();
    if (!t || /^(close tab|=+)$/i.test(t)) return;
    const d = parseLine(r);
    d.sources[0].pos = pos;
    const k = itemKey(d);
    // notepad lines have no time: file order, a later line counts as newer
    const addedAt = new Date(d.ts ? new Date(d.ts).getTime() : now.getTime() - (raw.length - pos) * 1000).toISOString();
    if (r.film && r.threadId && r.channelId) links.discordPosts.push({ itemId: importId(k), channelId: r.channelId, threadId: r.threadId });
    const prev = byKey.get(k);
    if (prev) {
      merged++;
      const p = prev.d;
      p.sources.push(...d.sources); p.tags.push(...d.tags); p.people.push(...d.people);
      p.status ||= d.status; p.secret ||= d.secret; p.flag ||= d.flag;
      return;
    }
    const e = { d, k, addedAt };
    byKey.set(k, e); drafts.push(e);
  });

  const people = new Map<string, Named>(), tags = new Map<string, Named>(), cols = new Map<string, string>();
  const sites = new Map<string, Site>();
  const items: Item[] = [];
  for (const { d, k, addedAt } of drafts) {
    const peopleIds = [...new Set(d.people.map((p) => bump(people, personId, p)).filter((x): x is string => !!x))];
    const tagIds = [...new Set(d.tags.map((t) => bump(tags, tagId, t)).filter((x): x is string => !!x))];
    if (d.kind === 'person') continue; // bare "Jane Roe" lines become people, not items
    let sid: string | null = null;
    if (d.url) {
      const s = siteOf(d.url);
      sid = siteId(s.key);
      const cur = sites.get(sid) || { id: sid, name: s.name, domains: [], folder: s.folder, nsfw: false, updatedAt, deletedAt: null, seq: 0 };
      if (s.domain && !cur.domains.includes(s.domain)) cur.domains.push(s.domain);
      cur.nsfw ||= d.nsfw;
      sites.set(sid, cur);
    }
    const cid = key(d.collection) ? collectionId(d.collection) : null;
    if (cid && !cols.has(cid)) cols.set(cid, d.collection);
    items.push({
      id: importId(k), type: d.kind === 'site' || d.kind === 'folder' ? 'source' : 'watch', kind: d.kind,
      title: d.title, url: d.url || null, urlCanon: d.url ? canonUrl(d.url) : null, code: d.code || null,
      people: peopleIds, tags: tagIds, siteId: sid, collectionId: cid,
      status: d.status || null, progress: d.progress || null, note: d.note || null,
      nsfw: d.nsfw, secret: d.secret, inbox: inboxReason(d), archived: false,
      fetchedTitle: null, titleFetch: null, titleFetchAttempts: 0, postToDiscord: false,
      sources: d.sources, addedAt, updatedAt, deletedAt: null, seq: 0,
    });
  }
  for (const [personId, threadId] of threads) if (people.has(personId)) links.personThreads.push({ personId, threadId });

  const named = <T>(map: Map<string, Named>, extra: (n: Named) => T) =>
    [...map.values()].map((n) => ({ id: n.id, name: n.name, aliases: [...n.spellings].filter((s) => s !== n.name), mergedInto: null, updatedAt, deletedAt: null, seq: 0, ...extra(n) }));

  const suggestions: Suggestion[] = [];
  for (const [kind, map] of [['person', people], ['tag', tags]] as const) {
    const xs = [...map.values()];
    for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
      const A = key(xs[i].name), B = key(xs[j].name);
      if (A.includes(B) || B.includes(A)) continue; // "đít to" ⊂ "đít to vú to" is a combo, not a typo
      const score = similar(xs[i].name, xs[j].name);
      if (score >= 0.72) suggestions.push({ kind, a: xs[i].id, b: xs[j].id, score });
    }
  }

  const inbox: Record<string, number> = {};
  for (const it of items) if (it.inbox) inbox[it.inbox] = (inbox[it.inbox] || 0) + 1;
  return {
    items,
    people: named(people, () => ({})),
    tags: named(tags, (n) => ({ grp: tagGroup(n.name) })),
    sites: [...sites.values()],
    collections: [...cols].map(([id, name]) => ({ id, name, updatedAt, deletedAt: null, seq: 0 })),
    suggestions,
    stats: { lines: raw.length, items: items.length, merged, inbox, people: people.size, tags: tags.size, sites: sites.size },
    links,
  };
}
