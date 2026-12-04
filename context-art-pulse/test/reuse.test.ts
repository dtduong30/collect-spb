import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { reuseRows } from '../lib/reuse';

const base = { id: 'x', updatedAt: '2026-01-01T00:00:00Z', deletedAt: null, seq: 1 };
const row = (id: string, over: Record<string, unknown> = {}) =>
  ({ ...base, id, ...over }) as any;

describe('reuseRows', () => {
  it('keeps unchanged row identity and array identity when nothing changed', () => {
    const prev = [row('a', { title: 'A' }), row('b', { title: 'B' })];
    const next = [...prev];
    const out = reuseRows(prev, next);
    expect(out).toBe(prev);
    expect(out[0]).toBe(prev[0]);
    expect(out[1]).toBe(prev[1]);
  });

  it('keeps identity when only seq changed (sameRow ignores seq)', () => {
    const prev = [row('a', { title: 'A', seq: 1 })];
    const next = [row('a', { title: 'A', seq: 99 })];
    const out = reuseRows(prev, next);
    expect(out).toBe(prev);
    expect(out[0]).toBe(prev[0]);
  });

  it('replaces a changed row with a new object', () => {
    const prev = [row('a', { title: 'A' }), row('b', { title: 'B' })];
    const next = [row('a', { title: 'A2' }), row('b', { title: 'B' })];
    const out = reuseRows(prev, next);
    expect(out).not.toBe(prev);
    expect(out[0]).toBe(next[0]);
    expect(out[1]).toBe(prev[1]);
  });

  it('handles removed/added rows by returning next when length differs', () => {
    const prev = [row('a', { title: 'A' }), row('b', { title: 'B' })];
    const next = [row('a', { title: 'A' }), row('c', { title: 'C' }), row('d', { title: 'D' })];
    const out = reuseRows(prev, next);
    expect(out).toBe(next);
  });

  it('keeps unchanged element identity when one element differs at same length', () => {
    const prev = [row('a', { title: 'A' }), row('b', { title: 'B' })];
    const next = [row('a', { title: 'A' }), row('c', { title: 'C' })];
    const out = reuseRows(prev, next);
    expect(out).not.toBe(prev);
    expect(out).not.toBe(next);
    expect(out[0]).toBe(prev[0]); // unchanged reused
    expect(out[1]).toBe(next[1]); // new element
  });

  it('returns next when prev is undefined', () => {
    const next = [row('a', { title: 'A' })];
    expect(reuseRows(undefined, next)).toBe(next);
  });

  it('handles empty arrays', () => {
    expect(reuseRows([], [])).toBeInstanceOf(Array);
    expect(reuseRows([], [row('a', { title: 'A' })])).toBeInstanceOf(Array);
    expect(reuseRows([row('a', { title: 'A' })], [])).toBeInstanceOf(Array);
  });
});
