// Pure row-reuse helpers for the store: when a DB write does not change a row's
// content (only its server-owned `seq` changes), reuse the previous object so
// downstream memo/useMemo see a stable identity.
import { sameRow } from './sync-client';

/** Minimal row shape needed for identity reuse: an id. */
export type RowLike = { id: string };

function rowOf<T extends RowLike>(r: T): Record<string, unknown> {
  return r as unknown as Record<string, unknown>;
}

/**
 * Reuse rows of a table: prev is the previous array (or undefined), next is the
 * new array. Rows keep their previous object identity when sameRow(prev[i], next[i])
 * holds (sameRow ignores `seq`); otherwise the next row is used.
 * - prev undefined or a length mismatch → next (nothing to reuse).
 * - every element reused and the length/order is the same → prev (same array identity).
 */
export function reuseRows<T extends RowLike>(prev: T[] | undefined, next: T[]): T[] {
  if (!prev || prev.length !== next.length) return next;
  let allSame = true;
  for (let i = 0; i < prev.length; i++) {
    if (!sameRow(rowOf(prev[i]), rowOf(next[i]))) { allSame = false; break; }
  }
  if (allSame) return prev;
  const out: T[] = [];
  for (let i = 0; i < next.length; i++) {
    out.push(sameRow(rowOf(prev[i]), rowOf(next[i])) ? prev[i] : next[i]);
  }
  return out;
}

/**
 * Reuse a Map (people/tags) built from rows: next is the array of rows. When every
 * row is sameRow as the previous map's entry with the same id, keep the previous
 * map (same identity). Otherwise build a new map that reuses unchanged row objects.
 */
export function reuseMap<T extends RowLike>(prev: Map<string, T> | undefined, next: T[]): Map<string, T> {
  if (!prev || prev.size !== next.length) return new Map(next.map((r) => [r.id, r]));
  let allSame = true;
  for (const r of next) {
    const old = prev.get(r.id);
    if (!old || !sameRow(rowOf(old), rowOf(r))) { allSame = false; break; }
  }
  if (allSame) return prev;
  const out = new Map(next.map((r) => [r.id, r]));
  for (const r of next) {
    const old = prev.get(r.id);
    if (old && sameRow(rowOf(old), rowOf(r))) out.set(r.id, old);
  }
  return out;
}
