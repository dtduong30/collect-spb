// v2 build: raw notepad/Discord lines + Notion rows → Item[], WatchLog[], Person[], Tag[] + reconciling report.
// Pure function, no database, no network. `importId` and the name-merging (bump) approach are kept from v1.
import { createHash } from 'node:crypto';
import { key } from './fold';
import { canonUrl, itemKey, parseLine, PERF_THREADS, PROFILE_HOSTS, siteOf, type Draft, type RawLine } from './parse';
import { NotionRow } from './notion';
import type { Format, Item, Kind, Person, Tag, WatchLog, WatchStatus } from './types';
import { personId, tagId } from './names';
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


type Named = { id: string; name: string; spellings: Set<string>; links: Set<string>; private: boolean };
const nonAscii = /[^\x00-\x7f]/;

export type BuildReport = {
  sourceLines: number;
  notionRows: number;
  items: Record<Kind, number>;
  watchByStatus: Record<WatchStatus, number>;
  people: number;
  personLinks: number;
  /** bare person-name lines: they become people, not items */
  personOnly: number;
  tags: number;
  merged: number;
  skippedSecret: { raw: string; group: string }[];
};

export type BuildResult = {
  items: Item[];
  watchLogs: WatchLog[];
  people: Person[];
  tags: Tag[];
  report: BuildReport;
};

// ---------------------------------------------------------------------------
// Core helpers
// ---------------------------------------------------------------------------

const mapDraftStatus = (s: Draft['status']): WatchStatus => {
  if (s === 'Sẽ xem') return 'later';
  if (s === 'Đang xem') return 'watching';
  if (s === 'Đã xem') return 'done';
  return 'later';
};

const isModelPage = (u: string): boolean => {
  try {
    const p = new URL(u).pathname.replace(/\/$/, '');
    return p.split('/').filter(Boolean).length === 1 && !p.includes('/post/');
  } catch { return false; };
};

const titleCaseOf = (s: string): string => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

export function build(raw: RawLine[], notion: NotionRow[], now: Date): BuildResult {
  const updatedAt = now.toISOString();
  const drafts: { d: Draft; r: RawLine; addedAt: string }[] = [];
  const byKey = new Map<string, (typeof drafts)[number]>();
  let merged = 0;
  const skippedSecret: { raw: string; group: string }[] = [];

  raw.forEach((r, pos) => {
    const t = (r.t || '').trim();
    if (!t || /^(close tab|=+)$/i.test(t)) return;
    const d = parseLine(r);
    d.sources[0].pos = pos;

    if (d.secret) {
      skippedSecret.push({ raw: t, group: r.grp });
      return;
    }

    const k = itemKey(d);
    const addedAt = new Date(d.ts ? new Date(d.ts).getTime() : now.getTime() - (raw.length - pos) * 1000).toISOString();
    const prev = byKey.get(k);
    if (prev) {
      merged++;
      prev.d.sources.push(...d.sources);
      prev.d.tags.push(...d.tags);
      prev.d.people.push(...d.people);
      prev.d.status ||= d.status;
      prev.d.secret ||= d.secret;
      return;
    }
    const entry: { d: Draft; r: RawLine; addedAt: string } = { d, r, addedAt };
    byKey.set(k, entry); drafts.push(entry);
  });

  const peopleMap = new Map<string, Named>();
  const tagsMap = new Map<string, Named>();
  let personLinks = 0;
  const pendingLogs: { itemId: string; watchedOn: string; rating: number | null }[] = [];

  const bumpPerson = (name: string, nsfw: boolean): string | null => {
    if (!key(name)) return null;
    const id = personId(name);
    const cur = peopleMap.get(id) || { id, name, spellings: new Set<string>(), links: new Set<string>(), private: nsfw };
    if (nonAscii.test(name) && !nonAscii.test(cur.name)) cur.name = name;
    cur.spellings.add(name);
    if (nsfw) cur.private = true;
    peopleMap.set(id, cur);
    return id;
  };

  const bumpTag = (name: string): string | null => {
    if (!key(name)) return null;
    const id = tagId(name);
    const cur = tagsMap.get(id) || { id, name, spellings: new Set<string>(), links: new Set<string>(), private: false };
    if (nonAscii.test(name) && !nonAscii.test(cur.name)) cur.name = name;
    cur.spellings.add(name);
    tagsMap.set(id, cur);
    return id;
  };

  const makeLog = (itemId: string, watchedOn: string, rating: number | null): WatchLog => ({
    id: 'l_' + itemId, itemId, watchedOn, rating, rewatch: false, note: '',
    updatedAt, deletedAt: null, seq: 0,
  });

  type ProtoItem = Item & { mergeKey: string; isNotion: boolean; watchedOn: string | null };
  const protos: ProtoItem[] = [];

  for (const { d, r, addedAt } of drafts) {
    const peopleIds = d.people.map((p) => bumpPerson(p, d.nsfw)).filter((x): x is string => !!x);
    const tagNames = d.kind === 'film' ? d.tags.filter((t) => t !== 'phim bộ' && t !== 'phim lẻ') : d.tags;
    const tagIds = tagNames.map((t) => bumpTag(t)).filter((x): x is string => !!x);

    if (d.kind === 'person') continue;

    if (r.perfThread && PERF_THREADS.has(r.grp) && d.url) {
      const h = siteOf(d.url).domain;
      if (PROFILE_HOSTS.test(h) || isModelPage(d.url)) {
        const pid = personId(titleCaseOf(r.grp));
        peopleMap.get(pid)!.links.add(d.url);
        personLinks++;
        continue;
      }
    }

    let kind: Kind;
    let format: Format | null = null;
    let keyword: string | null = null;
    let code: string | null = d.code || null;

    switch (d.kind) {
      case 'video':
      case 'code':
      case 'query': kind = 'watch'; format = 'clip'; break;
      case 'film': kind = 'watch'; format = d.tags.includes('phim bộ') ? 'series' : 'film'; break;
      case 'folder': kind = 'watch'; format = 'folder'; break;
      case 'site': kind = 'site'; keyword = d.url ? null : d.title; break;
      case 'note': kind = 'note'; break;
    }

    const k = itemKey(d);
    protos.push({
      id: importId(k), kind, title: d.title, url: d.url || null, urlCanon: d.url ? canonUrl(d.url) : null,
      private: d.nsfw, tags: tagIds, people: peopleIds, note: d.note || '', archived: false, sources: d.sources,
      addedAt, format, code, status: kind === 'watch' ? mapDraftStatus(d.status) : null, rating: null, keyword,
      linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false,
      updatedAt, deletedAt: null, seq: 0,
      mergeKey: kind === 'watch' ? 'watch:' + key(d.title) : k,
      isNotion: false,
      watchedOn: null,
    });
  }

  for (const row of notion) {
    const title = row.name;
    const k = 'watch:' + key(title);
    let format: Format;
    let tagNames: string[];
    if (row.db === 'movies') {
      format = row.tags.includes('Phim bộ') ? 'series' : 'film';
      tagNames = [...row.genre, ...row.tags.filter((t) => t !== 'Phim bộ' && t !== 'Phim lẻ')];
    } else if (row.db === 'shows') {
      format = 'series';
      tagNames = [...row.genre, ...row.tags.filter((t) => t !== 'Phim bộ' && t !== 'Phim lẻ')];
    } else {
      format = 'clip';
      tagNames = [...row.genre, ...row.tags];
    }
    const tagIds = tagNames.map((t) => bumpTag(t)).filter((x): x is string => !!x);
    protos.push({
      id: importId(k), kind: 'watch', title, url: row.link || null, urlCanon: row.link ? canonUrl(row.link) : null,
      private: false, tags: tagIds, people: [], note: '', archived: false,
      sources: [{ origin: 'notion', group: row.db, raw: row.name }],
      addedAt: row.watchedOn ? new Date(row.watchedOn + 'T00:00:00').toISOString() : updatedAt,
      format, code: null, status: row.status ?? 'later', rating: row.rating ?? null, keyword: null,
      linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false,
      updatedAt, deletedAt: null, seq: 0,
      mergeKey: k, isNotion: true, watchedOn: row.watchedOn ?? null,
    });
  }

  const groups = new Map<string, ProtoItem[]>();
  for (const p of protos) {
    const arr = groups.get(p.mergeKey) || [];
    arr.push(p);
    groups.set(p.mergeKey, arr);
  }

  const items: Item[] = [];
  for (const [, arr] of groups) {
    if (arr.length === 1) {
      const { mergeKey, isNotion, watchedOn, ...it } = arr[0];
      items.push(it);
      if (arr[0].isNotion && arr[0].watchedOn) pendingLogs.push({ itemId: arr[0].id, watchedOn: arr[0].watchedOn, rating: arr[0].rating ?? null });
      continue;
    }
    merged += arr.length - 1;
    const base = arr.find((p) => !p.isNotion) || arr[0];
    const notionItem = arr.find((p) => p.isNotion);
    const sources = arr.flatMap((p) => p.sources);
    let status = base.status, rating = base.rating, url = base.url, urlCanon = base.urlCanon, tags = base.tags, format = base.format, title = base.title;
    if (notionItem) {
      status = notionItem.status;
      rating = notionItem.rating;
      url = notionItem.url;
      urlCanon = notionItem.urlCanon;
      tags = notionItem.tags;
      title = notionItem.title;
      format = notionItem.format;
    }
    const { mergeKey, isNotion, watchedOn, ...mergedIt } = { ...base, status, rating, url, urlCanon, tags, format, title, sources };
    items.push(mergedIt);
    if (notionItem && notionItem.watchedOn) pendingLogs.push({ itemId: mergedIt.id, watchedOn: notionItem.watchedOn, rating: notionItem.rating ?? null });
  }

  const nonPrivatePeople = new Set<string>();
  for (const it of items) if (!it.private) for (const pid of it.people) nonPrivatePeople.add(pid);

  const people: Person[] = [...peopleMap.values()].map((n) => {
    const isPrivate = n.private && !nonPrivatePeople.has(n.id);
    return {
      id: n.id, name: n.name, aliases: [...n.spellings].filter((s) => s !== n.name), mergedInto: null, note: '',
      links: [...n.links], private: isPrivate, updatedAt, deletedAt: null, seq: 0,
    };
  });

  const tags: Tag[] = [...tagsMap.values()].map((n) => ({
    id: n.id, name: n.name, aliases: [...n.spellings].filter((s) => s !== n.name), mergedInto: null,
    updatedAt, deletedAt: null, seq: 0,
  }));

  const itemsCount: Record<Kind, number> = { watch: 0, site: 0, note: 0 };
  const watchByStatus: Record<WatchStatus, number> = { later: 0, watching: 0, done: 0 };
  for (const it of items) {
    itemsCount[it.kind] = (itemsCount[it.kind] || 0) + 1;
    if (it.kind === 'watch' && it.status != null) watchByStatus[it.status] = (watchByStatus[it.status] || 0) + 1;
  }
  const personOnly = drafts.filter((e) => e.d.kind === 'person').length;

  const report: BuildReport = {
    sourceLines: raw.length,
    notionRows: notion.length,
    items: itemsCount,
    watchByStatus,
    people: people.length,
    personLinks,
    personOnly,
    tags: tags.length,
    merged,
    skippedSecret,
  };

  const watchLogs: WatchLog[] = pendingLogs.map((pl) => makeLog(pl.itemId, pl.watchedOn, pl.rating));

  return { items, watchLogs, people, tags, report };
}
