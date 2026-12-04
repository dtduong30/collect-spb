const COLS = 'id, collection_id, text, tags, author, source_at, channel_id';
const row = (r) => (r ? { ...r, tags: JSON.parse(r.tags) } : null);
const newId = () => 'a' + crypto.randomUUID();
const getQuote = async (db, id) =>
  row(await db.prepare(`SELECT ${COLS} FROM quotes WHERE id = ?`).bind(id).first());

export async function listAll(db) {
  const c = await db.prepare('SELECT id, name FROM collections ORDER BY name').all();
  const q = await db.prepare(`SELECT ${COLS} FROM quotes ORDER BY source_at DESC, rowid ASC`).all();
  return { collections: c.results, quotes: q.results.map(row) };
}

export async function ensureCollection(db, name) {
  name = name.trim();
  await db.prepare('INSERT OR IGNORE INTO collections (name) VALUES (?)').bind(name).run();
  return (await db.prepare('SELECT id FROM collections WHERE name = ?').bind(name).first()).id;
}

export async function createQuote(db, { text, collection_id, tags }) {
  const id = newId();
  await db
    .prepare('INSERT INTO quotes (id, collection_id, text, tags, author, source_at, reacted) VALUES (?, ?, ?, ?, NULL, ?, 1)')
    .bind(id, collection_id, text, JSON.stringify(tags ?? []), new Date().toISOString())
    .run();
  return getQuote(db, id);
}

export async function updateQuote(db, id, { text, collection_id, tags }) {
  const r = await db
    .prepare(
      `UPDATE quotes SET text = COALESCE(?, text), collection_id = COALESCE(?, collection_id),
       tags = COALESCE(?, tags), updated_at = ? WHERE id = ?`,
    )
    .bind(text ?? null, collection_id ?? null, tags ? JSON.stringify(tags) : null, new Date().toISOString(), id)
    .run();
  return r.meta.changes ? getQuote(db, id) : null;
}

export async function deleteQuote(db, id) {
  return (await db.prepare('DELETE FROM quotes WHERE id = ?').bind(id).run()).meta.changes > 0;
}

export async function splitQuote(db, id, pieces) {
  const orig = await db.prepare('SELECT * FROM quotes WHERE id = ?').bind(id).first();
  if (!orig) return null;
  const ids = pieces.map(newId);
  await db.batch([
    db.prepare('DELETE FROM quotes WHERE id = ?').bind(id),
    ...pieces.map((text, i) =>
      db
        .prepare('INSERT INTO quotes (id, collection_id, text, tags, author, source_at, reacted) VALUES (?, ?, ?, ?, ?, ?, 1)')
        .bind(ids[i], orig.collection_id, text, orig.tags, orig.author, orig.source_at),
    ),
  ]);
  return Promise.all(ids.map((i) => getQuote(db, i)));
}

export const insertQuoteStmt = (db, q) =>
  db
    .prepare('INSERT OR IGNORE INTO quotes (id, collection_id, text, tags, author, source_at, channel_id, reacted) VALUES (?, ?, ?, ?, ?, ?, ?, 0)')
    .bind(q.id, q.collection_id, q.text, JSON.stringify(q.tags ?? []), q.author ?? null, q.source_at, q.channel_id ?? null);

export const upsertThreadStmt = (db, t) =>
  db
    .prepare(
      `INSERT INTO threads (thread_id, name, collection_id, cursor) VALUES (?, ?, ?, ?)
       ON CONFLICT(thread_id) DO UPDATE SET name = excluded.name, collection_id = excluded.collection_id, cursor = excluded.cursor`,
    )
    .bind(t.thread_id, t.name, t.collection_id, t.cursor);

export const markReactedStmt = (db, id) =>
  db.prepare('UPDATE quotes SET reacted = 1 WHERE id = ?').bind(id);

export async function getThreads(db) {
  const { results } = await db.prepare('SELECT thread_id, collection_id, cursor FROM threads').all();
  return new Map(results.map((t) => [t.thread_id, { collection_id: t.collection_id, cursor: t.cursor }]));
}

export async function pendingReactions(db, limit) {
  const { results } = await db
    .prepare('SELECT id, channel_id FROM quotes WHERE reacted = 0 ORDER BY source_at, id LIMIT ?')
    .bind(limit)
    .all();
  return results;
}
