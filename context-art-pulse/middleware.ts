import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, gate } from './lib/auth';

export function middleware(req: NextRequest) {
  const g = gate(req.nextUrl.pathname, req.cookies.get(COOKIE)?.value, req.headers.get('authorization'), {
    SESSION_SECRET: process.env.SESSION_SECRET, CRON_SECRET: process.env.CRON_SECRET,
  });
  if (g === 'next') return NextResponse.next();
  if (g === 'unauthorized') return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return NextResponse.redirect(new URL('/login', req.url));
}

export const config = {
  runtime: 'nodejs', // node:crypto for HMAC; stable in Next 15.5
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|manifest.webmanifest|sw.js|sw-manifest.js|icons/|fonts/|sakuga-vfx/).*)'],
};
