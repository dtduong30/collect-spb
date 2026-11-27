// Discord routing (spec §6.8 table) and the bot's REST calls. The queue that uses them: lib/discord-queue.ts.
import { fold } from './fold';
import type { Item, Tag } from './types';

export type Route = { kind: 'forumPost' | 'threadMessage' | 'sitePost'; channelId: string; threadId?: string; tagNames: string[] };
export type RouteCtx = { channels: Record<string, string>; personThreads: Map<string, string>; tags: Map<string, Tag> };

const VIET = '⭐phim-việt-đỉnk-kout';

/** Where an item goes (spec §6.8). null = no target (secret, or an SFW watch item that is not a film, or a source without a site). */
export function route(it: Item, ctx: RouteCtx): Route | null {
  const ch = (name: string) => {
    const id = ctx.channels[name];
    if (!id) throw new Error(`DISCORD_CHANNELS has no id for ${name}`);
    return id;
  };
  const tags = it.tags.map((id) => ctx.tags.get(id)).filter((t): t is Tag => !!t);
  const names = (grp: string) => tags.filter((t) => t.grp === grp).map((t) => t.name);
  if (it.secret) return null;
  if (it.type === 'source') return it.siteId ? { kind: 'sitePost', channelId: ch(it.nsfw ? '🔞sites-nsfw' : '🔍sites'), tagNames: [] } : null;
  if (it.nsfw) {
    const threadId = it.people.map((p) => ctx.personThreads.get(p)).find(Boolean);
    // ponytail: a person without a thread gets a post titled after the item, not a new person thread (spec table names only these two rows)
    return threadId ? { kind: 'threadMessage', channelId: ch('pỏn-corn'), threadId, tagNames: [] } : { kind: 'forumPost', channelId: ch('pỏn-corn'), tagNames: names('gu') };
  }
  if (it.kind !== 'film') return null;
  const viet = tags.some((t) => t.grp === 'vùng' && fold(t.name).includes('viet')) || it.sources.some((s) => s.group === VIET);
  return { kind: 'forumPost', channelId: ch(viet ? VIET : '🍿blockbuster-boulevard'), tagNames: [...(it.status ? [it.status] : []), ...names('thể loại')] };
}

/** Bot REST calls. Forum posts are threads whose starter message id equals the thread id. */
export type DiscordApi = {
  createForumPost(channelId: string, p: { name: string; content: string; tags: string[] }): Promise<string>; // → thread id
  editThread(threadId: string, p: { name: string; tags: string[]; archived: boolean }): Promise<void>;
  archiveThread(threadId: string): Promise<void>;
  deleteThread(threadId: string): Promise<void>;
  sendMessage(channelId: string, content: string): Promise<string>; // → message id
  editMessage(channelId: string, messageId: string, content: string): Promise<void>;
  deleteMessage(channelId: string, messageId: string): Promise<void>;
  forumTags(channelId: string): Promise<{ id: string; name: string }[]>;
};

export function discordApi(token: string, f: typeof fetch = fetch): DiscordApi {
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await f(`https://discord.com/api/v10${path}`, {
      method, headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(2500), // a hung request must not run the cron past its 60 s
    });
    if (method === 'DELETE' && r.status === 404) return null; // already deleted by hand: done
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    return r.status === 204 ? null : r.json();
  };
  const none = { parse: [] }; // never ping anyone
  return {
    createForumPost: async (c, p) => (await call('POST', `/channels/${c}/threads`, { name: p.name, applied_tags: p.tags, message: { content: p.content, allowed_mentions: none } })).id,
    editThread: async (t, p) => void (await call('PATCH', `/channels/${t}`, { name: p.name, applied_tags: p.tags, archived: p.archived })),
    archiveThread: async (t) => void (await call('PATCH', `/channels/${t}`, { archived: true })),
    deleteThread: async (t) => void (await call('DELETE', `/channels/${t}`)),
    sendMessage: async (c, content) => (await call('POST', `/channels/${c}/messages`, { content, allowed_mentions: none })).id,
    editMessage: async (c, m, content) => void (await call('PATCH', `/channels/${c}/messages/${m}`, { content, allowed_mentions: none })),
    deleteMessage: async (c, m) => void (await call('DELETE', `/channels/${c}/messages/${m}`)),
    forumTags: async (c) => (await call('GET', `/channels/${c}`)).available_tags ?? [],
  };
}

let warned = false;
/** The real API from env, or null (drain skipped) when DISCORD_BOT_TOKEN or DISCORD_CHANNELS is missing. */
export function discordFromEnv(): { api: DiscordApi; channels: Record<string, string> } | null {
  const { DISCORD_BOT_TOKEN: token, DISCORD_CHANNELS: channels } = process.env;
  if (token && channels) return { api: discordApi(token), channels: JSON.parse(channels) };
  if (!warned) console.log('discord: DISCORD_BOT_TOKEN or DISCORD_CHANNELS not set, queue drain skipped');
  warned = true;
  return null;
}
