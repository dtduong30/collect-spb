import { describe as group, expect, it } from 'vitest';
import { copyDb, describe } from '../scripts/copy-db';
import { testDb } from './helpers';

async function seed(db: Awaited<ReturnType<typeof testDb>>) {
  await db.query(`insert into tags (id, name, aliases, grp, updated_at, seq) values
    ('t_hai', 'Hài', '{hai}', 'genre', '2026-11-01T01:02:03Z', nextval('change_seq')),
    ('t_disney', 'Disney', '{}', null, '2026-11-01T01:02:03Z', nextval('change_seq'))`);
  await db.query(`insert into people (id, name, aliases, note, links, private, updated_at, seq) values
    ('p_a', 'A', '{}', 'n', '{https://ex1.test/a}', true, now(), nextval('change_seq'))`);
  await db.query(`insert into items (id, kind, title, url, url_canon, private, tags, people, note, sources, added_at, format, status, rating,
      link_state, link_checked_at, link_fail_count, fetched_title, review, updated_at, seq) values
    ('i1', 'watch', 'Bố già', null, null, false, '{t_hai}', '{}', '', '[{"origin":"notion","group":"movies","raw":"Bố già"}]', '2026-01-01Z',
      'film', 'done', 8, null, null, 0, null, false, '2026-11-10T00:00:00Z', nextval('change_seq')),
    ('i2', 'watch', 'Sxyprn · 6aee1192ab', 'https://ex1.test/p/1', 'ex1/p/1', true, '{}', '{p_a}', '', '[]', '2026-01-02Z',
      'clip', 'later', null, 'dead', '2026-12-01T00:00:00Z', 1, 'Real title', true, '2026-11-11T00:00:00Z', nextval('change_seq'))`);
  await db.query(`insert into watch_logs (id, item_id, watched_on, rating, rewatch, note, updated_at, seq) values
    ('l1', 'i1', '2026-11-10', 8, false, '', now(), nextval('change_seq'))`);
  await db.query(`insert into saved_filters (id, name, query, private, position, updated_at, seq) values
    ('f1', 'Phim hàn', '{"tags":["t_han"],"status":"later"}', false, 0, now(), nextval('change_seq'))`);
}

group('copy-db', () => {
  it('copies every row unchanged and the two sides verify equal', async () => {
    const [from, to] = [await testDb(), await testDb()];
    await seed(from);
    const r = await copyDb(from, to);
    expect(r.same).toBe(true);
    expect(r.copied).toEqual({ tags: 2, people: 1, items: 2, watch_logs: 1, saved_filters: 1 });
    const [i2] = await to.query(`select * from items where id = 'i2'`);
    expect(i2).toMatchObject({ link_state: 'dead', link_fail_count: 1, fetched_title: 'Real title', review: true, people: ['p_a'] });
    const [log] = await to.query(`select watched_on::text d from watch_logs`);
    expect(log.d).toBe('2026-11-10');
    const [f] = await to.query(`select query from saved_filters`);
    expect(f.query).toEqual({ tags: ['t_han'], status: 'later' });
  });

  it('moves the target cursor past the copied rows, so a new write gets a higher seq', async () => {
    const [from, to] = [await testDb(), await testDb()];
    await seed(from);
    await copyDb(from, to);
    const max = (await describe(to)).tables.items.maxSeq;
    const [{ s }] = await to.query<{ s: string }>(`select nextval('change_seq')::text s`);
    expect(Number(s)).toBeGreaterThan(max);
  });

  it('refuses a target that already has rows unless replace, and replace gives the same result', async () => {
    const [from, to] = [await testDb(), await testDb()];
    await seed(from);
    await copyDb(from, to);
    await expect(copyDb(from, to)).rejects.toThrow(/already has rows/);
    const r = await copyDb(from, to, { replace: true });
    expect(r.same).toBe(true);
  });

  it('refuses a target without the v2 schema', async () => {
    const [from, to] = [await testDb(), await testDb()];
    await to.query(`delete from _migrations where name = '011_tag_group.sql'`);
    await expect(copyDb(from, to)).rejects.toThrow(/missing 011_tag_group.sql/);
  });
});
