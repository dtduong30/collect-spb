// Client side of the sync protocol (spec §6.4): push an outbox snapshot, then pull until the server says no more.
import { db, type RejectedRow, pendingCount } from './local';
import type { Change, SyncResult } from './sync-server';

type Fetcher = typeof fetch;
const URL = '/api/sync';
const IDS_URL = '/api/ids';
export const PUSH_BATCH = 200; // rows per push request; the server spends several round trips per row

const TABLES = ['items', 'watch_logs', 'people', 'tags', 'saved_filters'] as const;

/** Fetch every server id and remove local rows that are no longer on the server.
 * Rows pending in the outbox (unsynced creates/edits) are kept.
 * Waits for any running sync or reset first. Returns the number of rows removed. */
export function reconcile(fetcher: Fetcher = fetch): Promise<{ removed: number }> {
  // Holds the same exclusive slot as a reset: no sync may pull rows between the id snapshot and the delete,
  // or a row created on another device meanwhile would be missing from the list and deleted here for good.
  if (reconciling) return reconciling;
  const p: Promise<{ removed: number }> = go().finally(() => { if (reconciling === p) reconciling = null; });
  reconciling = p;
  return p;
  async function go(): Promise<{ removed: number }> {
  if (reset) await reset.catch(() => {});
  while (running) await running.catch(() => {});

  const res = await fetcher(IDS_URL);
  // R15: session gone → log in again; nothing removed.
  if (res.status === 401) { globalThis.location?.assign('/login'); return { removed: 0 }; }
  if (!res.ok) return { removed: 0 };

  const serverIds = (await res.json()) as Record<string, string[]>;
  let removed = 0;

  await db.transaction('rw', [...TABLES.map((t) => (db as any)[t]), db.outbox], async () => {
    // Snapshot pending outbox entries inside the transaction so a late sync can't race us.
    const pending = new Set((await db.outbox.toArray()).map((e: any) => e.table + ':' + e.id));
    for (const table of TABLES) {
      const keep = new Set(serverIds[table] ?? []);
      const all = await (db as any)[table].toArray();
      const toDelete = all.filter((row: any) => !keep.has(row.id) && !pending.has(table + ':' + row.id));
      for (const row of toDelete) {
        await (db as any)[table].delete(row.id);
        removed++;
      }
    }
  });

  return { removed };
  }
}

/** Wait for any running/queued sync, then clear local data and pull from cursor 0. */
export function resetAndPull(fetcher: Fetcher = fetch): Promise<{ pulled: number }> {
  // `reset` is set synchronously before the first await, so any syncNow/scheduleSync call made
  // meanwhile waits here instead of racing the clear-and-pull below.
  if (reset) return reset;
  // the lock is the wrapped promise itself, so the finally can tell it is still the current one and release it
  const p: Promise<{ pulled: number }> = go().finally(() => { if (reset === p) reset = null; });
  reset = p;
  return p;
  async function go(): Promise<{ pulled: number }> {
    // Wait for any running sync to finish. A queued follow-up defers to `reset` via syncNow.
    while (running) await running.catch(() => {});
    // One Dexie transaction to clear all data tables, outbox, and the cursor/rejected meta keys.
    // Keep 'pin' and any other meta keys.
    await db.transaction('rw', [db.items, db.watch_logs, db.people, db.tags, db.saved_filters, db.outbox, db.meta], async () => {
      await Promise.all([
        db.items.clear(),
        db.watch_logs.clear(),
        db.people.clear(),
        db.tags.clear(),
        db.saved_filters.clear(),
        db.outbox.clear(),
        db.meta.delete('cursor'),
        db.meta.delete('rejected'),
      ]);
    });
    // Run the normal pull from cursor 0 with an empty outbox.
    return run(fetcher);
  }
}

/** Number of pending rows in the outbox. */
export function pendingChanges(): Promise<number> {
  return pendingCount();
}

async function run(fetcher: Fetcher) {
  const snapshot = await db.outbox.toArray(); // only these n are cleared afterwards
  const sentNs = new Set(snapshot.map((e) => e.n!));
  const latest = new Map<string, Change>();
  const nsOf = new Map<string, number[]>(); // outbox entries each pushed row stands for
  for (const e of snapshot) {
    const k = e.table + ':' + e.id;
    const row = await (db as any)[e.table].get(e.id);
    if (row) latest.set(k, { table: e.table, row });
    nsOf.set(k, [...(nsOf.get(k) ?? []), e.n!]);
  }
  const all = [...latest.entries()];
  const unsent = new Set(all.map(([k]) => k)); // rows in later batches: a pulled server copy must not overwrite them
  const queue: [string, Change][][] = [];
  for (let i = 0; i < all.length; i += PUSH_BATCH) queue.push(all.slice(i, i + PUSH_BATCH));
  // entries whose row is gone are never sent; clear them with the first request
  const orphan = snapshot.filter((e) => !latest.has(e.table + ':' + e.id)).map((e) => e.n!);
  let cursor = ((await db.meta.get('cursor'))?.value as number) ?? 0;
  let pulled = 0, first = true;

  for (;;) {
    const batch = queue.shift() ?? [];
    const changes = batch.map(([, c]) => c);
    const clear = batch.flatMap(([k]) => nsOf.get(k)!);
    if (first) clear.push(...orphan);
    first = false;
    const res = await fetcher(URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cursor, changes }) });
    // R15: session gone → log in again; the outbox stays and pushes after re-login
    if (res.status === 401) globalThis.location?.assign('/login');
    if (!res.ok) throw new Error(`sync failed: ${res.status}`); // earlier batches are already cleared; the rest stay for next sync
    const r = (await res.json()) as SyncResult;
    for (const [k] of batch) unsent.delete(k); // pushed: the server copy in this response is now authoritative
    await db.transaction('rw', [db.items, db.watch_logs, db.people, db.tags, db.saved_filters, db.outbox, db.meta], async () => {
      // an entry that was not in the snapshot is an edit made during the sync: keep it and its local row
      const mine = new Set((await db.outbox.toArray()).filter((e) => !sentNs.has(e.n!)).map((e) => e.table + ':' + e.id));
      for (const c of r.changes) {
        const k = c.table + ':' + c.row.id;
        if (mine.has(k) || unsent.has(k)) continue;
        const t = (db as any)[c.table];
        const cur = await t.get(c.row.id);
        if (cur && sameRow(cur, c.row as unknown as Record<string, unknown>)) continue; // our own push echoed back: a write would only re-render
        await t.put(c.row);
      }
      await db.outbox.bulkDelete(clear);
      if (r.rejected.length) {
        const kept = ((await db.meta.get('rejected'))?.value as RejectedRow[]) ?? [];
        const add = r.rejected.map((x) => ({ ...x, row: changes.find((c) => c.table === x.table && c.row.id === x.id)?.row }));
        await db.meta.put({ key: 'rejected', value: [...kept, ...add] });
      }
      await db.meta.put({ key: 'cursor', value: r.cursor });
    });
    pulled += r.changes.length;
    cursor = r.cursor;
    if (!queue.length && !r.more) break; // push every batch first, then pull until the server is done
  }
  return { pushed: snapshot.length, pulled };
}

type Result = { pushed: number; pulled: number };
let running: Promise<Result> | null = null;
let queued: Promise<Result> | null = null;
let reset: Promise<{ pulled: number }> | null = null;
let reconciling: Promise<{ removed: number }> | null = null;

/** One sync at a time; calls made meanwhile share a single follow-up run. */
export function syncNow(fetcher: Fetcher = fetch): Promise<Result> {
  // A reset clears and refills the local store: no sync may start until it is done.
  if (reset) return reset.then(() => syncNow(fetcher), () => syncNow(fetcher));
  if (reconciling) return reconciling.then(() => syncNow(fetcher), () => syncNow(fetcher));
  if (!running) return (running = run(fetcher).finally(() => (running = null)));
  return (queued ??= running.catch(() => {}).then(() => { queued = null; return syncNow(fetcher); }));
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Debounced (1 s) background sync; offline failures are fine, the outbox keeps the rows. */
export function scheduleSync() {
  clearTimeout(timer);
  timer = setTimeout(() => { syncNow().catch(retryInBackground); }, 1000);
}

/** After a failed sync, ask for Background Sync (Android Chrome); sw.js then tells the page to run syncNow. */
function retryInBackground() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller) return;
  navigator.serviceWorker.ready.then((r) => (r as any).sync?.register('sync')).catch(() => {});
}

/** Sync on open, visibilitychange, focus, online and every 3 minutes while visible. Returns a cleanup fn. */
export function startSyncTriggers(): () => void {
  if (typeof window === 'undefined') return () => {};
  // Reconcile once per page load, right after the first successful sync.
  let reconciled = false;
  const go = () => {
    syncNow().then(() => {
      if (!reconciled) { reconciled = true; reconcile().catch(() => {}); } // once per mount; failure ignored
    }).catch(() => {});
  };
  const onVisible = () => { if (document.visibilityState === 'visible') go(); };
  const tick = setInterval(() => { if (document.visibilityState === 'visible') go(); }, 3 * 60 * 1000);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', go);
  window.addEventListener('online', go);
  go();
  return () => { clearInterval(tick); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', go); window.removeEventListener('online', go); };
}

/** Test-only: clear module state (running/queued/reset promises). */
export function __testReset(): void {
  running = null;
  queued = null;
  reset = null;
  reconciling = null;
}

/** Same row apart from the server-owned `seq` (key order ignored). The server bumps seq when it echoes a pushed row back. */
export function sameRow(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.delete('seq');
  for (const k of keys) if (!(k in a) || !(k in b) || JSON.stringify(a[k]) !== JSON.stringify(b[k])) return false;
  return true;
}
