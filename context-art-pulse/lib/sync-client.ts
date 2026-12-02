// Client side of the sync protocol (spec §6.4): push an outbox snapshot, then pull until the server says no more.
import { db, type RejectedRow, pendingCount } from './local';
import type { Change, SyncResult } from './sync-server';

type Fetcher = typeof fetch;
const URL = '/api/sync';
export const PUSH_BATCH = 200; // rows per push request; the server spends several round trips per row

/** Wait for any running/queued sync, then clear local data and pull from cursor 0. */
export function resetAndPull(fetcher: Fetcher = fetch): Promise<{ pulled: number }> {
  // `reset` is set synchronously before the first await, so any syncNow/scheduleSync call made
  // meanwhile waits here instead of racing the clear-and-pull below.
  if (reset) return reset;
  const p = (reset = go()).finally(() => { if (reset === p) reset = null; });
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
      for (const c of r.changes) { const k = c.table + ':' + c.row.id; if (!mine.has(k) && !unsent.has(k)) await (db as any)[c.table].put(c.row); }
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

/** One sync at a time; calls made meanwhile share a single follow-up run. */
export function syncNow(fetcher: Fetcher = fetch): Promise<Result> {
  // A reset clears and refills the local store: no sync may start until it is done.
  if (reset) return reset.then(() => syncNow(fetcher), () => syncNow(fetcher));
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
  const go = () => { syncNow().catch(() => {}); };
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
}
