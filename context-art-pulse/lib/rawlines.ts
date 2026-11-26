// TS port of docs/superpowers/specs/art-pulse-prototype/extract.py: raw dumps → RawLine[].
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RawLine } from './parse';

type Msg = { ts: string; content: string | null };
type Thread = { id: string; name: string; appliedTags: string[]; messages: Msg[] };
type Channel = { id: string; name: string; type: number; nsfw: boolean; messages: Msg[]; threads: Thread[]; availableTags?: { id: string; name: string }[] };

const FILM = new Set(['⭐phim-việt-đỉnk-kout', '🍿blockbuster-boulevard']);
const lines = (s: string | null) => (s || '').split('\n').map((l) => l.trim()).filter(Boolean);

export function readRaw(dir: string): RawLine[] {
  const out: RawLine[] = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.txt')).sort()) {
    const src = f.slice(0, -4);
    let grp = 'main';
    for (const raw of readFileSync(join(dir, f), 'utf8').split('\n')) {
      const l = raw.trim();
      const m = l.match(/===== TAB: (.*?)\s*=*$/);
      if (m) { grp = m[1].trim(); continue; }
      if (!l || /^=+$/.test(l) || l.endsWith('=====')) continue;
      out.push({ src, grp, nsfw: null, tags: [], t: l });
    }
  }
  const json = join(dir, 'discord-cinematic-realm.json');
  if (!existsSync(json)) return out;
  const d: { channels: Channel[] } = JSON.parse(readFileSync(json, 'utf8'));
  for (const c of d.channels) {
    const tagmap = new Map((c.availableTags || []).map((t) => [t.id, t.name]));
    for (const m of c.messages) for (const t of lines(m.content)) out.push({ src: 'discord', ch: c.name, grp: c.name, nsfw: c.nsfw, tags: [], t, ts: m.ts });
    for (const th of c.threads) {
      const tags = th.appliedTags.map((x) => tagmap.get(x) || '');
      if (c.type === 15 && FILM.has(c.name)) {
        out.push({ src: 'discord', ch: c.name, grp: c.name, nsfw: false, tags, t: th.name, film: true, ts: th.messages[0]?.ts,
          notes: th.messages.flatMap((m) => lines(m.content)), threadId: th.id, channelId: c.id });
        continue;
      }
      const perfThread = c.name === 'pỏn-corn';
      for (const m of th.messages) for (const t of lines(m.content))
        out.push({ src: 'discord', ch: c.name, grp: th.name, nsfw: c.nsfw, tags, t, ts: m.ts, perfThread, ...(perfThread && { threadId: th.id }) });
    }
  }
  return out;
}
