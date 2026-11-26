// SFW default + 18+ lock. In-memory only: a reload is always sfw. PIN/credential live in Dexie meta (local gate, not encryption).
import { db } from './local';
import type { Item, Person, Site } from './types';

export type ModeState = { mode: 'sfw' | 'adult'; vaultOpen: boolean };
const IDLE_MS = 5 * 60_000;
let state: ModeState = { mode: 'sfw', vaultOpen: false };
const subs = new Set<() => void>();
let last = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function set(next: ModeState) {
  if (next.mode === state.mode && next.vaultOpen === state.vaultOpen) return;
  state = next;
  subs.forEach((f) => f());
}
export const getSnapshot = () => state;
export const subscribe = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; };

export function lock() {
  clearTimeout(timer);
  set({ mode: 'sfw', vaultOpen: false });
}
/** Resets the idle timer; runs only while adult. */
export function touch() {
  clearTimeout(timer);
  if (state.mode !== 'adult') return;
  if (Date.now() - last > IDLE_MS) return lock(); // timers don't run while a PWA is suspended
  last = Date.now();
  timer = setTimeout(lock, IDLE_MS);
}
/** Call on visibilitychange/focus. */
export function checkIdle() { if (state.mode === 'adult' && Date.now() - last > IDLE_MS) lock(); }
function unlock() { set({ mode: 'adult', vaultOpen: false }); last = Date.now(); touch(); }
// Changing the gate needs either no PIN yet or an unlocked session.
async function mayChangeGate() { return state.mode === 'adult' || !(await db.meta.get('pin')); }
export function openVault() { if (state.mode === 'adult') { set({ ...state, vaultOpen: true }); touch(); } }
export const closeVault = () => set({ ...state, vaultOpen: false });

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

/** WebAuthn platform authenticator; a local gate only (the challenge is never verified by a server). */
export async function unlockWithPlatformAuth(): Promise<boolean> {
  try {
    const c = globalThis.navigator?.credentials;
    if (!c) return false;
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const saved = (await db.meta.get('webauthnId'))?.value as ArrayBuffer | undefined;
    if (saved) {
      if (!(await c.get({ publicKey: { challenge, userVerification: 'required', allowCredentials: [{ type: 'public-key', id: saved }] } }))) return false;
    } else {
      if (!(await mayChangeGate())) return false;
      const cred = (await c.create({ publicKey: {
        challenge, rp: { name: 'art-pulse' }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'me', displayName: 'me' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
      } })) as PublicKeyCredential | null;
      if (!cred) return false;
      await db.meta.put({ key: 'webauthnId', value: cred.rawId });
    }
    unlock();
    return true;
  } catch { return false; }
}

export const visible = (it: Item) =>
  !it.deletedAt && (state.mode === 'adult' || !it.nsfw) && (!it.secret || state.vaultOpen);

export function visiblePeople(people: Person[], items: Item[]): Person[] {
  const ids = new Set(items.filter(visible).flatMap((i) => i.people));
  return people.filter((p) => !p.mergedInto && !p.deletedAt && ids.has(p.id));
}
export function visibleSites(sites: Site[], items: Item[]): Site[] {
  const ids = new Set(items.filter(visible).map((i) => i.siteId));
  return sites.filter((s) => !s.deletedAt && ids.has(s.id));
}
