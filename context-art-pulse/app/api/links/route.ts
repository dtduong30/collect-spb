import { NextResponse, type NextRequest } from 'next/server';
import { neonDb } from '@/lib/db';
import { checkLinks } from '@/lib/link-check';

export const maxDuration = 60; // Vercel Hobby max

// On-demand link check (spec §6.5). Auth: middleware.ts (session cookie).
// Body { ids: string[] } — 1–20 item ids; replies { alive, dead, unknown }.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const ids = (body as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 20 || !ids.every((x) => typeof x === 'string'))
    return NextResponse.json({ error: 'body must be { ids: string[] } with 1–20 ids' }, { status: 400 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is not set' }, { status: 500 });
  const db = neonDb(process.env.DATABASE_URL);
  try {
    return NextResponse.json(await checkLinks(db, ids, 20));
  } finally {
    await db.close?.();
  }
}