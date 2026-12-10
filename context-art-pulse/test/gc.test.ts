import { describe, expect, it } from 'vitest';
import { testDb } from './helpers';
import { purgeTombstones } from '../lib/gc';

const item = (id: string, deleted: string | null) => `insert into items (id, kind, title, private, tags, people, note, sources, added_at,
  link_fail_count, review, updated_at, deleted_at, seq) values ('${id}', 'watch', '', false, '{}', '{}', '', '[]', now(), 0, false, now(),
  ${deleted ? `'${deleted}'` : 'null'}, nextval('change_seq'))`;
const log = (id: string, itemId: string, deleted: string | null) => `insert into watch_logs (id, item_id, watched_on, updated_at, deleted_at, seq)
  values ('${id}', '${itemId}', '2026-01-01', now(), ${deleted ? `'${deleted}'` : 'null'}, nextval('change_seq'))`;
const ids = async (db: Awaited<ReturnType<typeof testDb>>, t: string) => (await db.query<{ id: string }>(`select id from ${t} order by id`)).map((r) => r.id);

describe('purgeTombstones', () => {
  it('hard-deletes rows soft-deleted over 60 days ago (and their logs), keeps the rest, re-enables the trigger', async () => {
    const db = await testDb();
    const recent = new Date(Date.now() - 5 * 864e5).toISOString();
    for (const q of [item('old', '1970-01-01T00:00:00Z'), item('new', recent), item('live', null),
      log('l-old-item', 'old', null), log('l-old', 'live', '2026-01-01T00:00:00Z'), log('l-live', 'live', null)]) await db.query(q);

    expect(await purgeTombstones(db, 60)).toBe(3);
    expect(await ids(db, 'items')).toEqual(['live', 'new']);
    expect(await ids(db, 'watch_logs')).toEqual(['l-live']);

    await db.query(`delete from items where id = 'new'`); // trigger back on: still a soft delete
    expect(await ids(db, 'items')).toEqual(['live', 'new']);
  });
});
