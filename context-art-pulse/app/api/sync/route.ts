import { NextResponse, type NextRequest } from 'next/server';
import { neonDb } from '@/lib/db';
import { applyAndPull, parseSyncBody } from '@/lib/sync-server';

// Auth: middleware.ts (session cookie). Body { cursor, changes: [{ table, row }] } (spec §6.4).
export async function POST(req: NextRequest) {
  const parsed = parseSyncBody(await req.json().catch(() => null));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is not set' }, { status: 500 });
  const db = neonDb(process.env.DATABASE_URL);
  try {
    return NextResponse.json(await applyAndPull(db, parsed.body));
  } finally {
    await db.close?.();
  }
}
