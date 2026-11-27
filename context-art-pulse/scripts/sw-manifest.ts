// Postbuild: write public/sw-manifest.js (build id + every built static file) for public/sw.js to precache.
// next start reads public/ when it starts, so a file written after `next build` is served.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const id = readFileSync('.next/BUILD_ID', 'utf8').trim();
const root = '.next/static';
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile())
  .map((d) => '/_next/static/' + relative(root, join(d.parentPath, d.name)).split('\\').join('/'));
writeFileSync('public/sw-manifest.js', `self.SW = ${JSON.stringify({ id, files })};\n`);
console.log(`sw-manifest: ${files.length} files, build ${id}`);
