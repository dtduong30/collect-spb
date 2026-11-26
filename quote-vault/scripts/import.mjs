// One-time import: Discord forum export + reviewed mapping -> SQL for `wrangler d1 execute --file`.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseMessage } from '../src/parse.js';

// One statement per line: newlines inside strings become char(10), so splitting on "\n" is safe.
const q = (s) => `'${String(s).replace(/'/g, "''").replace(/\r/g, "' || char(13) || '").replace(/\n/g, "' || char(10) || '")}'`;

export function toSql(exportData, mapping) {
  const target = (t) => {
    const m = mapping[t.name];
    if (m === undefined) throw new Error(`No mapping entry for thread: ${t.name}`);
    return m === 'keep' ? t.name : m === 'drop' ? 'Inbox' : m.to;
  };
  const out = [];
  const targets = exportData.threads.map((t) => [t, target(t)]);
  for (const name of new Set(targets.map(([, n]) => n))) out.push(`INSERT OR IGNORE INTO collections(name) VALUES (${q(name)});`);
  const coll = (n) => `(SELECT id FROM collections WHERE name = ${q(n)})`;
  for (const [t, name] of targets) {
    const last = t.messages.at(-1)?.id ?? '0';
    out.push(`INSERT INTO threads(thread_id, name, collection_id, cursor) VALUES (${q(t.id)}, ${q(t.name)}, ${coll(name)}, ${q(last)});`);
    if (mapping[t.name] === 'drop') continue;
    for (const m of t.messages) {
      const { text, tags } = parseMessage(m.content ?? '');
      if (!text) continue;
      out.push(`INSERT INTO quotes(id, collection_id, text, tags, author, source_at, channel_id, reacted) VALUES (${q(m.id)}, ${coll(name)}, ${q(text)}, ${q(JSON.stringify(tags))}, ${q(m.author ?? '')}, ${q(m.at)}, ${q(t.id)}, 0);`);
    }
  }
  return out.join('\n') + '\n';
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, exportPath, mapPath] = process.argv.slice(2);
  const data = JSON.parse(readFileSync(exportPath, 'utf8'));
  if (cmd === 'init') {
    writeFileSync(mapPath, JSON.stringify(Object.fromEntries(data.threads.map((t) => [t.name, 'keep'])), null, 2) + '\n');
  } else if (cmd === 'sql') {
    try {
      process.stdout.write(toSql(data, JSON.parse(readFileSync(mapPath, 'utf8'))));
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  } else {
    console.error('usage: import.mjs init|sql <export.json> <mapping.json>');
    process.exit(1);
  }
}
