// Port of build() from docs/superpowers/specs/art-pulse-prototype/parse.js: dedupe lines into items, people, tags, sites.
import { createHash } from 'node:crypto';
import { key } from './fold';
import { canonUrl, inboxReason, itemKey, parseLine, siteOf, tagGroup, PERF_THREADS, type Draft, type RawLine } from './parse';
import type { Item, Kind, Person, Tag } from './types';
import { collectionId, personId, siteId, suggestPairs, tagId, type Suggestion } from './names';
export { collectionId, personId, siteId, similar, suggestPairs, tagId, type Suggestion } from './names';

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

export type BuildResult = {
  items: Item[]; people: Person[]; tags: Tag[]; suggestions: Suggestion[];
  stats: { lines: number; items: number; merged: number; inbox: Record<string, number>; people: number; tags: number };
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

  const people = new Map<string, Named>(), tags = new Map<string, Named>();
  const items: Item[] = [];
  for (const { d, k, addedAt } of drafts) {
    const peopleIds = [...new Set(d.people.map((p) => bump(people, personId, p)).filter((x): x is string => !!x))];
    const tagIds = [...new Set(d.tags.map((t) => bump(tags, tagId, t)).filter((x): x is string => !!x))];
    if (d.kind === 'person') continue; // bare "Jane Roe" lines become people, not items
    items.push({
      id: importId(k), kind: d.kind as Kind,
      title: d.title, url: d.url || null, urlCanon: d.url ? canonUrl(d.url) : null, code: d.code || null,
      private: d.secret, tags: tagIds, people: peopleIds, note: d.note || '', archived: false, sources: d.sources,
      addedAt, format: null, status: null, rating: null, keyword: null,
      linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false,
      updatedAt, deletedAt: null, seq: 0,
    });
  }
  for (const [personId, threadId] of threads) if (people.has(personId)) links.personThreads.push({ personId, threadId });

  const named = <T>(map: Map<string, Named>, extra: (n: Named) => T) =>
    [...map.values()].map((n) => ({ id: n.id, name: n.name, aliases: [...n.spellings].filter((s) => s !== n.name), mergedInto: null, note: '', links: [] as string[], private: false, updatedAt, deletedAt: null, seq: 0, ...extra(n) }));

  const suggestions = [...suggestPairs('person', [...people.values()]), ...suggestPairs('tag', [...tags.values()])];

  const inbox: Record<string, number> = {};
  for (const it of items) if (it.private) inbox[it.title] = (inbox[it.title] || 0) + 1;
  return {
    items,
    people: named(people, () => ({})),
    tags: named(tags, () => ({})),
    suggestions,
    stats: { lines: raw.length, items: items.length, merged, inbox, people: people.size, tags: tags.size },
    links,
  };
}
