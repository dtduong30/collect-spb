'use client';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/local';
import type { Store } from '@/lib/views';

/** Every v2 table from the device store, live. undefined until the first read finishes. */
export function useStore(): Store | undefined {
  return useLiveQuery(async () => {
    const [items, logs, people, tags, filters] = await Promise.all([
      db.items.toArray(), db.watch_logs.toArray(), db.people.toArray(), db.tags.toArray(), db.saved_filters.toArray(),
    ]);
    return {
      items, logs: logs.filter((l) => !l.deletedAt),
      people: new Map(people.map((p) => [p.id, p])), tags: new Map(tags.map((t) => [t.id, t])),
      filters: filters.filter((f) => !f.deletedAt).sort((a, b) => a.position - b.position),
    };
  });
}
