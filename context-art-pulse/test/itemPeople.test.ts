import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../lib/local';
import { addPersonByName, removePersonFrom } from '../lib/itemPeople';
import { personId } from '../lib/names';

const baseItem = (id: string, over: Record<string, unknown> = {}) => ({
  id, kind: 'watch', title: id, url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false,
  sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null,
  linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0, ...over,
}) as any;

beforeEach(async () => {
  await Promise.all([db.items, db.people, db.outbox, db.meta].map((t) => t.clear()));
});

describe('addPersonByName', () => {
  it('creates a person with the exact Person fields and links the item', async () => {
    await db.items.put(baseItem('i1'));
    const pid = await addPersonByName('i1', 'Bình', false);
    expect(pid).toBe(personId('Bình'));
    const p = await db.people.get(pid);
    expect(p).toMatchObject({ id: pid, name: 'Bình', aliases: [], mergedInto: null, note: '', links: [], private: false, deletedAt: null, seq: 0 });
    expect((await db.items.get('i1'))!.people).toEqual([pid]);
  });

  it('reuses an existing person accent-insensitively and does not duplicate the link', async () => {
    await db.items.put(baseItem('i1'));
    const pid = await addPersonByName('i1', 'Lê', false);
    await addPersonByName('i1', 'le', false);
    expect(pid).toBe('p_le');
    expect((await db.items.get('i1'))!.people).toEqual([pid]);
    expect(await db.people.count()).toBe(1);
  });

  it('enqueues the rows for sync', async () => {
    await db.items.put(baseItem('i1'));
    const pid = await addPersonByName('i1', 'Lê', false);
    const out = await db.outbox.toArray();
    expect(out.map((e) => `${e.table}:${e.id}`).sort()).toEqual([`items:i1`, `people:${pid}`].sort());
  });
});

describe('removePersonFrom', () => {
  it('detaches the person from the item', async () => {
    await db.items.put(baseItem('i1', { people: ['p_le'] }));
    await removePersonFrom('i1', 'p_le');
    expect((await db.items.get('i1'))!.people).toEqual([]);
  });

  it('is a no-op when the person is not linked', async () => {
    await db.items.put(baseItem('i1'));
    const result = await removePersonFrom('i1', 'p_nope');
    expect((await db.items.get('i1'))!.people).toEqual([]);
    // undo is provided but should be a no-op for non-linked person
    await result!();
    expect((await db.items.get('i1'))!.people).toEqual([]);
  });

  it('returns an undo that restores the person at its original position', async () => {
    await db.items.put(baseItem('i2', { people: ['p_a', 'p_b', 'p_c'] }));
    const undo = await removePersonFrom('i2', 'p_b');
    let it = await db.items.get('i2');
    expect(it!.people).toEqual(['p_a', 'p_c']);
    await undo();
    it = await db.items.get('i2');
    expect(it!.people).toEqual(['p_a', 'p_b', 'p_c']);
    const out = await db.outbox.toArray();
    expect(out.map((e) => e.table).sort()).toEqual(['items', 'items']);
  });
});