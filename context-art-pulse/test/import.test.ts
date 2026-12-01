import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readRaw } from '../lib/rawlines';
import { runImport } from '../scripts/import';
import { testDb } from './helpers';
import type { Db } from '../lib/db';

const RAW = join(import.meta.dirname, 'fixtures', 'raw');
const TABLES = ['items', 'people', 'tags', 'sites', 'collections', 'discord_posts', 'person_threads'];
const counts = async (db: Db) => {
  const out: Record<string, number> = {};
  for (const t of TABLES) out[t] = Number((await db.query<{ n: string }>(`select count(*) as n from ${t}`))[0].n);
  return out;
};

describe('readRaw', () => {
  it('reads notepad tabs and discord threads', () => {
    const r = readRaw(RAW);
    expect(r.filter((l) => l.src === 'notepad-demo').map((l) => l.grp)).toEqual(['main', 'main', 'Lost tape', 'Lost tape', 'Lost tape', 'Lost tape']);
    expect(r.find((l) => l.film)).toMatchObject({ t: 'Demo Film', tags: ['Đã xem', 'Hành động'], threadId: 'th1', channelId: 'c2', notes: ['tập 2 5:43'] });
    expect(r.find((l) => l.perfThread)).toMatchObject({ grp: 'Alyx Star', threadId: 'th2' });
    expect(r.filter((l) => l.ch === '📍note-nsfw').map((l) => l.t)).toEqual(['https://ex3.test/v/9 demo tag', 'fc2 1234567']);
  });
});

describe.skip('import', () => { // v2: Task 7: importer is rewritten in Task 7; tests reference v1 tables/columns
  it('dry-run writes nothing', async () => {
    const db = await testDb();
    const rep = await runImport({ raw: RAW, now: new Date('2026-11-26T00:00:00Z') });
    expect(rep.stats.items).toBeGreaterThan(0);
    expect(rep.stats.merged).toBe(1);
    expect(Object.values(await counts(db)).every((n) => n === 0)).toBe(true);
  });
  it('--apply twice is idempotent and maps threads', async () => {
    const db = await testDb();
    const rep = await runImport({ raw: RAW, db, now: new Date('2026-11-26T00:00:00Z') });
    const first = await counts(db);
    expect(first.items).toBe(rep.stats.items);
    await runImport({ raw: RAW, db, now: new Date('2026-11-27T00:00:00Z') });
    expect(await counts(db)).toEqual(first);
    const [post] = await db.query(`select p.*, i.kind, i.status from discord_posts p join items i on i.id = p.item_id`);
    expect(post).toMatchObject({ channel_id: 'c2', thread_id: 'th1', managed: false, kind: 'film', status: 'Đã xem' });
    expect(await db.query(`select * from person_threads`)).toEqual([{ person_id: 'p_alyxstar', thread_id: 'th2' }]);
    const seqs = await db.query<{ seq: string }>(`select seq from items`);
    expect(new Set(seqs.map((s) => s.seq)).size).toBe(seqs.length);
  });
  it('re-import keeps app edits and deletes', async () => {
    const db = await testDb();
    await runImport({ raw: RAW, db, now: new Date('2026-11-26T00:00:00Z') });
    const [a, b] = await db.query<{ id: string }>(`select id from items order by id limit 2`);
    await db.query(`update items set status = 'Đã xem', inbox = '' where id = $1`, [a.id]);
    await db.query(`update items set deleted_at = now() where id = $1`, [b.id]);
    await db.query(`update people set merged_into = 'p_x' where id = 'p_janeroe'`);
    await runImport({ raw: RAW, db, now: new Date('2026-11-27T00:00:00Z') });
    expect((await db.query(`select status, inbox from items where id = $1`, [a.id]))[0]).toEqual({ status: 'Đã xem', inbox: '' });
    expect((await db.query(`select deleted_at from items where id = $1`, [b.id]))[0].deleted_at).not.toBeNull();
    expect((await db.query(`select merged_into from people where id = 'p_janeroe'`))[0].merged_into).toBe('p_x');
  });
  it('a mid-run collision rolls back every write', async () => {
    const db = await testDb();
    // a row with a different id but the same url_canon as a fixture line: the items insert fails after
    // collections, sites, people and tags were already written in the same run
    await db.query(`insert into items (id, type, kind, title, url_canon, nsfw, added_at, updated_at, seq)
                    values ('seed', 'watch', 'video', 'seed', 'ex3/v/9', true, now(), now(), nextval('change_seq'))`);
    await expect(runImport({ raw: RAW, db })).rejects.toThrow();
    const c = await counts(db);
    expect(c).toEqual({ ...Object.fromEntries(TABLES.map((t) => [t, 0])), items: 1 });
  });
  it('backfills collection channel; a non-empty channel is kept', async () => {
    const db = await testDb();
    await runImport({ raw: RAW, db, now: new Date('2026-11-26T00:00:00Z') });
    const rows = await db.query(`select id, channel from collections order by id`);
    expect(rows.every((r) => r.channel !== '')).toBe(true);
    // set one to a custom value and re-import: kept
    const id = rows[0].id;
    await db.query(`update collections set channel = 'custom' where id = $1`, [id]);
    await runImport({ raw: RAW, db, now: new Date('2026-11-27T00:00:00Z') });
    expect((await db.query(`select channel from collections where id = $1`, [id]))[0].channel).toBe('custom');
  });
});
