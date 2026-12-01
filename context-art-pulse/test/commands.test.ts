import { describe, expect, it, vi } from 'vitest';
import { matchCommands, available, postLinkChecks, exportJson, type Command } from '../lib/commands';
import { db } from '../lib/local';

const sampleCmds: Command[] = [
  { id: 'private', label: '🔒', terms: ['an', 'khoa', 'rieng'], needs: 'none', run: () => {} },
  { id: 'watched', label: 'Đã xem', terms: ['da xem', 'xem'], needs: 'selection', run: () => {} },
  { id: 'add', label: 'Thêm', terms: ['them', 'add'], needs: 'none', run: () => {} },
  { id: 'kind', label: 'Đổi loại', terms: ['doi loai', 'kind'], needs: 'selection', run: () => {} },
];

describe('matchCommands', () => {
  it('matchCommands("an") includes private', () => {
    const result = matchCommands(sampleCmds, 'an');
    const ids = result.map((c) => c.id);
    expect(ids).toContain('private');
  });

  it('matchCommands("da xem") includes watched', () => {
    const result = matchCommands(sampleCmds, 'da xem');
    const ids = result.map((c) => c.id);
    expect(ids).toContain('watched');
  });

  it('empty query returns all commands', () => {
    const result = matchCommands(sampleCmds, '');
    expect(result.length).toBe(sampleCmds.length);
  });
});

describe('available', () => {
  it('drops selection-needs commands when ids is empty', () => {
    const result = available(sampleCmds, []);
    const ids = result.map((c) => c.id);
    expect(ids).not.toContain('watched');
    expect(ids).not.toContain('later');
    expect(ids).not.toContain('kind');
    expect(ids).not.toContain('tag');
    expect(ids).not.toContain('links');
  });

  it('keeps all commands when ids is not empty', () => {
    const result = available(sampleCmds, ['some-id']);
    expect(result.length).toBe(sampleCmds.length);
  });
});

describe('postLinkChecks', () => {
  it('posts chunks of 20 and calls onProgress', async () => {
    const progress: number[] = [];
    const fetcher = vi.fn(async () => new Response('ok'));
    await postLinkChecks(['a', 'b', 'c'], (done, total) => progress.push(done / total), fetcher as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(progress).toEqual([1]);
  });

  it('handles empty ids gracefully', async () => {
    const progress: number[] = [];
    await postLinkChecks([], (done, total) => progress.push(done / total));
    expect(progress).toEqual([]);
  });
});

describe('exportJson', () => {
  it('serializes five tables into JSON string', () => {
    const result = exportJson({
      items: [{ id: 'i1', kind: 'watch', title: 'test' }] as any,
      logs: [],
      people: new Map(),
      tags: new Map(),
      filters: [],
    });
    const parsed = JSON.parse(result);
    expect(parsed.items).toBeDefined();
    expect(Array.isArray(parsed.items)).toBe(true);
    expect(parsed.watch_logs).toBeDefined();
    expect(parsed.people).toBeDefined();
    expect(parsed.tags).toBeDefined();
    expect(parsed.saved_filters).toBeDefined();
  });
});