'use client';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/local';
import type { Store } from '@/lib/views';
import { reuseRows, reuseMap } from '@/lib/reuse';

/** Previous stable store result. Keeps object identities across writes so downstream
 *  memo/useMemo rows, search haystackes and palette indices do not churn. */
let prevStore: Store | undefined;

/** Build the raw store from current DB reads (no reuse). */
async function readStore(): Promise<Store> {
  const [items, logs, people, tags, filters] = await Promise.all([
    db.items.toArray(), db.watch_logs.toArray(), db.people.toArray(), db.tags.toArray(), db.saved_filters.toArray(),
  ]);
  return {
    items,
    logs: logs.filter((l) => !l.deletedAt),
    people: new Map(people.map((p) => [p.id, p])),
    tags: new Map(tags.map((t) => [t.id, t])),
    filters: filters.filter((f) => !f.deletedAt).sort((a, b) => a.position - b.position),
  };
}

/** Return `prev` itself when nothing changed; otherwise a new store that reuses
 *  every row whose content (ignoring server-owned `seq`) is unchanged. */
function reuseStore(prev: Store, next: Store): Store {
  const items = reuseRows(prev.items, next.items);
  const logs = reuseRows(prev.logs, next.logs);
  const filters = reuseRows(prev.filters, next.filters);
  const people = reuseMap(prev.people, [...next.people.values()]);
  const tags = reuseMap(prev.tags, [...next.tags.values()]);
  if (items === prev.items && logs === prev.logs && filters === prev.filters && people === prev.people && tags === prev.tags) return prev;
  return { items, logs, people, tags, filters };
}

/** Every v2 table from the device store, live. undefined until the first read finishes. */
export function useStore(): Store | undefined {
  return useLiveQuery(async () => {
    const prev = prevStore;
    const next = await readStore();
    const stable = prev ? reuseStore(prev, next) : next;
    prevStore = stable;
    return stable;
  });
}
