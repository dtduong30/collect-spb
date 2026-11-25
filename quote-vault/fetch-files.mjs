// Download attachments of an export (Discord CDN links expire ~24h) and point the JSON at local copies.
// Usage: node quote-vault/fetch-files.mjs quote-vault/data/<export>.json
import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2];
const dir = path.join(path.dirname(file), 'files');
fs.mkdirSync(dir, { recursive: true });
const data = JSON.parse(fs.readFileSync(file, 'utf8'));

for (const m of data.threads.flatMap((t) => t.messages)) {
  if (!m.files) continue;
  m.files = await Promise.all(m.files.map(async (url, i) => {
    if (!url.startsWith('http')) return url; // already local
    const name = `${m.id}-${i}${path.extname(new URL(url).pathname)}`;
    const res = await fetch(url);
    if (!res.ok) { console.warn(`${res.status} ${name} (link expired? re-export)`); return url; }
    fs.writeFileSync(path.join(dir, name), Buffer.from(await res.arrayBuffer()));
    return `files/${name}`;
  }));
}
fs.writeFileSync(file, JSON.stringify(data, null, 1));
console.log('done');
