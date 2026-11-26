// One-password auth (spec §6.5). Node runtime only (node:crypto); middleware.ts opts into it.
import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const COOKIE = 'ap_session';
export const MAX_AGE = 365 * 24 * 3600; // seconds

const scryptAsync = (pw: string, salt: Buffer) =>
  new Promise<Buffer>((res, rej) => scrypt(pw, salt, 64, (e, k) => (e ? rej(e) : res(k))));

/** scrypt, stored as `salt:hash` hex. */
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + (await scryptAsync(pw, salt)).toString('hex');
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [salt, hash] = (stored || '').split(':');
  if (!salt || !hash || !/^[0-9a-f]+$/.test(salt + hash)) return false;
  const want = Buffer.from(hash, 'hex');
  const got = await scryptAsync(pw, Buffer.from(salt, 'hex'));
  return got.length === want.length && timingSafeEqual(got, want);
}

const mac = (data: string, secret: string) => createHmac('sha256', secret).update(data).digest('hex');

/** Cookie value `<issuedAtMs>.<nonce>.<hmac>`. */
export function signSession(secret: string, now = Date.now()): string {
  const data = now + '.' + randomBytes(8).toString('hex');
  return data + '.' + mac(data, secret);
}

export function verifySession(cookie: string | undefined, secret: string | undefined, now = Date.now()): boolean {
  if (!cookie || !secret) return false;
  const i = cookie.lastIndexOf('.');
  const data = cookie.slice(0, i), sig = Buffer.from(cookie.slice(i + 1), 'hex'), want = Buffer.from(mac(data, secret), 'hex');
  if (i < 0 || sig.length !== want.length || !timingSafeEqual(sig, want)) return false;
  const issued = Number(data.split('.')[0]);
  return Number.isFinite(issued) && now - issued < MAX_AGE * 1000;
}

// ponytail: in-memory per serverless instance, best effort (spec allows); move to a DB table if abused
const tries = new Map<string, number[]>();
/** true = allowed. 5 tries per minute per ip. */
export function rateLimit(ip: string, now = Date.now()): boolean {
  if (tries.size > 1000) for (const [k, v] of tries) if (now - v[v.length - 1] > 60_000) tries.delete(k);
  const recent = (tries.get(ip) || []).filter((t) => now - t < 60_000);
  const ok = recent.length < 5;
  if (ok) recent.push(now);
  tries.set(ip, recent);
  return ok;
}

const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Middleware decision for a request. */
export function gate(
  path: string, cookie: string | undefined, authorization: string | null,
  env: { SESSION_SECRET?: string; CRON_SECRET?: string },
): 'next' | 'unauthorized' | 'login' {
  if (path === '/login' || path === '/api/login') return 'next';
  if (path === '/api/cron' || path.startsWith('/api/cron/'))
    return env.CRON_SECRET && safeEq(authorization || '', 'Bearer ' + env.CRON_SECRET) ? 'next' : 'unauthorized';
  if (verifySession(cookie, env.SESSION_SECRET)) return 'next';
  return path.startsWith('/api/') ? 'unauthorized' : 'login';
}
