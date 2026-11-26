import { Stop } from './discord.js';
import { parseMessage } from './parse.js';
import { getThreads, ensureCollection, insertQuoteStmt, upsertThreadStmt, pendingReactions, markReactedStmt } from './db.js';

export async function runSync(env, discord, db) {
  let added = 0;
  let more = false;
  const marks = [];
  try {
    const threads = (await discord.activeThreads(env.GUILD_ID)).filter((t) => t.parent_id === env.FORUM_ID);
    const known = await getThreads(db);
    for (const t of threads) {
      const k = known.get(t.id);
      if (k && BigInt(t.last_message_id ?? 0) <= BigInt(k.cursor)) continue;
      const collection_id = k ? k.collection_id : await ensureCollection(db, t.name);
      let cursor = k ? k.cursor : '0';
      for (let page; !page || page.length === 100; ) {
        page = await discord.messagesAfter(t.id, cursor);
        const inserts = [];
        for (const m of page) {
          cursor = m.id;
          if (m.type !== 0 && m.type !== 19) continue;
          const { text, tags } = parseMessage(m.content ?? '');
          if (!text) continue;
          const author = m.author?.global_name || m.author?.username;
          inserts.push(insertQuoteStmt(db, { id: m.id, collection_id, text, tags, author, source_at: m.timestamp, channel_id: t.id }));
        }
        // One batch per page: a later Stop never loses or re-fetches this page.
        await db.batch([...inserts, upsertThreadStmt(db, { thread_id: t.id, name: t.name, collection_id, cursor })]);
        added += inserts.length;
      }
    }
    if (discord.left > 0) {
      for (const q of await pendingReactions(db, discord.left)) {
        await discord.react(q.channel_id, q.id);
        marks.push(markReactedStmt(db, q.id));
      }
    }
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    more = true;
  } finally {
    if (marks.length) await db.batch(marks);
  }

  return { added, reacted: marks.length, more };
}
