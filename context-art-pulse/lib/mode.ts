// PIN-only local gate: unlocked state in memory, mirrored to sessionStorage so a reload in the same tab (iOS reopening
// the PWA, an update reload) keeps it until the idle deadline; closing the tab drops it. PIN hash in Dexie meta.
// It is a privacy curtain, not encryption: the data is on this device either way.
import { useSyncExternalStore } from 'react';
import { db } from './local';
import type { Item } from './types';

/** What an unlocked session shows: everything, only items without 🔒, or only 🔒 items. Locked always means 'public'. */
export type Scope = 'all' | 'public' | 'private';
export type ModeState = { unlocked: boolean; scope: Scope };
const IDLE_MS = 5 * 60_000;
let state: ModeState = { unlocked: false, scope: 'all' };
const subs = new Set<() => void>();
let last = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const KEY = 'ap-unlock';
const session = (): Storage | null => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };
function save() {
  try {
    if (state.unlocked) session()?.setItem(KEY, JSON.stringify({ until: last + IDLE_MS, scope: state.scope }));
    else session()?.removeItem(KEY);
  } catch { /* blocked storage: memory only */ }
}
/** Picks up an unlock saved by this tab before a reload, if its idle deadline has not passed. */
export function restoreSession() {
  try {
    const v = JSON.parse(session()?.getItem(KEY) ?? 'null') as { until?: number; scope?: Scope } | null;
    if (!v || typeof v.until !== 'number' || v.until <= Date.now()) { session()?.removeItem(KEY); return; }
    last = v.until - IDLE_MS;
    set({ unlocked: true, scope: v.scope === 'public' || v.scope === 'private' ? v.scope : 'all' });
    clearTimeout(timer);
    timer = setTimeout(lock, v.until - Date.now());
  } catch { /* corrupt or blocked: stay locked */ }
}

function set(next: ModeState) {
  if (next.unlocked === state.unlocked && next.scope === state.scope) return;
  state = next;
  save();
  subs.forEach((f) => f());
}
export const getSnapshot = () => state;
export const subscribe = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
/** Re-renders on lock, unlock and scope changes; put the result in memo deps that use `visible`. */
export const useMode = () => useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
export function setScope(scope: Scope) { if (state.unlocked) set({ ...state, scope }); }

export function lock() {
  clearTimeout(timer);
  set({ unlocked: false, scope: 'all' });
}
/** Resets the idle timer; runs only while unlocked. */
export function touch() {
  clearTimeout(timer);
  if (!state.unlocked) return;
  if (Date.now() - last > IDLE_MS) return lock(); // timers don't run while a PWA is suspended
  last = Date.now();
  save();
  timer = setTimeout(lock, IDLE_MS);
}
/** Call on visibilitychange/focus. */
export function checkIdle() { if (state.unlocked && Date.now() - last > IDLE_MS) lock(); }
function unlock() { last = Date.now(); set({ unlocked: true, scope: 'all' }); touch(); }
// Changing the gate needs either no PIN yet or an unlocked session.
async function mayChangeGate() { return state.unlocked || !(await db.meta.get('pin')); }
export async function hasPin(): Promise<boolean> { return !!(await db.meta.get('pin')); }

const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
async function hash(pin: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: 150_000 }, key, 256));
}

export async function setPin(pin: string) {
  if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN must be 4-6 digits');
  if (!(await mayChangeGate())) throw new Error('unlock first');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  await db.meta.put({ key: 'pin', value: { salt: hex(salt), hash: await hash(pin, salt) } });
}

/** Quên PIN: the server checks the app password, then this device's PIN is dropped so a new one can be set. */
export async function forgetPin(password: string): Promise<'ok' | 'wrong' | 'limit' | 'error'> {
  const res = await fetch('/api/repin', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }),
  }).catch(() => null);
  if (res?.status === 403) return 'wrong';
  if (res?.status === 429) return 'limit';
  if (!res?.ok) return 'error';
  await db.meta.delete('pin');
  return 'ok';
}

export async function unlockWithPin(pin: string): Promise<boolean> {
  const rec = (await db.meta.get('pin'))?.value as { salt: string; hash: string } | undefined;
  if (!rec) return false;
  const h = await hash(pin, Uint8Array.from(rec.salt.match(/../g)!, (x) => parseInt(x, 16)));
  let diff = h.length ^ rec.hash.length;
  for (let i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ (rec.hash.charCodeAt(i) || 0);
  if (diff) return false;
  unlock();
  return true;
}

export const visible = (it: Item) =>
  !it.deletedAt && (state.unlocked ? state.scope === 'all' || (state.scope === 'private') === it.private : !it.private);

if (typeof window !== 'undefined') restoreSession();
