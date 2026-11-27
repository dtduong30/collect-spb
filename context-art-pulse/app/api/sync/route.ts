import { after, NextResponse, type NextRequest } from 'next/server';
import { neonDb } from '@/lib/db';
import { applyAndPull, parseSyncBody } from '@/lib/sync-server';
import { fetchTitles } from '@/lib/title-fetch';
import { discordFromEnv } from '@/lib/discord';
import { drain } from '@/lib/discord-queue';

export const maxDuration = 60; // Vercel Hobby max: title fetch + Discord jobs at 1 req/s outrun the default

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
  // after the response: title fetch for new items (spec §6.7 b), then 10 Discord jobs (§6.8); db stays open until both end
  after(async () => {
    try {
      if (created.length) await fetchTitles(db, created, 10);
      const d = discordFromEnv();
      if (d) await drain(db, 10, d.api, d.channels);
    } finally { await db.close?.(); }
  });
  return NextResponse.json(r);
}
