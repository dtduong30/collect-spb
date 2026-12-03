import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/local';
import { checkIdle, forgetPin, getSnapshot, hasPin, lock, setPin, setScope, subscribe, touch, unlockWithPin, visible } from '../lib/mode';
import type { Item } from '../lib/types';

const base = { updatedAt: '', deletedAt: null, seq: 0 };
const it_ = (o: Partial<Item> = {}): Item => ({
  ...base, id: 'i1', kind: 'watch', title: 't', url: null, urlCanon: null, private: false, tags: [],
  people: [], note: '', archived: false, sources: [], addedAt: '2026-01-01T00:00:00Z', format: null,
  code: null, status: null, rating: null, keyword: null, linkState: null, linkCheckedAt: null,
  linkFailCount: 0, fetchedTitle: null, review: false, ...o,
});

beforeEach(async () => {
  await db.meta.clear();
  lock();
  await setPin('1234');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => vi.useRealTimers());

describe('mode', () => {
  it('scope: unlocked shows all, Thường only public, 🔒 only private; locking resets it', async () => {
    const pub = it_(), priv = it_({ private: true });
    setScope('private'); // ignored while locked
    expect([visible(pub), visible(priv)]).toEqual([true, false]);
    await unlockWithPin('1234');
    expect(getSnapshot().scope).toBe('all');
    expect([visible(pub), visible(priv)]).toEqual([true, true]);
    setScope('public');
    expect([visible(pub), visible(priv)]).toEqual([true, false]);
    setScope('private');
    expect([visible(pub), visible(priv)]).toEqual([false, true]);
    expect(visible(it_({ private: true, deletedAt: 'x' }))).toBe(false);
    lock();
    expect(getSnapshot().scope).toBe('all');
    expect([visible(pub), visible(priv)]).toEqual([true, false]);
  });
  it('changing scope notifies subscribers', async () => {
    await unlockWithPin('1234');
    let calls = 0;
    const off = subscribe(() => calls++);
    setScope('private'); setScope('private');
    expect(calls).toBe(1);
    off();
  });

  it('starts locked; wrong PIN stays locked; right PIN unlocks', async () => {
    expect(getSnapshot().unlocked).toBe(false);
    expect(await unlockWithPin('9999')).toBe(false);
    expect(getSnapshot().unlocked).toBe(false);
    expect(await unlockWithPin('1234')).toBe(true);
    expect(getSnapshot().unlocked).toBe(true);
  });
  it('unlocking notifies subscribers (the UI re-renders)', async () => {
    let calls = 0;
    const off = subscribe(() => calls++);
    expect(await unlockWithPin('1234')).toBe(true);
    expect(calls).toBe(1);
    expect(getSnapshot().unlocked).toBe(true);
    off();
  });

  it('rejects bad PIN formats', async () => {
    for (const p of ['123', '1234567', 'abcd']) await expect(setPin(p)).rejects.toThrow();
  });
  it('no unlockWithPlatformAuth export (PIN only)', async () => {
    const mode = await import('../lib/mode');
    expect('unlockWithPlatformAuth' in mode).toBe(false);
  });
  it('5 min idle locks; touch resets', async () => {
    await unlockWithPin('1234');
    vi.advanceTimersByTime(4 * 60_000); touch();
    vi.advanceTimersByTime(4 * 60_000);
    expect(getSnapshot().unlocked).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(getSnapshot().unlocked).toBe(false);
  });
  it('visible rules: private hidden while locked, shown when unlocked', async () => {
    expect(visible(it_())).toBe(true);
    expect(visible(it_({ private: true }))).toBe(false);
    expect(visible(it_({ deletedAt: 'x' }))).toBe(false);
    await unlockWithPin('1234');
    expect(visible(it_({ private: true }))).toBe(true);
  });
  it('snapshot identity changes only on change; unsubscribe works', async () => {
    const a = getSnapshot(); lock(); expect(getSnapshot()).toBe(a);
    const fn = vi.fn(); const off = subscribe(fn); off();
    await unlockWithPin('1234'); expect(fn).not.toHaveBeenCalled(); expect(getSnapshot()).not.toBe(a);
  });
  it('setPin while locked with a PIN set is rejected; old PIN still works', async () => {
    await expect(setPin('0000')).rejects.toThrow();
    expect(await unlockWithPin('0000')).toBe(false);
    expect(await unlockWithPin('1234')).toBe(true);
    await setPin('5678'); lock();
    expect(await unlockWithPin('5678')).toBe(true);
  });
  it('suspended timers: touch / checkIdle lock after 6 min wall clock', async () => {
    await unlockWithPin('1234');
    vi.setSystemTime(Date.now() + 6 * 60_000);
    touch();
    expect(getSnapshot().unlocked).toBe(false);
    await unlockWithPin('1234');
    vi.setSystemTime(Date.now() + 6 * 60_000);
    checkIdle();
    expect(getSnapshot().unlocked).toBe(false);
  });
  it('hasPin reports whether a PIN is stored', async () => {
    expect(await hasPin()).toBe(true);
    // Clear meta and check
    await db.meta.clear();
    expect(await hasPin()).toBe(false);
  });

  it('forgetPin: right password drops the PIN so a new one can be set; wrong, limited or offline keeps it', async () => {
    const answer = (status: number) => vi.fn(async () => new Response('{}', { status }));
    vi.stubGlobal('fetch', answer(403));
    expect(await forgetPin('x')).toBe('wrong');
    vi.stubGlobal('fetch', answer(429));
    expect(await forgetPin('x')).toBe('limit');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await forgetPin('x')).toBe('error');
    expect(await hasPin()).toBe(true);
    const f = answer(200);
    vi.stubGlobal('fetch', f);
    expect(await forgetPin('pw')).toBe('ok');
    expect(f).toHaveBeenCalledWith('/api/repin', expect.objectContaining({ method: 'POST', body: JSON.stringify({ password: 'pw' }) }));
    expect(await hasPin()).toBe(false);
    await setPin('9999'); // no PIN now, so the gate may change while locked
    expect(await unlockWithPin('9999')).toBe(true);
    vi.unstubAllGlobals();
  });
});
