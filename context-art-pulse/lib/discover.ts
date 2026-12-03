import type { Item } from './types';
import type { Store } from './views';
import { titleOf } from './views';
import { localDay } from './stats';

export { localDay };

/** FNV-1a 32-bit hash of a string. */
function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Mulberry32 PRNG seeded from a 32-bit integer. */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Weight = min(3, 1 + monthsSinceAdded / 12), monthsSinceAdded = max(0, (now - Date.parse(addedAt)) / (30.44 days)).
 *  Never returns `avoid` when another item exists (same rule as pickRandom). Empty → undefined.
 *  rnd() in [0,1) picks by cumulative weight, in array order. */
export function weightedPick<T extends Pick<Item, 'addedAt'>>(
  arr: T[],
  avoid?: T,
  now?: number,
  rnd?: () => number
): T | undefined {
  if (arr.length === 0) return undefined;
  const random = rnd ?? Math.random;
  const nowMs = now ?? Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;
  const MONTH_MS = 30.44 * DAY_MS;

  // Compute weights
  const weights: number[] = [];
  for (const item of arr) {
    const addedMs = Date.parse(item.addedAt);
    const monthsSinceAdded = Math.max(0, (nowMs - addedMs) / MONTH_MS);
    const weight = Math.min(3, 1 + monthsSinceAdded / 12);
    weights.push(weight);
  }

  // Filter out avoid if possible
  let candidates = arr;
  let candidateWeights = weights;
  if (avoid !== undefined) {
    const filtered = arr.filter((x) => x !== avoid);
    if (filtered.length > 0) {
      candidates = filtered;
      candidateWeights = weights.filter((_, i) => arr[i] !== avoid);
    }
  }

  // Cumulative weights
  const cumWeights: number[] = [];
  let sum = 0;
  for (const w of candidateWeights) {
    sum += w;
    cumWeights.push(sum);
  }

  const r = random() * sum;
  let idx = 0;
  while (idx < cumWeights.length && cumWeights[idx] < r) idx++;
  if (idx >= candidates.length) idx = candidates.length - 1;
  return candidates[idx];
}

export type Memory = { item: Item; year: number; what: 'watch' | 'add' };

/** today = 'YYYY-MM-DD'. Watches: non-deleted logs whose watchedOn has the same MM-DD and an earlier year, item exists, not deleted, vis(item).
 *  Adds: items (any kind) not deleted, vis(item), localDay(addedAt) same MM-DD and earlier year.
 *  One entry per (item, year, what). Sort year desc, then watch before add, then title. At most 10. */
export function onThisDay(s: Store, vis: (it: Item) => boolean, today: string): Memory[] {
  const [, todayMM, todayDD] = today.split('-');
  const todayMonthDay = `${todayMM}-${todayDD}`;
  const todayYear = Number(today.slice(0, 4));
  const memories: Memory[] = [];
  const seen = new Set<string>();

  // Watches from logs
  for (const log of s.logs) {
    if (log.deletedAt || log.watchedOn.slice(5, 10) !== todayMonthDay) continue;
    const logYear = Number(log.watchedOn.slice(0, 4));
    if (logYear >= todayYear) continue;
    const item = s.items.find((i) => i.id === log.itemId);
    if (!item || item.deletedAt || !vis(item)) continue;
    const key = `${item.id}-${logYear}-watch`;
    if (seen.has(key)) continue;
    seen.add(key);
    memories.push({ item, year: logYear, what: 'watch' });
  }

  // Items added on this day in earlier years
  for (const item of s.items) {
    if (item.deletedAt || !vis(item)) continue;
    const addedDay = localDay(item.addedAt);
    const [addedYearStr, addedMM, addedDD] = addedDay.split('-');
    const addedYear = Number(addedYearStr);
    if (`${addedMM}-${addedDD}` !== todayMonthDay) continue;
    if (addedYear >= todayYear) continue;
    const key = `${item.id}-${addedYear}-add`;
    if (seen.has(key)) continue;
    seen.add(key);
    memories.push({ item, year: addedYear, what: 'add' });
  }

  // Sort: year desc, then watch before add, then title
  memories.sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    if (a.what !== b.what) return a.what === 'watch' ? -1 : 1;
    return titleOf(a.item).localeCompare(titleOf(b.item));
  });

  return memories.slice(0, 10);
}

/** Watch items with status 'later', not archived, not deleted, vis(item), added more than 365 days before `today`.
 *  Return n (default 3) chosen by a deterministic shuffle seeded by the `today` string (same day → same picks; different day usually different). */
export function staleLater(s: Store, vis: (it: Item) => boolean, today: string, n = 3): Item[] {
  const todayMs = Date.parse(today + 'T00:00:00');
  const candidates: Item[] = [];
  for (const item of s.items) {
    if (item.deletedAt || item.archived || !vis(item)) continue;
    if (item.kind !== 'watch') continue;
    if (item.status !== 'later') continue;
    const addedMs = Date.parse(item.addedAt);
    if (todayMs - addedMs <= 365 * 24 * 60 * 60 * 1000) continue;
    candidates.push(item);
  }

  if (candidates.length === 0) return [];

  // Deterministic shuffle seeded by today string
  const seed = fnv1a(today);
  const rnd = mulberry32(seed);
  // Fisher-Yates shuffle
  const shuffled = [...candidates];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return shuffled.slice(0, n);
}