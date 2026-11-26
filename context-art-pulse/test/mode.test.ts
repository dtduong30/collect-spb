import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/local';
import { checkIdle, getSnapshot, lock, setPin, subscribe, touch, unlockWithPin, unlockWithPlatformAuth, visible, visiblePeople, visibleSites, openVault } from '../lib/mode';

const it_ = (id: string, o: Record<string, unknown> = {}) => ({ id, people: [], siteId: null, nsfw: false, secret: false, deletedAt: null, ...o }) as any;

beforeEach(async () => { await db.meta.clear(); lock(); await setPin('1234'); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
afterEach(() => vi.useRealTimers());

describe('mode', () => {
  it('starts sfw; wrong PIN stays locked; right PIN unlocks', async () => {
    expect(getSnapshot().mode).toBe('sfw');
    expect(await unlockWithPin('9999')).toBe(false);
    expect(getSnapshot().mode).toBe('sfw');
    expect(await unlockWithPin('1234')).toBe(true);
    expect(getSnapshot().mode).toBe('adult');
  });
  it('rejects bad PIN formats', async () => {
    for (const p of ['123', '1234567', 'abcd']) await expect(setPin(p)).rejects.toThrow();
  });
  it('5 min idle locks; touch resets', async () => {
    await unlockWithPin('1234'); openVault();
    vi.advanceTimersByTime(4 * 60_000); touch();
    vi.advanceTimersByTime(4 * 60_000);
    expect(getSnapshot().mode).toBe('adult');
    vi.advanceTimersByTime(60_000);
    expect(getSnapshot()).toMatchObject({ mode: 'sfw', vaultOpen: false });
  });
  it('vault opens only in adult', async () => {
    openVault(); expect(getSnapshot().vaultOpen).toBe(false);
    await unlockWithPin('1234'); openVault(); expect(getSnapshot().vaultOpen).toBe(true);
  });
  it('visible rules', async () => {
    const n = it_('n', { nsfw: true }), s = it_('s', { secret: true });
    expect([visible(it_('a')), visible(n), visible(s), visible(it_('d', { deletedAt: 'x' }))]).toEqual([true, false, false, false]);
    await unlockWithPin('1234');
    expect([visible(n), visible(s)]).toEqual([true, false]);
    openVault(); expect(visible(s)).toBe(true);
  });
  it('people/sites with only hidden items disappear; merged/deleted dropped', () => {
    const items = [it_('1', { nsfw: true, people: ['p1'], siteId: 's1' }), it_('2', { people: ['p2'], siteId: 's2' })];
    const people = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }, { id: 'p2', mergedInto: 'x' }] as any;
    expect(visiblePeople(people.slice(0, 3), items).map((p) => p.id)).toEqual(['p2']);
    expect(visiblePeople([people[3]], items)).toEqual([]);
    expect(visibleSites([{ id: 's1' }, { id: 's2' }, { id: 's2', deletedAt: 'x' }] as any, items).map((s) => s.id)).toEqual(['s2']);
  });
  it('lock closes nsfw detail', async () => {
    await unlockWithPin('1234');
    const selected = it_('n', { nsfw: true }); let open = true;
    subscribe(() => { if (!visible(selected)) open = false; });
    lock();
    expect(open).toBe(false);
  });
  it('snapshot identity changes only on change; unsubscribe works', async () => {
    const a = getSnapshot(); lock(); expect(getSnapshot()).toBe(a);
    const fn = vi.fn(); const off = subscribe(fn); off();
    await unlockWithPin('1234'); expect(fn).not.toHaveBeenCalled(); expect(getSnapshot()).not.toBe(a);
  });
  it('platform auth false without navigator.credentials', async () => {
    expect(await unlockWithPlatformAuth()).toBe(false);
  });
  it('setPin while sfw with a PIN set is rejected; old PIN still works', async () => {
    await expect(setPin('0000')).rejects.toThrow();
    expect(await unlockWithPin('0000')).toBe(false);
    expect(await unlockWithPin('1234')).toBe(true);
    await setPin('5678'); lock();
    expect(await unlockWithPin('5678')).toBe(true);
  });
  it('platform enrolment refused in sfw when PIN exists', async () => {
    const create = vi.fn();
    vi.stubGlobal('navigator', { credentials: { create, get: vi.fn() } });
    expect(await unlockWithPlatformAuth()).toBe(false);
    expect(create).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it('suspended timers: touch / checkIdle lock after 6 min wall clock', async () => {
    await unlockWithPin('1234');
    vi.setSystemTime(Date.now() + 6 * 60_000);
    touch();
    expect(getSnapshot().mode).toBe('sfw');
    await unlockWithPin('1234');
    vi.setSystemTime(Date.now() + 6 * 60_000);
    checkIdle();
    expect(getSnapshot().mode).toBe('sfw');
  });
});
