import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, MAX_AGE, rateLimit, signSession, verifyPassword } from '@/lib/auth';

// Plain HTML form post (works without JS): 303 to / on success, back to /login?e=… otherwise.
export async function POST(req: NextRequest) {
  const back = (e: string) => NextResponse.redirect(new URL('/login?e=' + e, req.url), 303);
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
  if (!rateLimit(ip)) return back('limit');
  const { APP_PASSWORD_HASH: hash, SESSION_SECRET: secret } = process.env;
  if (!hash || !secret) return back('config');
  const pw = (await req.formData().catch(() => null))?.get('password');
  if (typeof pw !== 'string' || !(await verifyPassword(pw, hash))) return back('wrong');
  const res = NextResponse.redirect(new URL('/', req.url), 303);
  res.cookies.set(COOKIE, signSession(secret), { httpOnly: true, secure: true, sameSite: 'lax', maxAge: MAX_AGE, path: '/' });
  return res;
}
