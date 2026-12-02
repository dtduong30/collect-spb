import { describe, expect, it } from 'vitest';
import { testDb } from './helpers';
import { COLUMNS, fromSql, toSql } from '../lib/types';

const item = (id: string, url: string) => [
  `insert into items (id, kind, title, url_canon, private, sources, added_at, updated_at, seq)
   values ($1, 'site', 't', $2, false, '[]', now(), now(), nextval('change_seq'))`,
  [id, url],
] as const;

describe('db v2 schema', () => {
  it('has the five v2 tables and no v1 tables', async () => {
    const db = await testDb();
    const tables = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'public' order by table_name`
    );
    const names = tables.map((r) => r.table_name);
    expect(names).toEqual(['_migrations', 'items', 'people', 'saved_filters', 'tags', 'watch_logs']);
  });

  it('schema applies and enforces partial uniques', async () => {
    const db = await testDb();
    await db.query(...item('a', 'ex1/v/1'));
    await expect(db.query(...item('b', 'ex1/v/1'))).rejects.toThrow();
    await db.query(`update items set deleted_at = now() where id = 'a'`);
    await db.query(...item('b', 'ex1/v/1'));
    const [x] = await db.query<{ n: string }>(`select nextval('change_seq') as n`);
    const [y] = await db.query<{ n: string }>(`select nextval('change_seq') as n`);
    expect(Number(y.n)).toBeGreaterThan(Number(x.n));
  });

  it('rating outside 1..10 is rejected', async () => {
    const db = await testDb();
    await expect(
      db.query(
        `insert into items (id, kind, title, rating, added_at, updated_at, seq)
         values ($1, 'watch', 't', 11, now(), now(), nextval('change_seq'))`,
        ['a']
      )
    ).rejects.toThrow();
  });

  it('watched_on round-trips as a date string', async () => {
    const db = await testDb();
    await db.query(...item('item1', 'ex/v/1'));
    const [row] = await db.query(
      `insert into watch_logs (id, item_id, watched_on, rating, rewatch, note, updated_at, deleted_at, seq)
       values ($1, $2, '2026-11-10', null, false, '', now(), null, nextval('change_seq'))
       returning *`,
      ['log1', 'item1']
    );
    expect(fromSql('watch_logs', row).watchedOn).toBe('2026-11-10');
  });

  it('query jsonb round-trips', async () => {
    const db = await testDb();
    const queryJson = JSON.stringify({ status: 'later', tags: ['t_anime'] });
    const [row] = await db.query(
      `insert into saved_filters (id, name, query, private, position, updated_at, deleted_at, seq)
       values ($1, $2, $3, false, 0, now(), null, nextval('change_seq'))
       returning *`,
      ['filter1', 'Test Filter', queryJson]
    );
    expect(row.query).toEqual({ status: 'later', tags: ['t_anime'] });
  });
  it('people keep note, links and private (and toSql writes them)', async () => {
    const db = await testDb();
    const p = { id: 'p_x', name: 'X', aliases: ['Ex'], mergedInto: null, note: 'n', links: ['https://ex1.test/x'], private: true,
      updatedAt: '2026-11-10T00:00:00.000Z', deletedAt: null, seq: 0 };
    const sql = toSql('people', p);
    const cols = COLUMNS.people;
    await db.query(`insert into people (${cols.join(', ')}, seq) values (${cols.map((_, i) => '$' + (i + 1)).join(', ')}, nextval('change_seq'))`, cols.map((c) => sql[c]));
    const [row] = await db.query(`select * from people where id = 'p_x'`);
    expect(fromSql('people', row)).toMatchObject({ note: 'n', links: ['https://ex1.test/x'], private: true });
  });

  it('a Date at local midnight maps to that calendar day', () => {
    expect(fromSql('watch_logs', { watched_on: new Date(2026, 10, 30) }).watchedOn).toBe('2026-11-30');
  });
  it('tags.grp accepts the four groups or null, nothing else', async () => {
    const db = await testDb();
    const ins = (id: string, grp: string | null) => db.query(`insert into tags (id, name, grp, updated_at, seq) values ($1, $1, $2, now(), nextval('change_seq'))`, [id, grp]);
    await ins('a', null); await ins('b', 'country');
    await expect(ins('c', 'colour')).rejects.toThrow();
  });
});
