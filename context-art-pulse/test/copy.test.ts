// Copy audit (spec §6.4, AC 3 + 13): no attention-drawing words for private content, no long placeholders.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(import.meta.dirname, '..', 'components');
const files = readdirSync(dir).filter((f) => f.endsWith('.tsx'));
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); // comments are not UI
// JSX text between tags, and string literals ('…', "…", `…`)
const jsxText = (src: string) => [...src.matchAll(/>([^<>{}]+)</g)].map((m) => m[1].trim()).filter(Boolean);
const literals = (src: string) => [...src.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`/g)].map((m) => (m[1] ?? m[2] ?? m[3]).trim()).filter(Boolean);
const WORDS = /18\+|nsfw|adult|người lớn|riêng tư/i;

describe('copy audit', () => {
  it('scans the UI components', () => expect(files.length).toBeGreaterThan(10));

  it.each(files)('%s never names private content', (f) => {
    const src = strip(readFileSync(join(dir, f), 'utf8'));
    // visible text may not even say "18"; string literals (attribute values, sizes) only fail on the words
    const bad = [...jsxText(src).filter((t) => /\b18\b/.test(t) || WORDS.test(t)), ...literals(src).filter((t) => WORDS.test(t))];
    expect(bad).toEqual([]);
  });

  it.each(files)('%s placeholders are at most 3 words', (f) => {
    const src = strip(readFileSync(join(dir, f), 'utf8'));
    const long = [...src.matchAll(/placeholder=["'{`]+([^"'`}]*)/g)].map((m) => m[1]).filter((p) => p.trim().split(/\s+/).length > 3);
    expect(long).toEqual([]);
  });
});
