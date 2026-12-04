import { makeCookie, isAuthed, checkPassword } from './auth.js';
import { listAll, ensureCollection, createQuote, updateQuote, deleteQuote, splitQuote } from './db.js';
import { runSync } from './sync.js';
import { makeDiscord } from './discord.js';

const json = (data, status = 200) => Response.json(data, { status });
const fail = (status, error) => json({ error }, status);
const sync = (env, opts) => runSync(env, makeDiscord(env.DISCORD_BOT_TOKEN), env.DB, opts);

const normTags = (tags) => [
  ...new Set(tags.map((t) => t.replace(/^#+/, '').trim().toLowerCase()).filter(Boolean)),
];

// Validates text/tags and resolves the collection; returns {error} or {fields}.
async function fields(db, b, { partial }) {
  const out = {};
  if (!partial || b.text !== undefined) {
    if (typeof b.text !== 'string' || !b.text.trim()) return { error: 'text' };
    out.text = b.text.trim();
  }
  if (b.tags !== undefined) {
    if (!Array.isArray(b.tags) || b.tags.some((t) => typeof t !== 'string')) return { error: 'tags' };
    out.tags = normTags(b.tags);
  }
  if (typeof b.collection_name === 'string' && b.collection_name.trim()) {
    out.collection_id = await ensureCollection(db, b.collection_name);
  } else if (b.collection_id !== undefined) out.collection_id = b.collection_id;
  else if (!partial) out.collection_id = await ensureCollection(db, 'Inbox');
  return { fields: out };
}

async function api(request, env, path, ctx) {
  const method = request.method;
  const db = env.DB;
  if (path === '/api/login' && method === 'POST') {
    let b;
    try { b = await request.json(); } catch { return fail(400, 'json'); }
    if (typeof b?.password === 'string' && (await checkPassword(b.password, env.QV_PASSWORD))) {
      return new Response(null, { status: 204, headers: { 'Set-Cookie': await makeCookie(env.QV_SECRET) } });
    }
    await new Promise((r) => setTimeout(r, Number(env.LOGIN_DELAY_MS ?? 1000)));
    return fail(401, 'auth');
  }
  if (!(await isAuthed(request, env.QV_SECRET))) return fail(401, 'auth');

  if (path === '/api/sync' && method === 'POST') {
    // answer as soon as new quotes are stored; ✅ reactions finish in the background
    const defer = ctx ? (p) => ctx.waitUntil(p.catch((e) => console.error(e))) : undefined;
    return json(await sync(env, { defer }));
  }
  if (path === '/api/quotes' && method === 'GET') return json({ ...(await listAll(db)), guild_id: env.GUILD_ID ?? null });

  const m = /^\/api\/quotes(?:\/([^/]+)(\/split)?)?$/.exec(path);
  if (!m) return fail(404, 'not_found');
  const [, id, split] = m;
  const body = async () => {
    try {
      const b = await request.json();
      return b && typeof b === 'object' ? b : null;
    } catch { return null; }
  };

  if (!id && method === 'POST') {
    const b = await body();
    if (!b) return fail(400, 'json');
    const r = await fields(db, b, { partial: false });
    return r.error ? fail(400, r.error) : json(await createQuote(db, r.fields), 201);
  }
  if (id && !split && method === 'PATCH') {
    const b = await body();
    if (!b) return fail(400, 'json');
    const r = await fields(db, b, { partial: true });
    if (r.error) return fail(400, r.error);
    const q = await updateQuote(db, id, r.fields);
    return q ? json(q) : fail(404, 'not_found');
  }
  if (id && !split && method === 'DELETE') {
    return (await deleteQuote(db, id)) ? new Response(null, { status: 204 }) : fail(404, 'not_found');
  }
  if (id && split && method === 'POST') {
    const b = await body();
    if (!b) return fail(400, 'json');
    const pieces = Array.isArray(b.pieces)
      ? b.pieces.filter((p) => typeof p === 'string').map((p) => p.trim()).filter(Boolean)
      : [];
    if (pieces.length < 2) return fail(400, 'pieces');
    const quotes = await splitQuote(db, id, pieces);
    return quotes ? json({ quotes }) : fail(404, 'not_found');
  }
  return fail(404, 'not_found');
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith('/api/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
    }
    try {
      return await api(request, env, path, ctx);
    } catch (e) {
      console.error(e);
      return fail(500, 'server');
    }
  },
  scheduled(event, env, ctx) {
    ctx.waitUntil(sync(env));
  },
};
