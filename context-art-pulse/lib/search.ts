import MiniSearch from 'minisearch';
import { fold } from './fold';
import type { Item, Person, Tag, Collection } from './types';

type Ctx = { people: Map<string, Person>; tags: Map<string, Tag>; collections: Map<string, Collection> };
export type Index = { ms: MiniSearch<Item>; items: Map<string, Item>; people: MiniSearch<Person>; ctx: Ctx };

const names = <T extends { name: string; aliases: string[] }>(m: Map<string, T>, ids: string[]) =>
  ids.flatMap((id) => { const r = m.get(id); return r ? [r.name, ...r.aliases] : []; }).join(' ');

// Code also as its digit runs, so `fc2 3692007` and `3692007` both match FC2-PPV-3692007.
const codeText = (c: string | null) => (c ? `${c} ${(c.match(/\d+/g) ?? []).join(' ')}` : '');

const opts = {
  tokenize: (s: string) => s.split(/[\s\p{P}\p{S}]+/u).filter(Boolean), // splits FC2-PPV-3692007 into fc2, ppv, 3692007
  processTerm: (t: string) => fold(t),
};

function fields(ctx: Ctx) {
  return (it: Item, f: string): string => {
    switch (f) {
      case 'code': return codeText(it.code);
      case 'people': return names(ctx.people, it.people);
      case 'tags': return names(ctx.tags, it.tags);
      case 'collection': return (it.collectionId && ctx.collections.get(it.collectionId)?.name) || '';
      default: return String((it as Record<string, unknown>)[f] ?? '');
    }
  };
}

export function buildIndex(items: Item[], ctx: Ctx): Index {
  const ms = new MiniSearch<Item>({
    fields: ['title', 'fetchedTitle', 'code', 'people', 'tags', 'url', 'collection', 'note'],
    extractField: fields(ctx), ...opts,
  });
  const ix: Index = {
    ms, items: new Map(), ctx,
    people: new MiniSearch<Person>({ fields: ['name', 'aliasText'], extractField: (p, f) => (f === 'id' ? p.id : f === 'name' ? p.name : p.aliases.join(' ')), ...opts }),
  };
  const live = items.filter((i) => !i.deletedAt); // not selectors.live: secret/archived stay searchable, `visible` filters per query
  ms.addAll(live);
  for (const i of live) ix.items.set(i.id, i);
  ix.people.addAll([...ctx.people.values()].filter((p) => !p.deletedAt && !p.mergedInto));
  return ix;
}

export function updateIndex(ix: Index, item: Item): void {
  if (ix.items.has(item.id)) ix.ms.discard(item.id);
  ix.items.delete(item.id);
  if (item.deletedAt) return;
  ix.ms.add(item);
  ix.items.set(item.id, item);
}

const fuzzy = (term: string) => (term.length > 4 ? 0.2 : false);

export function search(ix: Index, q: string, visible: (it: Item) => boolean): { people: Person[]; watch: Item[]; source: Item[] } {
  const out = { people: [] as Person[], watch: [] as Item[], source: [] as Item[] };
  if (!q.trim()) return out;
  const hits = ix.ms.search(q, {
    prefix: true, fuzzy, combineWith: 'AND',
    boost: { code: 3, people: 3, title: 2, tags: 1.5, url: 0.5 },
    boostDocument: (id) => {
      const it = ix.items.get(id);
      return (it?.status === 'Sẽ xem' || it?.status === 'Đang xem' ? 1.3 : 1) * (it?.inbox ? 0.6 : 1);
    },
  });
  for (const h of hits) {
    const it = ix.items.get(h.id);
    if (it && visible(it)) out[it.type === 'watch' ? 'watch' : 'source'].push(it);
  }
  const pids = new Set(ix.people.search(q, { prefix: true, fuzzy, combineWith: 'AND' }).map((h) => h.id));
  if (pids.size) {
    const seen = new Set<string>();
    for (const it of ix.items.values()) if (visible(it)) for (const p of it.people) if (pids.has(p)) seen.add(p);
    out.people = [...seen].map((id) => ix.ctx.people.get(id)!).filter(Boolean);
  }
  return out;
}
