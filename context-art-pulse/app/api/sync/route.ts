import { after, NextResponse, type NextRequest } from 'next/server';
import { neonDb } from '@/lib/db';
import { applyAndPull, parseSyncBody } from '@/lib/sync-server';
import { checkLinks } from '@/lib/link-check';

export const maxDuration = 60; // Vercel Hobby max

// Auth: middleware.ts (session cookie). Body { cursor, changes: [{ table, row }] } (spec §6.4).
export async function POST(req: NextRequest) {
  const parsed = parseSyncBody(await req.json().catch(() => null));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is not set' }, { status: 500 });
  const db = neonDb(process.env.DATABASE_URL);
  let r;
  try {
    r = await applyAndPull(db, parsed.body);
  } catch (e) {
    await db.close?.();
    throw e;
  }
  const created = r.created.slice(0, 10);
  // after the response: link check for new items; db stays open until it ends
  after(async () => {
    try {
      if (created.length) await checkLinks(db, created, 10, { newIds: created });
    } finally { await db.close?.(); }
  });
  return NextResponse.json(r);
}
