// quote-vault extractor — paste into the DevTools console of the Discord app (or discord.com/app).
// Open the forum (or any thread inside it) first, then paste. Exports every thread (active + archived)
// to quote-vault-<forum>.json. Auth is read from the running client and only sent to discord.com.
(async () => {
  const CHANNEL_ID = ''; // empty = the forum/thread currently open
  const API = 'https://discord.com/api/v9';

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // 1) the client's auth store, under any export name (Discord minifies them: default, Z, ZP...)
  let TOKEN;
  try {
    let req;
    webpackChunkdiscord_app.push([[Symbol()], {}, (r) => (req = r)]);
    webpackChunkdiscord_app.pop();
    scan: for (const m of Object.values(req.c)) {
      const ex = m?.exports;
      if (!ex || typeof ex !== 'object') continue;
      for (const k of Object.keys(ex)) {
        try {
          const t = ex[k]?.getToken?.();
          if (typeof t === 'string' && t) { TOKEN = t; break scan; }
        } catch {}
      }
    }
  } catch {}

  // 2) fallback: catch the Authorization header of the client's next own API request
  if (!TOKEN) {
    const orig = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
      if (k.toLowerCase() === 'authorization' && v) TOKEN = v;
      return orig.call(this, k, v);
    };
    console.log('%cClick sang channel khác (hoặc mở 1 thread) để script bắt được auth...', 'font-size:14px;color:orange');
    for (let i = 0; !TOKEN && i < 120; i++) await sleep(500);
    XMLHttpRequest.prototype.setRequestHeader = orig;
  }
  if (!TOKEN) throw new Error('auth not found — click a channel within 60s after pasting');

  async function get(path) {
    for (;;) {
      const res = await fetch(API + path, { headers: { Authorization: TOKEN } });
      if (res.status === 429) {
        const { retry_after = 1 } = await res.json();
        console.warn(`429, waiting ${retry_after}s`);
        await sleep(retry_after * 1000 + 250);
        continue;
      }
      if (!res.ok) throw new Error(`${res.status} ${path}`);
      await sleep(350); // ponytail: fixed pacing; read X-RateLimit-* headers if a big run is too slow
      return res.json();
    }
  }

  const slim = (m) => ({
    id: m.id,
    at: m.timestamp,
    author: m.author.global_name || m.author.username,
    content: m.content,
    ...(m.attachments.length && { files: m.attachments.map((a) => a.url) }),
    ...(m.embeds.length && { embeds: m.embeds.map((e) => ({ url: e.url, title: e.title, description: e.description })) }),
  });

  async function messages(channelId) {
    const out = [];
    for (let before = ''; ; ) {
      const page = await get(`/channels/${channelId}/messages?limit=100${before && '&before=' + before}`);
      out.push(...page);
      if (page.length < 100) break;
      before = page.at(-1).id;
    }
    return out.reverse().map(slim).filter((m) => m.content || m.files || m.embeds); // drop system msgs
  }

  let ch = await get(`/channels/${CHANNEL_ID || location.pathname.split('/')[3]}`);
  if ([10, 11, 12].includes(ch.type)) ch = await get(`/channels/${ch.parent_id}`); // a thread is open → use its forum
  const forumId = ch.id;
  const tagName = Object.fromEntries((ch.available_tags || []).map((t) => [t.id, t.name]));
  const threads = new Map();

  try {
    const { threads: active } = await get(`/guilds/${ch.guild_id}/threads/active`);
    active.filter((t) => t.parent_id === forumId).forEach((t) => threads.set(t.id, t));
  } catch (e) {
    console.warn('active threads:', e.message);
  }
  for (const kind of ['public', 'private']) {
    try {
      for (let before = ''; ; ) {
        const r = await get(`/channels/${forumId}/threads/archived/${kind}?limit=100${before && '&before=' + encodeURIComponent(before)}`);
        r.threads.forEach((t) => threads.set(t.id, t));
        if (!r.has_more || !r.threads.length) break;
        before = r.threads.at(-1).thread_metadata.archive_timestamp;
      }
    } catch (e) {
      console.warn(`${kind} archived threads:`, e.message);
    }
  }
  // forum search: what the client itself uses to list forum posts (the endpoints above are bot-oriented)
  for (const archived of [false, true]) {
    try {
      for (let offset = 0; ; offset += 25) {
        const r = await get(`/channels/${forumId}/threads/search?archived=${archived}&sort_by=last_message_time&sort_order=desc&limit=25&offset=${offset}`);
        r.threads.forEach((t) => threads.set(t.id, t));
        if (!r.has_more || !r.threads.length) break;
      }
    } catch (e) {
      console.warn(`search archived=${archived}:`, e.message);
    }
  }
  console.log(`#${ch.name}: ${threads.size} threads found — compare with the count in the Discord UI`);
  if (!threads.size && ch.type !== 0) throw new Error('0 threads found — send the console warnings above');

  const data = { exportedAt: new Date().toISOString(), guildId: ch.guild_id, channel: { id: ch.id, name: ch.name, type: ch.type }, threads: [] };
  if (ch.type === 0) data.threads.push({ id: ch.id, name: `#${ch.name}`, tags: [], messages: await messages(ch.id) }); // text channel's own msgs

  let i = 0;
  for (const t of threads.values()) {
    const msgs = await messages(t.id);
    data.threads.push({ id: t.id, name: t.name, created: t.thread_metadata?.create_timestamp, tags: (t.applied_tags || []).map((id) => tagName[id] || id), messages: msgs });
    console.log(`[${++i}/${threads.size}] ${t.name}: ${msgs.length} msgs`);
  }

  window.qv = data; // fallback if the download is blocked: copy(JSON.stringify(qv))
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = `quote-vault-${ch.name}.json`;
  a.click();
  console.log(`done: ${data.threads.length} threads, ${data.threads.reduce((n, t) => n + t.messages.length, 0)} msgs`);
})();
