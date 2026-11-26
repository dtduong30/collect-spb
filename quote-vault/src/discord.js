const API = 'https://discord.com/api/v10';

export class Stop extends Error {}

export function makeDiscord(token, { fetch = globalThis.fetch, limit = 40 } = {}) {
  let used = 0;
  const call = async (path, method = 'GET') => {
    if (used >= limit) throw new Stop('call budget spent');
    used++;
    const res = await fetch(API + path, { method, headers: { Authorization: `Bot ${token}` } });
    if (res.status === 429) throw new Stop('rate limited');
    return res;
  };
  const fail = async (res) => new Error(`Discord ${res.status}: ${await res.text()}`);
  const json = async (path) => {
    const res = await call(path);
    if (!res.ok) throw await fail(res);
    return res.json();
  };
  return {
    get left() {
      return limit - used;
    },
    async activeThreads(guildId) {
      return (await json(`/guilds/${guildId}/threads/active`)).threads;
    },
    async messagesAfter(channelId, afterId) {
      const page = await json(`/channels/${channelId}/messages?limit=100&after=${afterId}`);
      // Discord returns newest first even with `after`.
      return page.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    },
    async react(channelId, messageId) {
      const res = await call(`/channels/${channelId}/messages/${messageId}/reactions/%E2%9C%85/@me`, 'PUT');
      if (res.status === 404) return 'gone';
      if (!res.ok) throw await fail(res);
      return 'ok';
    },
  };
}
