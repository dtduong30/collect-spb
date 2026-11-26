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

describe('import', () => {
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
});
