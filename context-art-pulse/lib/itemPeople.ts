// Watch item <-> people links: add an actor by name (reuse or create) and detach one.
// Writes go through local.write/update so they are stamped, queued for sync and schedule a sync.
import { db, update, write } from './local';
import { personId } from './names';
import type { Person } from './types';

/**
 * Link a person to an item by name: reuses the existing person for personId(name) — the folded
 * (accent-insensitive) key — or creates one, then attaches it to the item without duplicates.
 * Returns the person id.
 */
export async function addPersonByName(itemId: string, name: string, isPrivate: boolean): Promise<string> {
  const pid = personId(name);
  const existing = await db.people.get(pid);
  if (!existing || existing.deletedAt || existing.mergedInto) {
    const person: Person = {
      id: pid, name, aliases: [], mergedInto: null, note: '', links: [],
      private: isPrivate, updatedAt: new Date().toISOString(), deletedAt: null, seq: 0,
    };
    await write('people', person);
  }
  await update('items', itemId, (cur) => (cur.people.includes(pid) ? undefined : { ...cur, people: [...cur.people, pid] }));
  return pid;
}

/** Detach a person from an item (the person row itself is kept). No-op when not linked. Returns an undo that re-adds the person at its previous position. */
export async function removePersonFrom(itemId: string, personId: string): Promise<() => Promise<void>> {
  const cur = await db.items.get(itemId);
  const prev = cur ? [...cur.people] : null;
  await update('items', itemId, (c) => (c.people.includes(personId) ? { ...c, people: c.people.filter((p) => p !== personId) } : undefined));
  return async () => {
    if (!prev) return;
    await update('items', itemId, (c) => (c.people.includes(personId) ? undefined : { ...c, people: prev, updatedAt: new Date().toISOString() }));
  };
}
