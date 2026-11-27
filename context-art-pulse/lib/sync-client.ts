// Client side of the sync protocol (spec §6.4): push an outbox snapshot, then pull until the server says no more.
import { db, type RejectedRow } from './local';
import type { Change, SyncResult } from './sync-server';

type Fetcher = typeof fetch;
const URL = '/api/sync';

async function run(fetcher: Fetcher) {
  const snapshot = await db.outbox.toArray(); // only these n are cleared afterwards
  const sentNs = new Set(snapshot.map((e) => e.n!));
  const latest = new Map<string, Change>();
  for (const e of snapshot) {
    const row = await (db as any)[e.table].get(e.id);
    if (row) latest.set(e.table + ':' + e.id, { table: e.table, row });
  }
  const sent = [...latest.values()];
  let cursor = ((await db.meta.get('cursor'))?.value as number) ?? 0;
  let changes = sent, pulled = 0, more = true;

  while (more) {
    const res = await fetcher(URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cursor, changes }) });
    // R15: session gone → log in again; the outbox stays and pushes after re-login
    if (res.status === 401) globalThis.location?.assign('/login');
    if (!res.ok) throw new Error(`sync failed: ${res.status}`);
    const r = (await res.json()) as SyncResult;
    await db.transaction('rw', [db.items, db.people, db.tags, db.sites, db.collections, db.outbox, db.meta], async () => {
      // an entry that was not in the snapshot is an edit made during the sync: keep it and its local row
      const mine = new Set((await db.outbox.toArray()).filter((e) => !sentNs.has(e.n!)).map((e) => e.table + ':' + e.id));
      for (const c of r.changes) if (!mine.has(c.table + ':' + c.row.id)) await (db as any)[c.table].put(c.row);
      if (changes === sent) await db.outbox.bulkDelete([...sentNs]);
      if (r.rejected.length) {
        const kept = ((await db.meta.get('rejected'))?.value as RejectedRow[]) ?? [];
        const add = r.rejected.map((x) => ({ ...x, row: sent.find((c) => c.table === x.table && c.row.id === x.id)?.row }));
        await db.meta.put({ key: 'rejected', value: [...kept, ...add] });
      }
      await db.meta.put({ key: 'cursor', value: r.cursor });
    });
    pulled += r.changes.length;
    cursor = r.cursor; more = r.more; changes = [];
  }
  return { pushed: snapshot.length, pulled };
}

type Result = { pushed: number; pulled: number };
let running: Promise<Result> | null = null;
let queued: Promise<Result> | null = null;

/** One sync at a time; calls made meanwhile share a single follow-up run. */
export function syncNow(fetcher: Fetcher = fetch): Promise<Result> {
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
