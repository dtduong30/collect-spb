// Server side of the sync protocol (spec §6.4): apply rows one at a time (last write wins), then pull by seq.
import { TABLES, type Db, type Table } from './db';
import { enqueue } from './discord-queue';
import { COLUMNS, fromSql, toSql, type Item, type RowOf } from './types';

export type Row = RowOf[Table];
export type Change = { table: Table; row: Row };
export type Rejected = { table: string; id: string; error: string };
export type SyncResult = { cursor: number; changes: Change[]; more: boolean; created: string[]; rejected: Rejected[] };
type Q = Pick<Db, 'query'>;

export const PAGE = 500;
const isTable = (t: unknown): t is Table => (TABLES as readonly unknown[]).includes(t);

/** Whitelisted snake_case values of a client row; unknown keys are dropped. */
function columns(table: Table, row: Row): [string[], unknown[]] {
  const sql = toSql(table, row as never);
  const cols = COLUMNS[table].filter((c) => c in sql);
  return [cols, cols.map((c) => sql[c])];
}

// written only by lib/title-fetch.ts (R11): a device row may insert them but never overwrite them
export const NO_DESC = 'Link chưa có mô tả';
const SERVER_OWNED = ['fetched_title', 'title_fetch', 'title_fetch_attempts'];

/** LWW upsert: written when incoming updated_at >= stored (tie keeps incoming). Returns 'inserted' | 'updated' | 'ignored'. */
// ponytail: trusts the device clock, so a device whose clock runs ahead wins every later edit until real time passes it
// (single user, accepted in §6.4). Upgrade: clamp incoming updated_at to least(updated_at, server now()) before comparing.
async function write(q: Q, table: Table, row: Row, override: Record<string, unknown> = {}) {
  const [cols, vals] = columns(table, row);
  for (const [k, v] of Object.entries(override)) { const i = cols.indexOf(k); if (i < 0) { cols.push(k); vals.push(v); } else vals[i] = v; }
  const set = cols.filter((c) => c !== 'id' && !SERVER_OWNED.includes(c)).map((c) => `${c} = ${c === 'inbox' && table === 'items'
    // R17: a stale device row must not bring back the reason a title fetch cleared
    ? `case when items.title_fetch = 'ok' and items.inbox = '' and excluded.inbox = '${NO_DESC}' then items.inbox else excluded.inbox end`
    : `excluded.${c}`}`).join(', ');
  const r = await q.query<{ inserted: boolean }>(
    `insert into ${table} (${cols.join(', ')}, seq) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}, nextval('change_seq'))
     on conflict (id) do update set ${set}, seq = nextval('change_seq') where excluded.updated_at >= ${table}.updated_at
     returning (xmax = 0) as inserted`,
    vals,
  );
  return !r.length ? 'ignored' : r[0].inserted ? 'inserted' : 'updated';
}

const union = <T>(a: T[], b: T[], k: (x: T) => string = String) => {
  const seen = new Set(a.map(k));
  return [...a, ...b.filter((x) => !seen.has(k(x)) && seen.add(k(x)))];
};

/**
 * Same url_canon/code created on two devices: merge into the live row, store the incoming id tombstoned.
 * Only for a new or tombstoned id (a retried push re-merges): a live item edited into another's url/code is rejected (merging would drop its status/note).
 */
async function mergeDuplicate(q: Q, inc: Item): Promise<boolean> {
  if ((await q.query(`select 1 from items where id = $1 and deleted_at is null`, [inc.id])).length) return false;
  const [live] = await q.query(
    `select * from items where deleted_at is null and id <> $1
       and ((url_canon is not null and url_canon = $2) or (code is not null and code = $3)) limit 1 for update`,
    [inc.id, inc.urlCanon ?? null, inc.code ?? null],
  );
  if (!live) return false;
  const cur = fromSql('items', live);
  await q.query(
    `update items set sources = $2, people = $3, tags = $4, seq = nextval('change_seq') where id = $1`,
    [cur.id, JSON.stringify(union(cur.sources, inc.sources || [], (s) => [s.origin, s.group, s.raw, s.pos].join('\u0000')) /* jsonb reorders keys */),
      union(cur.people, inc.people || []), union(cur.tags, inc.tags || [])],
  );
  await write(q, 'items', inc, { deleted_at: inc.deletedAt ?? new Date().toISOString() });
  return true;
}

export type SyncBody = { cursor: number; changes: Change[] };
/** Validates the request shape. Entries of changes are checked per row later (bad ones go to rejected). */
export function parseSyncBody(b: any): { body: SyncBody } | { error: string } {
  if (!b || typeof b !== 'object' || !Number.isSafeInteger(b.cursor) || b.cursor < 0 || !Array.isArray(b.changes))
    return { error: 'body must be { cursor: integer >= 0, changes: [] }' };
  return { body: { cursor: b.cursor, changes: b.changes } };
}

export async function applyAndPull(db: Db, body: { cursor: number; changes: Change[] }): Promise<SyncResult> {
  const created: string[] = [], rejected: Rejected[] = [], ignored: { table: Table; id: string }[] = [];
  for (const c of body.changes as unknown[]) {
    if (!c || typeof c !== 'object' || !('row' in c) || !c.row || typeof c.row !== 'object') {
      rejected.push({ table: String((c as any)?.table ?? ''), id: '', error: 'change must be { table, row }' });
      continue;
    }
    const { table, row } = c as Change;
    const id = typeof row?.id === 'string' ? row.id : '';
    const reject = (error: string) => rejected.push({ table: String(table), id, error });
    if (!isTable(table)) { reject('unknown table'); continue; }
    if (!id || typeof row.updatedAt !== 'string' || Number.isNaN(Date.parse(row.updatedAt))) { reject('id and updatedAt required'); continue; }
    try {
      // other tables are one statement: a transaction adds only round trips. Items read, write and enqueue together.
      const r = table !== 'items' ? await write(db, table, row) : await db.transaction(async (tx) => {
        const [stored] = await tx.query(`select * from items where id = $1`, [id]);
        const prev = stored && fromSql('items', stored);
        const r = await write(tx, table, row);
        // R14: a Discord job for each item row actually written; the stored row fills fields the device left out
        if (r !== 'ignored') await enqueue(tx, { ...prev, ...row } as Item, prev);
        return r;
      });
      if (r === 'inserted' && table === 'items' && !row.deletedAt) created.push(id);
      if (r === 'ignored') ignored.push({ table, id }); // stored row is newer: send it back even if seq <= cursor
    } catch (e: any) {
      if (table === 'items' && e?.code === '23505') {
        try { if (await db.transaction((tx) => mergeDuplicate(tx, row as Item))) continue; } catch (e2: any) { e = e2; }
      }
      reject(e?.code === '23505' ? 'url or code already used by another item' : String(e?.message || e).slice(0, 200));
    }
  }

  // each table's first PAGE+1 rows past the cursor contain the global first PAGE rows by seq
  const cursor = Number(body.cursor) || 0;
  const all: (Change & { seq: number })[] = [];
  for (const table of TABLES)
    for (const r of await db.query(`select * from ${table} where seq > $1 order by seq limit ${PAGE + 1}`, [cursor])) {
      const row = fromSql(table, r);
      all.push({ table, row, seq: row.seq });
    }
  all.sort((a, b) => a.seq - b.seq);
  const page = all.slice(0, PAGE);
  const sent = new Set(page.map((c) => c.table + ':' + c.row.id));
  const extra: Change[] = [];
  for (const { table, id } of ignored) {
    if (sent.has(table + ':' + id)) continue;
    sent.add(table + ':' + id);
    for (const r of await db.query(`select * from ${table} where id = $1`, [id])) extra.push({ table, row: fromSql(table, r) });
  }
  return {
    cursor: page.length ? page[page.length - 1].seq : cursor,
    changes: [...page.map(({ table, row }) => ({ table, row })), ...extra],
    more: all.length > PAGE,
    created,
    rejected,
  };
}
