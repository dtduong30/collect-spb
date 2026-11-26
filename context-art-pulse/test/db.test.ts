import { describe, expect, it } from 'vitest';
import { testDb } from './helpers';

const item = (id: string, url: string) => [
  `insert into items (id, type, kind, title, url_canon, nsfw, added_at, updated_at, seq)
   values ($1, 'watch', 'video', 't', $2, false, now(), now(), nextval('change_seq'))`,
  [id, url],
] as const;

describe('db', () => {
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
});
