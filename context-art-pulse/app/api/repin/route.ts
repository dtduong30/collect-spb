import { NextResponse, type NextRequest } from 'next/server';
import { rateLimit, verifyPassword } from '@/lib/auth';

// Quên PIN: the app password proves the owner before a device drops its PIN. Session-gated by middleware.
export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
  if (!rateLimit(ip)) return NextResponse.json({ error: 'limit' }, { status: 429 });
  const hash = process.env.APP_PASSWORD_HASH;
  if (!hash) return NextResponse.json({ error: 'config' }, { status: 500 });
  const pw = (await req.json().catch(() => null))?.password;
  if (typeof pw !== 'string' || !(await verifyPassword(pw, hash))) return NextResponse.json({ error: 'wrong' }, { status: 403 });
  return NextResponse.json({ ok: true });
}
