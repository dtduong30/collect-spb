import { describe, expect, it } from 'vitest';
import { testDb } from './helpers';

const row = `insert into items (id, kind, title, url, url_canon, private, tags, people, note, sources, added_at, format, status, rating,
  link_state, link_checked_at, link_fail_count, fetched_title, review, updated_at, seq) values
  ('i1', 'site', 'cobephim.xyz', null, null, false, '{}', '{}', '', '[]', '2026-01-01Z', null, null, null,
   null, null, 0, null, false, '2026-11-01T00:00:00Z', nextval('change_seq'))`;
const get = async (db: Awaited<ReturnType<typeof testDb>>) =>
  (await db.query<{ title: string; seq: string; updated_at: string; deleted_at: string | null }>(
    `select title, seq::text, updated_at::text, deleted_at::text from items where id = 'i1'`))[0];

describe('012 manual edits', () => {
  it('a hand edit (seq untouched) gets a new seq and updated_at', async () => {
    const db = await testDb();
    await db.query(row);
    const before = await get(db);
    await db.query(`update items set title = 'cobephim.xyz111' where id = 'i1'`);
    const after = await get(db);
    expect(after.title).toBe('cobephim.xyz111');
    expect(Number(after.seq)).toBeGreaterThan(Number(before.seq));
    expect(after.updated_at > before.updated_at).toBe(true);
  });

  it('a hand edit that sets updated_at keeps it', async () => {
    const db = await testDb();
    await db.query(row);
    await db.query(`update items set title = 'x', updated_at = '2026-11-05T00:00:00Z' where id = 'i1'`);
    expect((await get(db)).updated_at.startsWith('2026-11-05')).toBe(true);
  });

  it('app/server writes that set seq pass through unchanged (LWW keeps the device updated_at)', async () => {
    const db = await testDb();
    await db.query(row);
    await db.query(`update items set title = 'y', updated_at = '2026-11-02T00:00:00Z', seq = nextval('change_seq') where id = 'i1'`);
    const [{ s }] = await db.query<{ s: string }>(`select last_value::text s from change_seq`);
    const r = await get(db);
    expect(r.seq).toBe(s); // one nextval, not two
    expect(r.updated_at.startsWith('2026-11-02')).toBe(true);
    // server-owned fields (link check) keep updated_at as before
    await db.query(`update items set link_state = 'dead', seq = nextval('change_seq') where id = 'i1'`);
    expect((await get(db)).updated_at.startsWith('2026-11-02')).toBe(true);
  });

  it('a DELETE becomes a soft delete with a new seq, on every synced table', async () => {
    const db = await testDb();
    await db.query(row);
    const before = await get(db);
    await db.query(`delete from items where id = 'i1'`);
    const after = await get(db);
    expect(after).toBeDefined();
    expect(after.deleted_at).not.toBeNull();
    expect(Number(after.seq)).toBeGreaterThan(Number(before.seq));
    await db.query(`insert into tags (id, name, aliases, grp, updated_at, seq) values ('t1', 'Hài', '{}', null, now(), nextval('change_seq'))`);
    await db.query(`delete from tags where id = 't1'`);
    const [t] = await db.query<{ deleted_at: string | null }>(`select deleted_at::text from tags where id = 't1'`);
    expect(t.deleted_at).not.toBeNull();
  });

  it('a pull from the device cursor now returns the hand-edited row', async () => {
    const db = await testDb();
    await db.query(row);
    const cursor = Number((await get(db)).seq);
    await db.query(`update items set title = 'z' where id = 'i1'`);
    const rows = await db.query(`select id from items where seq > $1`, [cursor]);
    expect(rows.map((r: any) => r.id)).toEqual(['i1']);
  });
});
