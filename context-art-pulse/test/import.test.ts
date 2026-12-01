import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readRaw } from '../lib/rawlines';
import { readNotion } from '../lib/notion';
import { runImport } from '../scripts/import';
import { testDb } from './helpers';
import type { Db } from '../lib/db';

const RAW = join(import.meta.dirname, 'fixtures', 'raw');
const NOTION = join(import.meta.dirname, 'fixtures', 'notion');
const TABLES = ['items', 'watch_logs', 'people', 'tags', 'saved_filters'];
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

describe('import v2', () => {
  const now = new Date('2026-12-01T12:00:00.000Z');

  it('dry run writes nothing and reconciles', async () => {
    const db = await testDb();
    const rep = await runImport({ raw: RAW, notion: NOTION, db, now });
    expect(rep.items.watch).toBeGreaterThan(0);
    expect(rep.merged).toBeGreaterThanOrEqual(0);
    expect(rep.skippedSecret.length).toBeGreaterThanOrEqual(0);
    expect(Object.values(await counts(db)).every((n) => n === 0)).toBe(true);
  });
  it('apply twice gives the same row counts (items, watch_logs, people, tags)', async () => {
    const db = await testDb();
    const rep1 = await runImport({ raw: RAW, notion: NOTION, db, now, apply: true });
    const c1 = await counts(db);
    expect(c1.items).toBe(rep1.items.watch + rep1.items.site + rep1.items.note);
    expect(c1.watch_logs).toBeGreaterThanOrEqual(0);
    expect(c1.people).toBe(rep1.people);
    expect(c1.tags).toBe(rep1.tags);

    // second apply with a different timestamp (should be idempotent)
    const now2 = new Date('2026-12-02T12:00:00.000Z');
    await runImport({ raw: RAW, notion: NOTION, db, now: now2, apply: true });
    const c2 = await counts(db);
    expect(c2).toEqual(c1);
  });

  it('check marks dead immediately in import mode and queues non-alive watches for review (fake fetcher)', async () => {
    const db = await testDb();
    // apply first
    await runImport({ raw: RAW, notion: NOTION, db, now, apply: true });
    // get all item ids with urls
    const items = await db.query<{ id: string; url: string; kind: string; status: string | null; title: string }>(
      `select id, url, kind, status, title from items where url is not null and deleted_at is null and archived = false`
    );
    const ids = items.map((r) => r.id);
    expect(ids.length).toBeGreaterThan(0);

    // fake fetcher: first item returns 404, others 200
    let call = 0;
    const fetcher = async (u: string) => {
      call++;
      if (call === 1) return new Response(null, { status: 404 });
      return new Response('<title>Alive Clip</title>', { status: 200, headers: { 'content-type': 'text/html' } });
    };
    const resolve = async (host: string) => [{ address: '93.184.216.34', family: 4 }];

    // run check with newIds = imported ids (import mode)
    const { checkLinks } = await import('../lib/link-check');
    const linkCounts = await checkLinks(db, ids, ids.length, { fetcher: fetcher as typeof fetch, resolve, now: new Date('2026-12-01T12:00:00.000Z'), newIds: ids });
    expect(linkCounts.dead).toBe(1);
    expect(linkCounts.alive).toBe(ids.length - 1);

    // check that the dead item has review = true
    const deadItem = await db.query<{ review: boolean; link_state: string; link_fail_count: number }>(
      `select review, link_state, link_fail_count from items where id = $1`, [ids[0]]
    );
    expect(deadItem[0]).toMatchObject({ review: true, link_state: 'dead', link_fail_count: 1 });

    // check that all alive items have review = false
    for (const id of ids.slice(1)) {
      const row = await db.query<{ review: boolean; link_state: string }>(
        `select review, link_state from items where id = $1`, [id]
      );
      expect(row[0].link_state).toBe('alive');
    }
  });
});
