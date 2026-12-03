// Row types matching spec §6.2: camelCase in TS, snake_case in SQL.
import type { Table } from './db';

export type Kind = 'watch' | 'site' | 'note';
export type Format = 'film' | 'series' | 'clip' | 'folder' | 'playlist';
export type WatchStatus = 'later' | 'watching' | 'done';
export type LinkState = 'alive' | 'dead' | 'unknown';
export type Source = { origin: string; group: string; raw: string; pos?: number };

type Row = { updatedAt: string; deletedAt: string | null; seq: number };

export type Item = Row & {
  id: string; kind: Kind; title: string; url: string | null; urlCanon: string | null;
  private: boolean; tags: string[]; people: string[]; note: string; archived: boolean; sources: Source[];
  addedAt: string;
  format: Format | null; code: string | null; status: WatchStatus | null; rating: number | null; keyword: string | null;
  linkState: LinkState | null; linkCheckedAt: string | null; linkFailCount: number; fetchedTitle: string | null; review: boolean;
};

export type WatchLog = Row & { id: string; itemId: string; watchedOn: string; rating: number | null; rewatch: boolean; note: string };

export type Person = Row & { id: string; name: string; aliases: string[]; mergedInto: string | null; note: string; links: string[]; private: boolean };

export type TagGroup = 'genre' | 'country' | 'mood' | 'other';
/** grp: the author's choice; absent/null = guessed from the name (lib/tagGroup.ts) */
export type Tag = Row & { id: string; name: string; aliases: string[]; mergedInto: string | null; grp?: TagGroup | null };

export type FilterQuery = { kind?: Kind; status?: WatchStatus; format?: Format; tags?: string[]; people?: string[]; text?: string };

export type SavedFilter = Row & { id: string; name: string; query: FilterQuery; private: boolean; position: number };

export type RowOf = { items: Item; watch_logs: WatchLog; people: Person; tags: Tag; saved_filters: SavedFilter };

export const SERVER_OWNED = ['link_state', 'link_checked_at', 'link_fail_count', 'fetched_title'] as const;

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const TS = new Set(['updatedAt', 'deletedAt', 'addedAt', 'linkCheckedAt']);
// a SQL date parsed by a driver is a Date at local midnight: read its local parts, never toISOString (shifts east of UTC)
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function toSql<T extends Table>(table: T, row: RowOf[T]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const sn = snake(k);
    if (k === 'sources' && Array.isArray(v)) out[sn] = JSON.stringify(v);
    else if (k === 'query' && typeof v === 'object') out[sn] = JSON.stringify(v);
    else if (k === 'watchedOn') out[sn] = v instanceof Date ? ymd(v) : String(v);
    else out[sn] = v;
  }
  return out;
}

export function fromSql<T extends Table>(table: T, row: Record<string, unknown>): RowOf[T] {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const c = camel(k);
    if (c === 'sources' && typeof v === 'string') out[c] = JSON.parse(v);
    else if (c === 'query' && typeof v === 'string') out[c] = JSON.parse(v);
    else if (c === 'watchedOn') {
      out[c] = v instanceof Date ? ymd(v) : String(v).slice(0, 10);
    }
    else if (TS.has(c) && v != null) out[c] = new Date(v as string).toISOString();
    else if (c === 'seq') out[c] = Number(v);
    else out[c] = v;
  }
  return out as RowOf[T];
}

/** Writable SQL columns per table (spec §6.2, minus seq). Only these ever reach SQL from client rows. */
const BASE = ['id', 'updated_at', 'deleted_at'];
export const COLUMNS: Record<Table, readonly string[]> = {
  items: [...BASE, 'kind', 'title', 'url', 'url_canon', 'private', 'tags', 'people', 'note', 'archived', 'sources', 'added_at',
    'format', 'code', 'status', 'rating', 'keyword', 'link_state', 'link_checked_at', 'link_fail_count', 'fetched_title', 'review'],
  watch_logs: [...BASE, 'item_id', 'watched_on', 'rating', 'rewatch', 'note'],
  people: [...BASE, 'name', 'aliases', 'merged_into', 'note', 'links', 'private'],
  tags: [...BASE, 'name', 'aliases', 'merged_into', 'grp'],
  saved_filters: [...BASE, 'name', 'query', 'private', 'position'],
};
