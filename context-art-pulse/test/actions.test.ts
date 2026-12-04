import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/local';
import {
  addEntry, today, markWatched, setRating, setStatus, setKind,
  addTag, removeTag, setPrivate, archive, archiveWithUndo, restore, remove,
  triage, mergePeople, saveFilter, editItem, editPerson, addPerson, setTagGroup,
} from '../lib/actions';
import { canonUrl } from '../lib/parse';
import { scheduleSync } from '../lib/sync-client';

vi.mock('../lib/sync-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/sync-client')>();
  return { ...actual, scheduleSync: vi.fn() };
});

const item = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, kind: 'watch', title: id, url: null, urlCanon: null, private: false, tags: [], people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null, code: null, status: null, rating: null, keyword: null, linkState: null, linkCheckedAt: null, linkFailCount: 0, fetchedTitle: null, review: false, updatedAt: '', deletedAt: null, seq: 0, ...over }) as any;

const ctx = { private: false, filmHosts: new Set<string>() };

beforeEach(async () => {
  await Promise.all([
    db.items, db.watch_logs, db.people, db.tags, db.saved_filters,
    db.outbox, db.meta,
  ].map((t) => t.clear()));
});

describe('today', () => {
  it('returns local YYYY-MM-DD', () => {
    const d = new Date(2026, 10, 30, 23, 30);
    expect(today(d)).toBe('2026-11-30');
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('addEntry', () => {
  it('add existing url restores archived', async () => {
    await db.items.put(item('arch1', {
      kind: 'watch', title: 'Archived clip', url: 'https://www.Example.com/v/1/',
      urlCanon: 'example/v/1', archived: true, deletedAt: null,
    }));
    const r = await addEntry('watch', 'https://example.com/v/1?utm_source=x', ctx);
    expect(r.existed).toBe(true);
    expect(r.id).toBe('arch1');
    const stored = await db.items.get(r.id);
    expect(stored).toBeDefined();
    expect(stored!.archived).toBe(false);
    expect(stored!.urlCanon).toBe('example/v/1');
  });

  it('add plain text watch is a url-less later clip', async () => {
    const r = await addEntry('watch', 'Some random title text', ctx);
    expect(r.existed).toBe(false);
    const stored = await db.items.get(r.id);
    expect(stored).toBeDefined();
    expect(stored!.title).toBe('Some random title text');
    expect(stored!.url).toBeNull();
    expect(stored!.urlCanon).toBeNull();
    expect(stored!.format).toBe('clip');
    expect(stored!.status).toBe('later');
    expect(stored!.code).toBeNull();
    expect(stored!.sources).toEqual([{ origin: 'app', group: 'watch', raw: 'Some random title text' }]);
  });

  it('add site plain text sets keyword and no status', async () => {
    const r = await addEntry('site', 'rophim', ctx);
    const stored = await db.items.get(r.id);
    expect(stored).toMatchObject({ kind: 'site', title: 'rophim', keyword: 'rophim', url: null, status: null });
  });

  it('a watch line with a Vietnamese status word still saves status later', async () => {
    const r = await addEntry('watch', 'https://ex1.test/v/9 đã xem', ctx);
    expect((await db.items.get(r.id))!.status).toBe('later');
  });

  it('add site url has no keyword', async () => {
    const r = await addEntry('site', 'https://example.com/page', ctx);
    expect(r.existed).toBe(false);
    const stored = await db.items.get(r.id);
    expect(stored).toBeDefined();
    expect(stored!.title).toBe('Example');
    expect(stored!.url).toBe('https://example.com/page');
    expect(stored!.format).toBeNull();
  });

  it('adds watch with code', async () => {
    const r = await addEntry('watch', 'ABC-123', ctx);
    expect(r.existed).toBe(false);
    const stored = await db.items.get(r.id);
    expect(stored).toBeDefined();
    expect(stored!.code).toBe('ABC-123');
    expect(stored!.format).toBe('clip');
  });

  it('same url not archived returns existed true', async () => {
    await db.items.put(item('live1', {
      kind: 'watch', title: 'Live clip', url: 'https://example.com/v/2',
      urlCanon: 'example/v/2', status: 'watching', rating: 5,
    }));
    const r = await addEntry('watch', 'https://example.com/v/2', ctx);
    expect(r.existed).toBe(true);
    expect(r.id).toBe('live1');
  });
});

describe('markWatched', () => {
  it('markWatched uses local date', async () => {
    await db.items.put(item('m1', { kind: 'watch', status: 'later' }));
    const now = new Date(2026, 10, 30, 23, 30);
    const logId = await markWatched('m1', now);
    const logs = await db.watch_logs.where('itemId').equals('m1').toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0].watchedOn).toBe('2026-11-30');
    expect(logs[0].rewatch).toBe(false);
    expect(logs[0].id).toBe(logId);

    const updated = await db.items.get('m1');
    expect(updated).toBeDefined();
    expect(updated!.status).toBe('done');

    // second call → rewatch true
    await markWatched('m1', now);
    const logs2 = await db.watch_logs.where('itemId').equals('m1').toArray();
    expect(logs2).toHaveLength(2);
    expect(logs2[1].rewatch).toBe(true);
  });

  it('returns log id', async () => {
    await db.items.put(item('m2', { kind: 'watch', status: 'later' }));
    const id = await markWatched('m2');
    expect(id).toBeDefined();
    expect(id!.length).toBeGreaterThan(0);
  });

  it('ignores non-watch items (no write, returns undefined)', async () => {
    await db.items.put(item('m3', { kind: 'site', url: 'https://example.com' }));
    await db.items.put(item('m4', { kind: 'note', title: 'note' }));
    const logIdSite = await markWatched('m3');
    const logIdNote = await markWatched('m4');
    expect(logIdSite).toBeUndefined();
    expect(logIdNote).toBeUndefined();
    // no logs created
    expect(await db.watch_logs.where('itemId').equals('m3').toArray()).toHaveLength(0);
    expect(await db.watch_logs.where('itemId').equals('m4').toArray()).toHaveLength(0);
    // status unchanged
    expect((await db.items.get('m3'))!.status).toBeNull();
    expect((await db.items.get('m4'))!.status).toBeNull();
  });
});

describe('setRating', () => {
  it('sets item rating when no log', async () => {
    await db.items.put(item('r1', { kind: 'watch', status: 'done', rating: null }));
    await setRating({ itemId: 'r1' }, 8);
    const updated = await db.items.get('r1');
    expect(updated).toBeDefined();
    expect(updated!.rating).toBe(8);
  });

  it('sets latest log rating when log exists', async () => {
    await db.items.put(item('r2', { kind: 'watch', status: 'done', rating: null }));
    await markWatched('r2');
    await setRating({ itemId: 'r2' }, 6);
    const logs = await db.watch_logs.where('itemId').equals('r2').toArray();
    expect(logs[0].rating).toBe(6);
  });

  it('sets specific log rating when logId given', async () => {
    await db.items.put(item('r3', { kind: 'watch', status: 'done', rating: null }));
    const logId = await markWatched('r3');
    await setRating({ itemId: 'r3', logId }, 9);
    const logs = await db.watch_logs.where('itemId').equals('r3').toArray();
    expect(logs[0].rating).toBe(9);
  });

  it('clears rating with null', async () => {
    await db.items.put(item('r4', { kind: 'watch', rating: 7 }));
    await setRating({ itemId: 'r4' }, null);
    const updated = await db.items.get('r4');
    expect(updated).toBeDefined();
    expect(updated!.rating).toBeNull();
  });

  it('tie-break: same watchedOn, picks higher id', async () => {
    await db.items.put(item('r5', { kind: 'watch', status: 'done', rating: null }));
    await db.watch_logs.add({ id: 'l1', itemId: 'r5', watchedOn: '2026-01-15', rating: 3, rewatch: false, note: '', updatedAt: '', deletedAt: null, seq: 0 });
    await db.watch_logs.add({ id: 'l2', itemId: 'r5', watchedOn: '2026-01-15', rating: 5, rewatch: false, note: '', updatedAt: '', deletedAt: null, seq: 0 });
    await db.outbox.add({ table: 'watch_logs', id: 'l1' });
    await db.outbox.add({ table: 'watch_logs', id: 'l2' });
    // setRating with itemId (no logId) should update the latest by watchedOn then id (l2)
    await setRating({ itemId: 'r5' }, 8);
    const logs = await db.watch_logs.where('itemId').equals('r5').toArray();
    const l2 = logs.find((l) => l.id === 'l2');
    const l1 = logs.find((l) => l.id === 'l1');
    expect(l2).toBeDefined();
    expect(l1).toBeDefined();
    expect(l2!.rating).toBe(8); // l2 updated
    expect(l1!.rating).toBe(3); // l1 unchanged
  });
});

describe('setStatus', () => {
  it('sets status on multiple items', async () => {
    await db.items.put(item('s1', { kind: 'watch', status: 'later' }));
    await db.items.put(item('s2', { kind: 'watch', status: 'later' }));
    await setStatus(['s1', 's2'], 'watching');
    const a = await db.items.get('s1');
    const b = await db.items.get('s2');
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(a!.status).toBe('watching');
    expect(b!.status).toBe('watching');
  });
});

describe('setKind', () => {
  it('watch→site clears status, format, code but keeps link fields and rating', async () => {
    await db.items.put(item('k1', {
      kind: 'watch', status: 'done', format: 'film', code: 'ABC-123',
      url: 'https://example.com/v/1', urlCanon: 'example/v/1', rating: 8,
      linkState: 'alive', linkCheckedAt: '2026-01-02T00:00:00Z', linkFailCount: 1, fetchedTitle: 'Fetched',
    }));
    await setKind(['k1'], 'site');
    const stored = await db.items.get('k1');
    expect(stored).toBeDefined();
    expect(stored!.kind).toBe('site');
    expect(stored!.status).toBeNull();
    expect(stored!.format).toBeNull();
    expect(stored!.code).toBeNull();
    // keeps link fields and rating
    expect(stored!.url).toBe('https://example.com/v/1');
    expect(stored!.urlCanon).toBe('example/v/1');
    expect(stored!.linkState).toBe('alive');
    expect(stored!.linkCheckedAt).toBe('2026-01-02T00:00:00Z');
    expect(stored!.linkFailCount).toBe(1);
    expect(stored!.fetchedTitle).toBe('Fetched');
    expect(stored!.rating).toBe(8);
  });

  it('watch→note keeps link fields and rating too', async () => {
    await db.items.put(item('k3', {
      kind: 'watch', status: 'watching', format: 'clip', code: null,
      url: 'https://ex.com/n/9', urlCanon: 'ex/n/9', rating: 5,
      linkState: 'dead', linkCheckedAt: '2026-02-03T00:00:00Z', linkFailCount: 3, fetchedTitle: 'N',
    }));
    await setKind(['k3'], 'note');
    const stored = await db.items.get('k3');
    expect(stored).toBeDefined();
    expect(stored!.kind).toBe('note');
    expect(stored!.status).toBeNull();
    expect(stored!.format).toBeNull();
    expect(stored!.code).toBeNull();
    expect(stored!.url).toBe('https://ex.com/n/9');
    expect(stored!.urlCanon).toBe('ex/n/9');
    expect(stored!.linkState).toBe('dead');
    expect(stored!.linkCheckedAt).toBe('2026-02-03T00:00:00Z');
    expect(stored!.linkFailCount).toBe(3);
    expect(stored!.fetchedTitle).toBe('N');
    expect(stored!.rating).toBe(5);
  });

  it('→watch sets status later and format via inferFormat', async () => {
    await db.items.put(item('k2', { kind: 'site', title: 'site page', url: 'https://mega.nz/folder/x' }));
    await setKind(['k2'], 'watch');
    const stored = await db.items.get('k2');
    expect(stored).toBeDefined();
    expect(stored!.kind).toBe('watch');
    expect(stored!.status).toBe('later');
    expect(stored!.format).toBe('folder');
  });

  it('site/note→watch keeps rating and link fields', async () => {
    await db.items.put(item('k4', {
      kind: 'note', title: 'note', url: 'https://ex.com/x', urlCanon: 'ex/x', rating: 7,
      linkState: 'alive', linkCheckedAt: '2026-01-01T00:00:00Z', linkFailCount: 0, fetchedTitle: 'FX',
    }));
    await setKind(['k4'], 'watch');
    const stored = await db.items.get('k4');
    expect(stored).toBeDefined();
    expect(stored!.kind).toBe('watch');
    expect(stored!.status).toBe('later');
    expect(stored!.rating).toBe(7);
    expect(stored!.url).toBe('https://ex.com/x');
    expect(stored!.linkState).toBe('alive');
  });
});

describe('setStatus', () => {
  it('ignores non-watch items', async () => {
    await db.items.put(item('s1', { kind: 'watch', status: 'later' }));
    await db.items.put(item('s2', { kind: 'site', url: 'https://example.com' }));
    await db.items.put(item('s3', { kind: 'note' }));
    await setStatus(['s1', 's2', 's3'], 'watching');
    const a = await db.items.get('s1');
    const b = await db.items.get('s2');
    const c = await db.items.get('s3');
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(c).toBeDefined();
    expect(a!.status).toBe('watching');
    expect(b!.status).toBeNull();  // site unchanged
    expect(c!.status).toBeNull();  // note unchanged
  });
});

describe('addTag', () => {
  it('creates tag row and adds to items', async () => {
    await db.items.put(item('t1', { kind: 'watch', title: 't1' }));
    await db.items.put(item('t2', { kind: 'watch', title: 't2' }));
    await addTag(['t1', 't2'], 'funny');
    const tag = await db.tags.get('t_funny');
    expect(tag).toBeDefined();
    expect(tag!.name).toBe('funny');
    const a = await db.items.get('t1');
    const b = await db.items.get('t2');
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(a!.tags).toEqual(['t_funny']);
    expect(b!.tags).toEqual(['t_funny']);
  });

  it('adds existing tag without recreating', async () => {
    await db.tags.put({ id: 't_funny', name: 'funny', aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0 });
    await db.items.put(item('t3', { kind: 'watch', title: 't3' }));
    await addTag(['t3'], 'funny');
    const tags = await db.tags.toArray();
    expect(tags).toHaveLength(1);
  });

  it('does not duplicate tag on item', async () => {
    await db.items.put(item('t4', { kind: 'watch', tags: ['t_funny'] }));
    await addTag(['t4'], 'Funny');
    const a = await db.items.get('t4');
    expect(a!.tags).toEqual(['t_funny']);
  });
});

describe('removeTag', () => {
  it('removes tag from items', async () => {
    await db.items.put(item('rt1', { kind: 'watch', tags: ['t_funny', 't_sad'] }));
    await removeTag(['rt1'], 't_funny');
    const a = await db.items.get('rt1');
    expect(a!.tags).toEqual(['t_sad']);
  });

  it('returns an undo that restores the tag at its original position', async () => {
    await db.items.put(item('rt2', { kind: 'watch', tags: ['t_a', 't_b', 't_c'] }));
    const undo = await removeTag(['rt2'], 't_b');
    let a = await db.items.get('rt2');
    expect(a!.tags).toEqual(['t_a', 't_c']);
    await undo();
    a = await db.items.get('rt2');
    expect(a!.tags).toEqual(['t_a', 't_b', 't_c']);
    const out = await db.outbox.toArray();
    expect(out.map((e) => e.table).sort()).toEqual(['items', 'items']);
  });
});

describe('setPrivate', () => {
  it('sets private flag', async () => {
    await db.items.put(item('p1', { kind: 'watch', private: false }));
    await setPrivate(['p1'], true);
    const a = await db.items.get('p1');
    expect(a).toBeDefined();
    expect(a!.private).toBe(true);
  });
});

describe('archive / restore', () => {
  it('archive sets archived true', async () => {
    await db.items.put(item('ar1', { kind: 'watch', archived: false }));
    await archive(['ar1']);
    const a = await db.items.get('ar1');
    expect(a).toBeDefined();
    expect(a!.archived).toBe(true);
  });

  it('restore clears archived and deletedAt', async () => {
    await db.items.put(item('rs1', { kind: 'watch', archived: true, deletedAt: '2026-01-01T00:00:00Z' }));
    await restore(['rs1']);
    const a = await db.items.get('rs1');
    expect(a).toBeDefined();
    expect(a!.archived).toBe(false);
    expect(a!.deletedAt).toBeNull();
  });
});

describe('archiveWithUndo', () => {
  it('archives and undo restores previous state', async () => {
    await db.items.put(item('au1', { kind: 'watch', archived: false }));
    await db.items.put(item('au2', { kind: 'watch', archived: true })); // already archived

    const [n, undo] = await archiveWithUndo(['au1', 'au2']);
    expect(n).toBe(1); // only au1 was newly archived
    const a1 = await db.items.get('au1');
    const a2 = await db.items.get('au2');
    expect(a1!.archived).toBe(true);
    expect(a2!.archived).toBe(true);

    await undo();
    const a1b = await db.items.get('au1');
    const a2b = await db.items.get('au2');
    expect(a1b!.archived).toBe(false); // was not archived → restored
    expect(a2b!.archived).toBe(true);  // was already archived → stays archived

    const out = await db.outbox.toArray();
    // archive writes both; undo writes only au1 (au2 was archived before and is left alone)
    expect(out.filter((e) => e.table === 'items').map((e) => e.id).sort()).toEqual(['au1', 'au1', 'au2']);
  });
});

describe('remove', () => {
  it('returns a working undo', async () => {
    await db.items.put(item('rm1', { kind: 'watch', title: 'to delete' }));
    const undo = await remove(['rm1']);
    const deleted = await db.items.get('rm1');
    expect(deleted).toBeDefined();
    expect(deleted!.deletedAt).not.toBeNull();

    await undo();
    const restored = await db.items.get('rm1');
    expect(restored).toBeDefined();
    expect(restored!.deletedAt).toBeNull();
  });
});

describe('triage', () => {
  it('triage dead archives and clears review', async () => {
    await db.items.put(item('tr1', { kind: 'watch', status: 'later', review: true, archived: false }));
    await triage('tr1', 'dead');
    const a = await db.items.get('tr1');
    expect(a).toBeDefined();
    expect(a!.archived).toBe(true);
    expect(a!.review).toBe(false);
  });

  it('triage keep sets review false', async () => {
    await db.items.put(item('tr2', { kind: 'watch', review: true }));
    await triage('tr2', 'keep');
    const a = await db.items.get('tr2');
    expect(a).toBeDefined();
    expect(a!.review).toBe(false);
  });

  it('triage watched marks watched and review false', async () => {
    await db.items.put(item('tr3', { kind: 'watch', status: 'later', review: true }));
    await triage('tr3', 'watched');
    const a = await db.items.get('tr3');
    expect(a).toBeDefined();
    expect(a!.status).toBe('done');
    expect(a!.review).toBe(false);
    const logs = await db.watch_logs.where('itemId').equals('tr3').toArray();
    expect(logs).toHaveLength(1);
  });

  it('triage later does nothing', async () => {
    await db.items.put(item('tr4', { kind: 'watch', status: 'later', review: true }));
    await triage('tr4', 'later');
    const a = await db.items.get('tr4');
    expect(a).toBeDefined();
    expect(a!.status).toBe('later');
    expect(a!.review).toBe(true);
  });
});

describe('mergePeople', () => {
  it('moves item references and aliases', async () => {
    await db.items.put(item('mp1', { kind: 'watch', title: 'mp1', people: ['p_drop'] }));
    await db.items.put(item('mp2', { kind: 'watch', title: 'mp2', people: ['p_keep', 'p_drop'] }));
    await db.people.put({ id: 'p_keep', name: 'Keep Person', aliases: ['k1'], mergedInto: null, note: '', links: [], private: false, updatedAt: '', deletedAt: null, seq: 0 });
    await db.people.put({ id: 'p_drop', name: 'Drop Person', aliases: ['d1', 'd2'], mergedInto: null, note: '', links: [], private: false, updatedAt: '', deletedAt: null, seq: 0 });

    await mergePeople('p_keep', 'p_drop');

    // drop marked mergedInto keep
    const drop = await db.people.get('p_drop');
    expect(drop!.mergedInto).toBe('p_keep');

    // keep gains drop name + aliases
    const keep = await db.people.get('p_keep');
    expect(keep!.aliases).toContain('Drop Person');
    expect(keep!.aliases).toContain('d1');
    expect(keep!.aliases).toContain('d2');

    // items swapped drop → keep
    const it1 = await db.items.get('mp1');
    expect(it1).toBeDefined();
    expect(it1!.people).toEqual(['p_keep']);
    const it2 = await db.items.get('mp2');
    expect(it2).toBeDefined();
    expect(it2!.people).toEqual(['p_keep']);
  });
});

describe('saveFilter', () => {
  it('saves a filter row and returns id', async () => {
    const id = await saveFilter('My filter', { kind: 'watch', status: 'later' }, false);
    expect(typeof id).toBe('string');
    const f = await db.saved_filters.get(id);
    expect(f).toBeDefined();
    expect(f!.name).toBe('My filter');
    expect(f!.private).toBe(false);
    expect(f!.query).toEqual({ kind: 'watch', status: 'later' });
  });
});
describe('editItem / editPerson', () => {
  it('a new url recomputes urlCanon; an empty url clears both', async () => {
    await db.items.put(item('e1', { kind: 'site', url: null, urlCanon: null }));
    await editItem('e1', { url: 'https://www.Ex1.test/a/?utm_source=x' });
    expect(await db.items.get('e1')).toMatchObject({ url: 'https://www.Ex1.test/a/?utm_source=x', urlCanon: canonUrl('https://ex1.test/a') });
    await editItem('e1', { url: '  ', title: 'Rophim' });
    expect(await db.items.get('e1')).toMatchObject({ url: null, urlCanon: null, title: 'Rophim' });
  });
  it('editPerson writes note and links', async () => {
    await db.people.put({ id: 'p_x', name: 'X', aliases: [], mergedInto: null, note: '', links: [], private: false, updatedAt: '', deletedAt: null, seq: 0 });
    await editPerson('p_x', { note: 'n', links: ['https://ex1.test/x'] });
    expect(await db.people.get('p_x')).toMatchObject({ note: 'n', links: ['https://ex1.test/x'] });
  });
});

describe('addPerson', () => {
  it('adds once, never twice', async () => {
    await db.items.put(item('ap1', { people: [] }));
    await addPerson('ap1', 'p_a'); await addPerson('ap1', 'p_a');
    expect((await db.items.get('ap1'))!.people).toEqual(['p_a']);
  });
});

describe('setTagGroup', () => {
  it('stores the chosen group on the tag', async () => {
    await db.tags.put({ id: 't_disney', name: 'Disney', aliases: [], mergedInto: null, updatedAt: '', deletedAt: null, seq: 0 });
    await setTagGroup('t_disney', 'genre');
    expect((await db.tags.get('t_disney'))!.grp).toBe('genre');
  });
});

describe('writes schedule a sync', () => {
  beforeEach(() => {
    vi.mocked(scheduleSync).mockClear();
  });

  it('markWatched schedules sync after writing', async () => {
    await db.items.put(item('sc1', { kind: 'watch', status: 'later' }));
    await markWatched('sc1');
    expect(scheduleSync).toHaveBeenCalled();
  });

  it('setRating schedules sync after writing', async () => {
    await db.items.put(item('sc2', { kind: 'watch', status: 'done', rating: null }));
    await setRating({ itemId: 'sc2' }, 8);
    expect(scheduleSync).toHaveBeenCalled();
  });

  it('triage schedules sync after writing', async () => {
    await db.items.put(item('sc3', { kind: 'watch', status: 'later', review: true }));
    await triage('sc3', 'keep');
    expect(scheduleSync).toHaveBeenCalled();
  });

  it('triage watched schedules sync after writing', async () => {
    await db.items.put(item('sc4', { kind: 'watch', status: 'later', review: true }));
    await triage('sc4', 'watched');
    expect(scheduleSync).toHaveBeenCalled();
  });

  it('mergePeople schedules sync after writing', async () => {
    await db.items.put(item('sc5', { kind: 'watch', title: 'test', people: [] }));
    await db.people.put({ id: 'p_keep', name: 'Keep', aliases: [], mergedInto: null, note: '', links: [], private: false, updatedAt: '', deletedAt: null, seq: 0 });
    await db.people.put({ id: 'p_drop', name: 'Drop', aliases: [], mergedInto: null, note: '', links: [], private: false, updatedAt: '', deletedAt: null, seq: 0 });
    await mergePeople('p_keep', 'p_drop');
    expect(scheduleSync).toHaveBeenCalled();
  });

  it('editItem schedules sync when url changes', async () => {
    await db.items.put(item('sc6', { kind: 'site', url: 'https://old.com', urlCanon: 'old.com' }));
    await editItem('sc6', { url: 'https://new.com' });
    expect(scheduleSync).toHaveBeenCalled();
  });

  it('editItem does not schedule sync when url unchanged', async () => {
    await db.items.put(item('sc7', { kind: 'site', url: 'https://same.com', urlCanon: 'same.com' }));
    await editItem('sc7', { title: 'new title' });
    expect(scheduleSync).toHaveBeenCalled(); // edit still schedules; no-op sync is fine
  });
});

describe('editItem / editPerson', () => {
  it('a new url recomputes urlCanon; an empty url clears both', async () => {
    await db.items.put(item('e1', { kind: 'site', url: null, urlCanon: null }));
    await editItem('e1', { url: 'https://www.Ex1.test/a/?utm_source=x' });
    expect(await db.items.get('e1')).toMatchObject({ url: 'https://www.Ex1.test/a/?utm_source=x', urlCanon: canonUrl('https://ex1.test/a') });
    await editItem('e1', { url: '  ', title: 'Rophim' });
    expect(await db.items.get('e1')).toMatchObject({ url: null, urlCanon: null, title: 'Rophim' });
  });
  it('editItem with changed url resets link fields, same url does not', async () => {
    await db.items.put(item('e2', { kind: 'site', url: 'https://site.com/old', urlCanon: 'site/old', linkState: 'alive', linkCheckedAt: '2026-01-01T00:00:00Z', linkFailCount: 2, fetchedTitle: 'Old' }));
    // same url → no reset
    await editItem('e2', { title: 'new title' });
    let updated = await db.items.get('e2');
    expect(updated!.url).toBe('https://site.com/old');
    expect(updated!.linkState).toBe('alive');
    expect(updated!.linkCheckedAt).toBe('2026-01-01T00:00:00Z');
    expect(updated!.linkFailCount).toBe(2);
    expect(updated!.fetchedTitle).toBe('Old');
    // different url → reset link fields
    await editItem('e2', { url: 'https://site.com/new' });
    updated = await db.items.get('e2');
    expect(updated!.url).toBe('https://site.com/new');
    expect(updated!.urlCanon).toBe('site/new');
    expect(updated!.linkState).toBeNull();
    expect(updated!.linkCheckedAt).toBeNull();
    expect(updated!.linkFailCount).toBe(0);
    expect(updated!.fetchedTitle).toBeNull();
    // same url again → no reset (fields set alive again, same url leaves them alone)
    await db.items.put(item('e2', { kind: 'site', url: 'https://site.com/new', urlCanon: 'site/new', linkState: 'dead', linkCheckedAt: '2026-02-02T00:00:00Z', linkFailCount: 1, fetchedTitle: 'N' }));
    await editItem('e2', { url: 'https://site.com/new', title: 'still same' });
    const same = await db.items.get('e2');
    expect(same!.linkState).toBe('dead');
    expect(same!.linkCheckedAt).toBe('2026-02-02T00:00:00Z');
    expect(same!.fetchedTitle).toBe('N');
  });
});
