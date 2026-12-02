// Device store (Dexie): the app reads/writes here; the outbox feeds sync-client. Rows are camelCase like the wire.
import Dexie, { type EntityTable } from 'dexie';
import type { Table } from './db';
import type { RowOf } from './types';
import { scheduleSync } from './sync-client';

export type OutboxEntry = { n?: number; table: Table; id: string };
export type RejectedRow = { table: string; id: string; error: string; row?: unknown };
type T<K extends Table> = EntityTable<RowOf[K], 'id'>;

export const db = new Dexie('art-pulse') as Dexie & {
  items: T<'items'>; watch_logs: T<'watch_logs'>; people: T<'people'>; tags: T<'tags'>; saved_filters: T<'saved_filters'>;
  outbox: EntityTable<OutboxEntry, 'n'>; meta: EntityTable<{ key: string; value: unknown }, 'key'>;
};
db.version(1).stores({
  items: 'id, type, kind, siteId, status, inbox, addedAt, *people, *tags',
  people: 'id', tags: 'id', sites: 'id', collections: 'id',
  outbox: '++n, table, id',
  meta: 'key',
});
db.version(2).stores({
  items: 'id, type, kind, siteId, status, inbox, addedAt, *people, *tags',
  people: 'id', tags: 'id', sites: 'id', collections: 'id, channel',
  outbox: '++n, table, id',
  meta: 'key',
}).upgrade(async (tx) => {
  const collections = tx.table('collections');
  const sites = tx.table('sites');
  for (const c of await collections.toArray()) if (!('channel' in c)) await collections.put({ ...c, channel: '' });
  for (const s of await sites.toArray()) {
    if (!('aliases' in s)) await sites.put({ ...s, aliases: [], mergedInto: null });
    if (!('mergedInto' in s)) await sites.put({ ...s, mergedInto: null });
  }
});
db.version(3).stores({
  items: 'id, kind, status, archived, review, addedAt, *people, *tags',
  watch_logs: 'id, itemId, watchedOn',
  people: 'id', tags: 'id', saved_filters: 'id', sites: null, collections: null,
  outbox: '++n, table, id',
  meta: 'key',
}).upgrade(async (tx) => {
  // v3: data tables changed; clear everything except the local-only pin
  await Promise.all([
    tx.table('items').clear(),
    tx.table('watch_logs').clear(),
    tx.table('people').clear(),
    tx.table('tags').clear(),
    tx.table('saved_filters').clear(),
    tx.table('outbox').clear(),
    tx.table('meta').delete('cursor'),
  ]);
});

/** Stamps updatedAt, stores the row and queues it for sync in one transaction. */
export async function write<K extends Table>(table: K, row: RowOf[K]): Promise<void> {
  const r = { ...row, updatedAt: new Date().toISOString() };
  await db.transaction('rw', db[table], db.outbox, async () => {
    await (db[table] as EntityTable<any, 'id'>).put(r);
    await db.outbox.add({ table, id: r.id });
  });
  scheduleSync();
}

/** Fresh read + change + write in one rw transaction, so a sync pull can't land between the read and the write.
 *  Returns the stored row, or undefined when the row is missing or `fn` returns undefined (nothing written). */
export async function update<K extends Table>(table: K, id: string, fn: (cur: RowOf[K]) => RowOf[K] | undefined): Promise<RowOf[K] | undefined> {
  const t = db.table<RowOf[K], string>(table);
  const r = await db.transaction('rw', t, db.outbox, async () => {
    const cur = await t.get(id);
    const next = cur && fn(cur);
    if (!next) return undefined;
    const row = { ...next, updatedAt: new Date().toISOString() };
    await t.put(row);
    await db.outbox.add({ table, id: row.id });
    return row;
  });
  if (r) scheduleSync();
  return r;
}

/** `update` over many ids inside one rw transaction (nested update() calls join it): one live-query notification, all-or-nothing. */
export async function updateMany<K extends Table>(table: K, ids: string[], fn: (cur: RowOf[K]) => RowOf[K] | undefined): Promise<void> {
  await db.transaction('rw', db.table(table), db.outbox, async () => { for (const id of ids) await update(table, id, fn); });
}

/** Outbox size; wrap in useLiveQuery(pendingCount) for the header dot. */
export const pendingCount = () => db.outbox.count();

/** Rows the server refused (kept aside, not lost). */
export async function rejectedRows(): Promise<RejectedRow[]> {
  return ((await db.meta.get('rejected'))?.value as RejectedRow[]) ?? [];
}
