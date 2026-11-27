// Client-safe name helpers (no node:crypto): ids, trigram similarity, merge suggestions. build.ts re-exports them.
import { key } from './fold';

export const personId = (name: string) => 'p_' + key(name);
export const tagId = (name: string) => 't_' + key(name);
export const siteId = (k: string) => 's_' + k;
export const collectionId = (name: string) => 'c_' + key(name);

type Mergeable = { id: string; mergedInto: string | null; deletedAt: string | null };
/** Follows mergedInto (A→B→C) to the live end; undefined when the end is deleted, missing, or the chain loops/exceeds 10 hops.
 *  `get` reads a Map (sync) or Dexie (async). */
export async function resolve<T extends Mergeable>(get: (id: string) => T | undefined | Promise<T | undefined>, id: string): Promise<T | undefined> {
  for (let hop = 0; hop < 10; hop++) {
    const r = await get(id);
    if (!r?.mergedInto) return r && !r.deletedAt ? r : undefined;
    id = r.mergedInto;
  }
  return undefined;
}

const trigrams = (s: string) => { const x = '  ' + key(s) + ' '; const g = new Set<string>(); for (let i = 0; i < x.length - 2; i++) g.add(x.slice(i, i + 3)); return g; };
/** Trigram Dice similarity on folded keys. */
export function similar(a: string, b: string): number {
  const A = trigrams(a), B = trigrams(b);
  let n = 0;
  for (const g of A) if (B.has(g)) n++;
  return (2 * n) / (A.size + B.size);
}

export type Suggestion = { kind: 'person' | 'tag'; a: string; b: string; score: number };
/** Merge candidates: pairs with trigram similarity ≥ 0.72; a name containing the other is a combo, not a typo. */
export function suggestPairs(kind: Suggestion['kind'], rows: { id: string; name: string }[]): Suggestion[] {
  const out: Suggestion[] = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const A = key(rows[i].name), B = key(rows[j].name);
    if (A.includes(B) || B.includes(A)) continue; // "đít to" ⊂ "đít to vú to" is a combo, not a typo
    const score = similar(rows[i].name, rows[j].name);
    if (score >= 0.72) out.push({ kind, a: rows[i].id, b: rows[j].id, score });
  }
  return out;
}
