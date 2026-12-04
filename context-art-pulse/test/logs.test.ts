import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../lib/local';
import { editLog, deleteLog } from '../lib/logs';

beforeEach(async () => {
  await Promise.all([db.items, db.watch_logs, db.people, db.tags, db.saved_filters, db.outbox, db.meta].map((t) => t.clear()));
});

describe('editLog', () => {
  it('edits rating on existing log', async () => {
    await db.items.put({ id: 'i1', kind: 'watch', title: 'test', url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0 });
    const logId = await db.watch_logs.add({ id: 'l1', itemId: 'i1', watchedOn: '2026-05-20', rating: 3, rewatch: false, note: 'ok', updatedAt: '', deletedAt: null, seq: 0 });
    await db.outbox.add({ table: 'watch_logs', id: 'l1' });
    await editLog(logId, { rating: 7 });
    const logs = await db.watch_logs.where('itemId').equals('i1').toArray();
    expect(logs[0].rating).toBe(7);
  });

  it('edits watchedOn on existing log', async () => {
    await db.items.put({ id: 'i2', kind: 'watch', title: 'test', url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0 });
    const logId = await db.watch_logs.add({ id: 'l2', itemId: 'i2', watchedOn: '2026-05-20', rating: 3, rewatch: false, note: 'ok', updatedAt: '', deletedAt: null, seq: 0 });
    await db.outbox.add({ table: 'watch_logs', id: 'l2' });
    await editLog(logId, { watchedOn: '2025-01-15' });
    const logs = await db.watch_logs.where('itemId').equals('i2').toArray();
    expect(logs[0].watchedOn).toBe('2025-01-15');
  });

  it('rejects invalid watchedOn format (no-op)', async () => {
    await db.items.put({ id: 'i3', kind: 'watch', title: 'test', url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0 });
    const logId = await db.watch_logs.add({ id: 'l3', itemId: 'i3', watchedOn: '2026-05-20', rating: 3, rewatch: false, note: 'ok', updatedAt: '', deletedAt: null, seq: 0 });
    await db.outbox.add({ table: 'watch_logs', id: 'l3' });
    await editLog(logId, { watchedOn: 'bad-date' });
    const logs = await db.watch_logs.where('itemId').equals('i3').toArray();
    expect(logs[0].watchedOn).toBe('2026-05-20'); // unchanged
  });

  it('edits rewatch flag', async () => {
    await db.items.put({ id: 'i4', kind: 'watch', title: 'test', url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0 });
    const logId = await db.watch_logs.add({ id: 'l4', itemId: 'i4', watchedOn: '2026-05-20', rating: 3, rewatch: false, note: 'ok', updatedAt: '', deletedAt: null, seq: 0 });
    await db.outbox.add({ table: 'watch_logs', id: 'l4' });
    await editLog(logId, { rewatch: true });
    const logs = await db.watch_logs.where('itemId').equals('i4').toArray();
    expect(logs[0].rewatch).toBe(true);
    await editLog(logId, { rewatch: false });
    const logs2 = await db.watch_logs.where('itemId').equals('i4').toArray();
    expect(logs2[0].rewatch).toBe(false);
  });

  it('edits note', async () => {
    await db.items.put({ id: 'i5', kind: 'watch', title: 'test', url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0 });
    const logId = await db.watch_logs.add({ id: 'l5', itemId: 'i5', watchedOn: '2026-05-20', rating: 3, rewatch: false, note: 'old', updatedAt: '', deletedAt: null, seq: 0 });
    await db.outbox.add({ table: 'watch_logs', id: 'l5' });
    await editLog(logId, { note: 'new note' });
    const logs = await db.watch_logs.where('itemId').equals('i5').toArray();
    expect(logs[0].note).toBe('new note');
  });

  it('no-op when log not found', async () => {
    await editLog('non-existent-id', { rating: 5 });
    // should not throw
  });
});

describe('deleteLog', () => {
  it('soft-deletes a log and keeps item status when other logs remain', async () => {
    await db.items.put({ id: 'd1', kind: 'watch', title: 'test', url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: 'done', rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0 });
    const logId1 = await db.watch_logs.add({ id: 'dl1', itemId: 'd1', watchedOn: '2026-01-01', rating: 3, rewatch: false, note: 'a', updatedAt: '', deletedAt: null, seq: 0 });
    const logId2 = await db.watch_logs.add({ id: 'dl2', itemId: 'd1', watchedOn: '2026-02-01', rating: 5, rewatch: false, note: 'b', updatedAt: '', deletedAt: null, seq: 0 });
    await db.outbox.add({ table: 'watch_logs', id: 'dl1' });
    await db.outbox.add({ table: 'watch_logs', id: 'dl2' });

    await deleteLog(logId1);

    const remaining = await db.watch_logs.where('itemId').equals('d1').toArray();
    const live = remaining.filter((l) => !l.deletedAt);
    expect(live).toHaveLength(1);
    expect(live[0].id).toBe('dl2');
    const item = await db.items.get('d1');
    expect(item!.status).toBe('done'); // still done, other log remains
  });

  it('sets status back to later when no logs remain', async () => {
    await db.items.put({ id: 'd2', kind: 'watch', title: 'test', url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: 'done', rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0 });
    const logId = await db.watch_logs.add({ id: 'dl3', itemId: 'd2', watchedOn: '2026-01-01', rating: 3, rewatch: false, note: 'a', updatedAt: '', deletedAt: null, seq: 0 });
    await db.outbox.add({ table: 'watch_logs', id: 'dl3' });

    await deleteLog(logId);

    const remaining = await db.watch_logs.where('itemId').equals('d2').toArray();
    const live = remaining.filter((l) => !l.deletedAt);
    expect(live).toHaveLength(0);
    const item = await db.items.get('d2');
    expect(item!.status).toBe('later');
  });

  it('no-op when log not found', async () => {
    await deleteLog('non-existent-id');
    // should not throw
  });

  it('filters deletedAt when checking remaining logs', async () => {
    await db.items.put({ id: 'd3', kind: 'watch', title: 'test', url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: 'done', rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0 });
    const logId1 = await db.watch_logs.add({ id: 'dl4', itemId: 'd3', watchedOn: '2026-01-01', rating: 3, rewatch: false, note: 'a', updatedAt: '', deletedAt: null, seq: 0 });
    const logId2 = await db.watch_logs.add({ id: 'dl5', itemId: 'd3', watchedOn: '2026-02-01', rating: 5, rewatch: false, note: 'b', updatedAt: '', deletedAt: null, seq: 0 });
    await db.outbox.add({ table: 'watch_logs', id: 'dl4' });
    await db.outbox.add({ table: 'watch_logs', id: 'dl5' });

    await deleteLog(logId1);

    const remaining = await db.watch_logs.where('itemId').equals('d3').toArray();
    const live = remaining.filter((l) => !l.deletedAt);
    expect(live).toHaveLength(1);
    expect(live[0].id).toBe('dl5');
  });

  it('returns an undo that restores the log and item status', async () => {
    await db.items.put({ id: 'd4', kind: 'watch', title: 'test', url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: 'done', rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0 });
    const logId = await db.watch_logs.add({ id: 'dl6', itemId: 'd4', watchedOn: '2026-01-01', rating: 3, rewatch: false, note: 'a', updatedAt: '', deletedAt: null, seq: 0 });
    await db.outbox.add({ table: 'watch_logs', id: 'dl6' });

    const undo = await deleteLog(logId);
    let logs = await db.watch_logs.where('itemId').equals('d4').toArray();
    expect(logs[0].deletedAt).not.toBeNull();
    expect((await db.items.get('d4'))!.status).toBe('later');

    await undo();
    logs = await db.watch_logs.where('itemId').equals('d4').toArray();
    expect(logs[0].deletedAt).toBeNull();
    expect((await db.items.get('d4'))!.status).toBe('done');
    const out = await db.outbox.toArray();
    // initial log + deleteLog (log, item) + undo (log, item) = 5 outbox entries
    expect(out.filter((e) => e.id === 'dl6' || e.id === 'd4').map((e) => e.table).sort()).toEqual(['items', 'items', 'watch_logs', 'watch_logs', 'watch_logs']);
  });
});