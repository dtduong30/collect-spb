import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE } from '@/lib/auth';

// Plain form post: clears the session cookie, 303 to /login.
export function POST(req: NextRequest) {
  const res = NextResponse.redirect(new URL('/login', req.url), 303);
  res.cookies.delete(COOKIE);
  return res;
}
