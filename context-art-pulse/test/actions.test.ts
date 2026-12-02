import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../lib/local';
import {
  addEntry, today, markWatched, setRating, setStatus, setKind,
  addTag, removeTag, setPrivate, archive, restore, remove,
  triage, mergePeople, saveFilter, editItem, editPerson, addPerson, setTagGroup,
} from '../lib/actions';
import { canonUrl } from '../lib/parse';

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
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);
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
  it('watch→site clears status, format, rating', async () => {
    await db.items.put(item('k1', {
      kind: 'watch', status: 'done', format: 'film', code: 'ABC-123',
      url: 'https://example.com/v/1', urlCanon: 'example/v/1', rating: 8,
    }));
    await setKind(['k1'], 'site');
    const stored = await db.items.get('k1');
    expect(stored).toBeDefined();
    expect(stored!.kind).toBe('site');
    expect(stored!.status).toBeNull();
    expect(stored!.format).toBeNull();
    expect(stored!.code).toBeNull();
    expect(stored!.rating).toBeNull();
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
