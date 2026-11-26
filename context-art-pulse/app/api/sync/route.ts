import { NextResponse, type NextRequest } from 'next/server';
import { neonDb } from '@/lib/db';
import { applyAndPull } from '@/lib/sync-server';

// Auth: middleware.ts (session cookie). Body { cursor, changes: [{ table, row }] } (spec §6.4).
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body.cursor !== 'number' || body.cursor < 0 || !Array.isArray(body.changes))
    return NextResponse.json({ error: 'body must be { cursor: number, changes: [] }' }, { status: 400 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is not set' }, { status: 500 });
  const db = neonDb(process.env.DATABASE_URL);
  try {
    return NextResponse.json(await applyAndPull(db, body));
  } finally {
    await db.close?.();
  }
}
