import MiniSearch from 'minisearch';
import { fold } from './fold';
import { siteOf } from './parse';
import type { Item, Person, Tag } from './types';

type Ctx = { people: Map<string, Person>; tags: Map<string, Tag> };
export type Index = { ms: MiniSearch<Item>; items: Map<string, Item>; people: MiniSearch<Person>; ctx: Ctx };

const names = <T extends { name: string; aliases: string[] }>(m: Map<string, T>, ids: string[]) =>
  ids.flatMap((id) => { const r = m.get(id); return r ? [r.name, ...r.aliases] : []; }).join(' ');

const codeText = (c: string | null) => (c ? `${c} ${(c.match(/\d+/g) ?? []).join(' ')}` : '');

const opts = {
  // splits FC2-PPV-3692007 into fc 2 ppv 3692007; letter<->digit boundaries too, so abc925 = abc 925
  tokenize: (s: string) => s.replace(/(\p{L})(?=\p{N})/gu, '$1 ').replace(/(\p{N})(?=\p{L})/gu, '$1 ').split(/[\s\p{P}\p{S}]+/u).filter(Boolean),
  processTerm: (t: string) => fold(t),
};

function fields(ctx: Ctx) {
  return (it: Item, f: string): string => {
    switch (f) {
      case 'code': return codeText(it.code);
      case 'people': return names(ctx.people, it.people);
      case 'tags': return names(ctx.tags, it.tags);
      case 'site': { if (!it.url) return ''; const x = siteOf(it.url); return `${x.key} ${x.domain}`; }
      default: return String((it as Record<string, unknown>)[f] ?? '');
    }
  };
}

const docBoost = (it: Item) => (it.status === 'later' || it.status === 'watching') ? 1.3 : 1;

export function buildIndex(items: Item[], ctx: Ctx): Index {
  const ms = new MiniSearch<Item>({
    fields: ['title', 'fetchedTitle', 'code', 'keyword', 'people', 'tags', 'note', 'site'],
    extractField: fields(ctx), ...opts,
  });
  const ix: Index = {
    ms, items: new Map(), ctx,
    people: new MiniSearch<Person>({ fields: ['name', 'aliasText'], extractField: (p, f) => (f === 'id' ? p.id : f === 'name' ? p.name : p.aliases.join(' ')), ...opts }),
  };
  const live = items.filter((i) => !i.deletedAt); // archived stay searchable, `visible` filters per query
  ms.addAll(live);
  for (const i of live) ix.items.set(i.id, i);
  ix.people.addAll([...ctx.people.values()].filter((p) => !p.deletedAt && !p.mergedInto));
  return ix;
}

const fuzzy = (term: string) => (term.length > 4 ? 0.2 : false); // short terms exact: fewer noisy hits

export function search(ix: Index, q: string, visible: (it: Item) => boolean): { people: Person[]; watch: Item[]; source: Item[] } {
  const out = { people: [] as Person[], watch: [] as Item[], source: [] as Item[] };
  if (!q.trim()) return out;
  const hits = ix.ms.search(q, {
    prefix: true, fuzzy, combineWith: 'AND',
    boost: { code: 3, people: 3, title: 2, keyword: 2, tags: 1.5 },
    boostDocument: (id) => {
      const it = ix.items.get(id);
      return (it?.status === 'later' || it?.status === 'watching') ? 1.3 : 1;
    },
  });
  for (const h of hits) {
    const it = ix.items.get(h.id);
    if (it && visible(it)) out[it.kind === 'watch' ? 'watch' : 'source'].push(it);
  }
  const pids = new Set(ix.people.search(q, { prefix: true, fuzzy, combineWith: 'AND' }).map((h) => h.id));
  if (pids.size) {
    const seen = new Set<string>();
    for (const it of ix.items.values()) if (visible(it)) for (const p of it.people) if (pids.has(p)) seen.add(p);
    out.people = [...seen].map((id) => ix.ctx.people.get(id)!).filter(Boolean);
  }
  return out;
}

export function lazySearch(build: (items: Item[], ctx: Ctx) => Index = buildIndex) {
  let ix: Index | null = null, last: unknown[] = [];
  const ensure = (items: Item[], ctx: Ctx) => {
    const deps = [items, ctx.people, ctx.tags];
    if (!ix || deps.some((d, i) => d !== last[i])) { ix = build(items, ctx); last = deps; }
    return ix;
  };
  const run = (items: Item[], ctx: Ctx, q: string, visible: (it: Item) => boolean): { people: Person[]; watch: Item[]; source: Item[] } | null =>
    q.trim() ? search(ensure(items, ctx), q, visible) : null;
  /** Build the index ahead of the first keystroke (call when the palette opens, at idle time). */
  return Object.assign(run, { warm: (items: Item[], ctx: Ctx) => { ensure(items, ctx); } });
}
