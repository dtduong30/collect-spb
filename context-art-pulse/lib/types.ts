// Row types matching spec §6.2: camelCase in TS, snake_case in SQL.
import type { Kind, Source, Status } from './parse';
import type { Table } from './db';

type Row = { updatedAt: string; deletedAt: string | null; seq: number };

export type Item = Row & {
  id: string; type: 'watch' | 'source'; kind: Exclude<Kind, 'person'>;
  title: string; url: string | null; urlCanon: string | null; code: string | null;
  people: string[]; tags: string[]; siteId: string | null; collectionId: string | null;
  status: Exclude<Status, ''> | null; progress: string | null; note: string | null;
  nsfw: boolean; secret: boolean; inbox: string; archived: boolean;
  fetchedTitle: string | null; titleFetch: string | null; titleFetchAttempts: number; postToDiscord: boolean;
  sources: Source[]; addedAt: string;
};
export type Person = Row & { id: string; name: string; aliases: string[]; mergedInto: string | null };
export type Tag = Row & { id: string; name: string; grp: string; aliases: string[]; mergedInto: string | null };
export type Site = Row & { id: string; name: string; domains: string[]; folder: boolean; nsfw: boolean; aliases: string[]; mergedInto: string | null };
export type Collection = Row & { id: string; name: string; channel: string };
export type RowOf = { items: Item; people: Person; tags: Tag; sites: Site; collections: Collection };

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const TS = new Set(['updatedAt', 'deletedAt', 'addedAt']);

export function toSql<T extends Table>(table: T, row: RowOf[T]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[snake(k)] = k === 'sources' ? JSON.stringify(v) : v;
  return out;
}

export function fromSql<T extends Table>(table: T, row: Record<string, unknown>): RowOf[T] {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const c = camel(k);
    out[c] = TS.has(c) && v != null ? new Date(v as string).toISOString()
      : c === 'seq' ? Number(v)
      : c === 'sources' && typeof v === 'string' ? JSON.parse(v)
      : v;
  }
  return out as RowOf[T];
}

/** Writable SQL columns per table (spec §6.2, minus seq). Only these ever reach SQL from client rows. */
const BASE = ['id', 'updated_at', 'deleted_at'];
export const COLUMNS: Record<Table, readonly string[]> = {
  items: [...BASE, 'type', 'kind', 'title', 'url', 'url_canon', 'code', 'people', 'tags', 'site_id', 'collection_id', 'status',
    'progress', 'note', 'nsfw', 'secret', 'inbox', 'archived', 'fetched_title', 'title_fetch', 'title_fetch_attempts',
    'post_to_discord', 'sources', 'added_at'],
  people: [...BASE, 'name', 'aliases', 'merged_into'],
  tags: [...BASE, 'name', 'grp', 'aliases', 'merged_into'],
  sites: [...BASE, 'name', 'domains', 'folder', 'nsfw', 'aliases', 'merged_into'],
  collections: [...BASE, 'name', 'channel'],
};
