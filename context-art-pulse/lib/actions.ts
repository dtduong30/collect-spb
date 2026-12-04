// Task 10: v2 item actions — offline writes to Dexie store
import { type Item, type Kind, type WatchStatus, type Source, type FilterQuery, type Format, type Person, type Tag, type SavedFilter, type TagGroup } from './types';
import { db, write, update, updateMany } from './local';
import { scheduleSync } from './sync-client';
import { canonUrl, parseLine, inferFormat, normCode, siteOf } from './parse';
import { personId, tagId } from './names';
import { ulid } from 'ulid';

export type AddResult = { id: string; existed: boolean };

export const today = (now?: Date): string => {
  const d = now ?? new Date();
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dy = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
};

function defaultSources(kind: Kind, raw: string): Source[] {
  return [{ origin: 'app', group: kind, raw }];
}

export async function addEntry(
  kind: 'watch' | 'site' | 'person' | 'note',
  text: string,
  ctx: { private: boolean; filmHosts: Set<string>; now?: Date }
): Promise<AddResult> {
  const now = ctx.now ?? new Date();
  const { private: isPrivate, filmHosts } = ctx;

  const rawLine = { src: 'app', grp: 'main', nsfw: null, tags: [], t: text } as any;
  const draft = parseLine(rawLine);

  let finalKind: Kind;
  let finalUrl: string | null = null;
  let finalTitle: string = draft.title || '';
  let finalCode: string | null = draft.code || null;
  let finalFormat: Format | null = null;
  let finalStatus: WatchStatus = 'later';

  if (kind === 'watch') {
    if (draft.url) {
      finalUrl = draft.url;
      finalTitle = draft.title || finalTitle;
      finalCode = draft.code || finalCode;
      finalFormat = inferFormat(draft.url, filmHosts);
      if (!finalTitle && draft.url) {
        const seg = new URL(draft.url).pathname.split('/').filter(Boolean).pop() || '';
        let s = seg;
        try { s = decodeURIComponent(seg); } catch { /* keep raw */ }
        const slug = s.replace(/\.(html?|php)$/, '').replace(/[-_]+/g, ' ').replace(/\b\d{4,}\b/g, '').trim();
        finalTitle = slug.length < 4 || /^[0-9a-z]{10,}$/i.test(slug) || /^(index|search|view video|post)$/i.test(slug) ? '' : slug.charAt(0).toUpperCase() + slug.slice(1);
      }
    } else {
      finalTitle = draft.title || text;
      finalStatus = 'later';
      finalFormat = 'clip';
    }
  } else if (kind === 'site') {
    if (draft.url) {
      finalUrl = draft.url;
      const s = siteOf(draft.url);
      finalTitle = s.name;
    } else {
      finalTitle = text.trim();
    }
  } else if (kind === 'person') {
    finalTitle = text;
    const pid = personId(finalTitle);
    const existingPerson = await db.people.get(pid);
    if (existingPerson) {
      if (existingPerson.deletedAt) {
        await update('people', pid, (cur) => {
          if (!cur) return undefined;
          return { ...cur, deletedAt: null, updatedAt: new Date().toISOString() };
        });
      }
      return { id: pid, existed: true };
    }
    const newId = pid;
    await write('people', {
      id: newId, name: finalTitle, aliases: [], mergedInto: null,
      note: '', private: isPrivate, links: [], updatedAt: new Date().toISOString(), deletedAt: null, seq: 0,
    });
    return { id: newId, existed: false };
  } else if (kind === 'note') {
    finalTitle = draft.title || text;
    finalCode = null;
    finalFormat = null;
    finalStatus = null as any;
    finalUrl = null;
  }

  if (kind === 'watch') finalKind = 'watch';
  else if (kind === 'site') finalKind = 'site';
  else if (kind === 'note') finalKind = 'note';
  else finalKind = 'watch';

  const urlCanon = finalUrl ? canonUrl(finalUrl) : null;
  const code = finalCode ?? null;

  let existingId: string | null = null;
  let existingArchived = false;

  if (urlCanon) {
    const rows = await db.items.toArray();
    const match = rows.find((r) => r.urlCanon === urlCanon && !r.deletedAt);
    if (match) {
      existingId = match.id;
      if (match.archived) existingArchived = true;
    }
  }
  if (!existingId && code) {
    const rows = await db.items.toArray();
    const match = rows.find((r) => r.code === code && !r.deletedAt);
    if (match) {
      existingId = match.id;
      if (match.archived) existingArchived = true;
    }
  }

  if (existingId && existingArchived) {
    await restore([existingId]);
    const restored = await db.items.get(existingId);
    if (!restored) return { id: existingId, existed: true };
    return { id: restored.id, existed: true };
  }

  if (existingId && !existingArchived) {
    return { id: existingId, existed: true };
  }

  const newId = ulid();
  const sources = defaultSources(finalKind, text);

  const itemRow: Item = {
    id: newId,
    kind: finalKind,
    title: finalTitle,
    url: finalUrl ?? null,
    urlCanon: urlCanon ?? null,
    private: isPrivate,
    tags: [],
    people: [],
    note: '',
    archived: false,
    sources,
    addedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    format: finalFormat ?? null,
    code: finalCode ?? null,
    status: finalKind === 'watch' ? finalStatus : null,
    rating: null,
    keyword: finalKind === 'site' && !finalUrl ? text.trim() : null,
    linkState: null,
    linkCheckedAt: null,
    linkFailCount: 0,
    fetchedTitle: null,
    review: false,
    deletedAt: null,
    seq: 0,
  };

  await write('items', itemRow);

  return { id: newId, existed: false };
}

export async function markWatched(itemId: string, now?: Date): Promise<string | undefined> {
  const date = now ?? new Date();
  const watchedOn = today(date);

  const item = await db.items.get(itemId);
  if (!item || item.kind !== 'watch') return undefined;

  const existingLogs = (await db.watch_logs.where('itemId').equals(itemId).toArray()).filter((l) => !l.deletedAt);

  const logId = ulid();

  await db.transaction('rw', db.watch_logs, db.items, db.outbox, async () => {
    const logRow = {
      id: logId,
      itemId,
      watchedOn,
      rating: item.rating,
      rewatch: existingLogs.length > 0,
      note: '',
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      seq: 0,
    };
    await db.watch_logs.add(logRow);
    await db.outbox.add({ table: 'watch_logs', id: logRow.id });

    let newStatus: WatchStatus = item.status ?? 'later';
    if (item.status === 'later') newStatus = 'done';
    else if (item.status === 'watching') newStatus = 'done';

    await db.items.put({
      ...item, status: newStatus, updatedAt: new Date().toISOString(),
    });
    await db.outbox.add({ table: 'items', id: item.id });
  });

  scheduleSync();
  return logId;
}

export async function setRating(target: { itemId: string; logId?: string }, rating: number | null): Promise<void> {
  if (target.logId) {
    const logId = target.logId;
    await db.transaction('rw', db.watch_logs, db.outbox, async () => {
      const log = await db.watch_logs.get(logId);
      if (!log) return;
      const row = { ...log, rating: rating ?? null, updatedAt: new Date().toISOString() };
      await db.watch_logs.put(row);
      await db.outbox.add({ table: 'watch_logs', id: row.id });
    });
  } else {
    // If a log exists, update the latest log's rating; otherwise update item.rating
    await db.transaction('rw', db.watch_logs, db.items, db.outbox, async () => {
      const item = await db.items.get(target.itemId);
      if (!item) return;
      const logs = await db.watch_logs.where('itemId').equals(target.itemId).toArray();
      if (logs.length > 0) {
        // Latest by watchedOn, then id; take the last
        const latestLog = [...logs].sort((a, b) => {
          const c = a.watchedOn.localeCompare(b.watchedOn);
          return c !== 0 ? c : a.id.localeCompare(b.id);
        }).pop()!;
        const row = { ...latestLog, rating: rating ?? null, updatedAt: new Date().toISOString() };
        await db.watch_logs.put(row);
        await db.outbox.add({ table: 'watch_logs', id: row.id });
      } else {
        const row = { ...item, rating: rating ?? null, updatedAt: new Date().toISOString() };
        await db.items.put(row);
        await db.outbox.add({ table: 'items', id: row.id });
      }
    });
  }
  scheduleSync();
}

export async function setStatus(ids: string[], status: WatchStatus): Promise<void> {
  await updateMany('items', ids, (cur) => {
    if (!cur || cur.kind !== 'watch') return undefined;
    return { ...cur, status, updatedAt: new Date().toISOString() };
  });
}

export async function setKind(ids: string[], kind: Kind): Promise<void> {
  await updateMany('items', ids, (cur) => {
    if (!cur) return undefined;

    if (cur.kind === 'watch' && kind !== 'watch') {
      return {
        ...cur,
        kind,
        status: null,
        format: null,
        code: null,
        // keep url, urlCanon, linkState, linkCheckedAt, linkFailCount, fetchedTitle; rating stays as is
        updatedAt: new Date().toISOString(),
      };
    }

    if (kind === 'watch' && cur.kind !== 'watch') {
      const url = cur.url ?? null;
      const format = url ? inferFormat(url, new Set()) : 'clip';
      return {
        ...cur,
        kind,
        status: 'later',
        format,
        updatedAt: new Date().toISOString(),
      };
    }

    return { ...cur, kind, updatedAt: new Date().toISOString() };
  });
}

export async function addTag(ids: string[], name: string): Promise<void> {
  const tid = tagId(name);

  const existing = await db.tags.get(tid);
  if (existing) {
    await updateMany('items', ids, (cur) => {
      if (!cur) return undefined;
      const tags = [...new Set((cur.tags || []).concat([tid]))];
      return { ...cur, tags, updatedAt: new Date().toISOString() };
    });
    return;
  }

  await write('tags', {
    id: tid, name, aliases: [], mergedInto: null, updatedAt: new Date().toISOString(), deletedAt: null, seq: 0,
  });

  await updateMany('items', ids, (cur) => {
    if (!cur) return undefined;
    const tags = [...new Set((cur.tags || []).concat([tid]))];
    return { ...cur, tags, updatedAt: new Date().toISOString() };
  });
}

export async function removeTag(ids: string[], tagId: string): Promise<() => Promise<void>> {
  // capture previous state so undo restores the tag at its previous position
  const prev: Array<{ id: string; tags: string[] }> = [];
  for (const id of ids) {
    const cur = await db.items.get(id);
    if (cur) prev.push({ id, tags: [...cur.tags] });
  }

  await updateMany('items', ids, (cur) => {
    if (!cur) return undefined;
    const tags = (cur.tags || []).filter((t) => t !== tagId);
    return { ...cur, tags, updatedAt: new Date().toISOString() };
  });

  return async () => {
    for (const { id, tags } of prev) {
      await update('items', id, (cur) => {
        if (!cur) return undefined;
        return { ...cur, tags: [...tags], updatedAt: new Date().toISOString() };
      });
    }
  };
}

export async function setPrivate(ids: string[], value: boolean): Promise<void> {
  await updateMany('items', ids, (cur) => {
    if (!cur) return undefined;
    return { ...cur, private: value, updatedAt: new Date().toISOString() };
  });
}

export async function archive(ids: string[]): Promise<void> {
  await updateMany('items', ids, (cur) => {
    if (!cur) return undefined;
    return { ...cur, archived: true, updatedAt: new Date().toISOString() };
  });
}

/** Archive with undo support. Returns [n, undoFn] where n = number actually archived, and undo restores previous state. */
export async function archiveWithUndo(ids: string[]): Promise<[number, () => Promise<void>]> {
  const prev: Array<{ id: string; archived: boolean }> = [];
  let n = 0;
  for (const id of ids) {
    const cur = await db.items.get(id);
    if (cur) {
      prev.push({ id, archived: !!cur.archived });
      if (!cur.archived) n++;
    }
  }

  await updateMany('items', ids, (cur) => {
    if (!cur) return undefined;
    return { ...cur, archived: true, updatedAt: new Date().toISOString() };
  });

  // undo only un-archives what this call archived; nothing else about the item changes
  const undo = async () => {
    for (const { id, archived } of prev) {
      if (archived) continue;
      await update('items', id, (cur) => (cur ? { ...cur, archived: false, updatedAt: new Date().toISOString() } : undefined));
    }
  };

  return [n, undo];
}

export async function restore(ids: string[]): Promise<void> {
  await updateMany('items', ids, (cur) => {
    if (!cur) return undefined;
    return { ...cur, archived: false, deletedAt: null, updatedAt: new Date().toISOString() };
  });
}

export async function remove(ids: string[]): Promise<() => Promise<void>> {
  await updateMany('items', ids, (cur) => {
    if (!cur) return undefined;
    return { ...cur, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  });

  return async () => {
    await updateMany('items', ids, (cur) => {
      if (!cur) return undefined;
      return { ...cur, deletedAt: null, updatedAt: new Date().toISOString() };
    });
  };
}

export async function triage(id: string, action: 'keep' | 'watched' | 'dead' | 'later'): Promise<void> {
  const item = await db.items.get(id);
  if (!item) return;

  switch (action) {
    case 'keep':
      await db.items.put({
        ...item, review: false, updatedAt: new Date().toISOString(),
      });
      await db.outbox.add({ table: 'items', id });
      break;

    case 'watched':
      await markWatched(id);
      const updated = await db.items.get(id);
      if (updated) {
        await db.items.put({
          ...updated, review: false, updatedAt: new Date().toISOString(),
        });
        await db.outbox.add({ table: 'items', id });
      }
      break;

    case 'dead':
      await db.items.put({
        ...item, archived: true, review: false, updatedAt: new Date().toISOString(),
      });
      await db.outbox.add({ table: 'items', id });
      break;

    case 'later':
      break;
  }
  scheduleSync();
}

export async function mergePeople(keepId: string, dropId: string): Promise<void> {
  const keep = await db.people.get(keepId);
  const drop = await db.people.get(dropId);

  if (!keep || !drop) return;

  const newAliases = [...new Set([...(keep.aliases || []), drop.name, ...(drop.aliases || [])])];

  await db.people.put({
    id: keepId, name: keep.name, aliases: newAliases, mergedInto: null,
    note: keep.note, links: [...new Set([...(keep.links || []), ...(drop.links || [])])],
    private: keep.private, deletedAt: null, seq: 0,
    updatedAt: new Date().toISOString(),
  });
  await db.outbox.add({ table: 'people', id: keepId });

  await db.people.put({
    id: dropId, name: drop.name, aliases: [], mergedInto: keepId,
    note: drop.note, links: [], private: drop.private, deletedAt: null, seq: 0,
    updatedAt: new Date().toISOString(),
  });
  await db.outbox.add({ table: 'people', id: dropId });

  const allItems = await db.items.toArray();
  for (const item of allItems) {
    if (item.people.includes(dropId)) {
      const newPeople = [...new Set(item.people.filter((p) => p !== dropId).concat([keepId]))];
      await db.items.put({
        ...item, people: newPeople, updatedAt: new Date().toISOString(),
      });
      await db.outbox.add({ table: 'items', id: item.id });
    }
  }
  scheduleSync();
}

export async function saveFilter(name: string, query: FilterQuery, isPrivate: boolean): Promise<string> {
  const filterId = ulid();
  await write('saved_filters', {
    id: filterId, name, query, private: isPrivate, position: 0,
    updatedAt: new Date().toISOString(), deletedAt: null, seq: 0,
  });
  return filterId;
}
export type ItemEdit = Partial<Pick<Item, 'title' | 'note' | 'keyword' | 'url' | 'format'>>;
/** Inline edits from Detail / Dọn. A new url recomputes urlCanon; an empty url clears both. */
export async function editItem(id: string, patch: ItemEdit): Promise<void> {
  await update('items', id, (cur) => {
    const next = { ...cur, ...patch };
    if ('url' in patch) {
      const url = patch.url?.trim() || null;
      next.url = url;
      next.urlCanon = url ? canonUrl(url) : null;
      if (url !== cur.url) {
        next.linkState = null;
        next.linkCheckedAt = null;
        next.linkFailCount = 0;
        next.fetchedTitle = null;
      }
    }
    return next;
  });
}

export type PersonEdit = Partial<Pick<Person, 'name' | 'note' | 'links' | 'aliases'>>;
export async function editPerson(id: string, patch: PersonEdit): Promise<void> {
  await update('people', id, (cur) => ({ ...cur, ...patch }));
}

/** Dọn: attach a suggested person to an item (no duplicates). */
export async function addPerson(itemId: string, personId: string): Promise<void> {
  await update('items', itemId, (cur) => (cur.people.includes(personId) ? undefined : { ...cur, people: [...cur.people, personId] }));
}

/** Move a tag to another group (Thể loại · Quốc gia · Cảm giác · Khác); syncs like any edit. */
export async function setTagGroup(tagId: string, grp: TagGroup): Promise<void> {
  await update('tags', tagId, (cur) => ({ ...cur, grp }));
}
