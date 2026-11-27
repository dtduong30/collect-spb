import { NextResponse } from 'next/server';
import { neonDb, type Db } from '@/lib/db';
import { MAX_ATTEMPTS } from '@/lib/discord-queue';
import { fetchTitles, SWEEP } from '@/lib/title-fetch';

export const maxDuration = 60; // the title sweep, as in the cron

// Settings page (spec §8). Auth: middleware.ts (session cookie).
async function withDb<T>(fn: (db: Db) => Promise<T>) {
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is not set' }, { status: 500 });
  const db = neonDb(process.env.DATABASE_URL);
  try { return NextResponse.json(await fn(db)); } finally { await db.close?.(); }
}

/** "Discord: N lỗi" = jobs that hit the failure cap (spec §6.8). */
export const GET = () => withDb(async (db) => {
  const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from discord_queue where attempts >= ${MAX_ATTEMPTS}`);
  return { discordErrors: n };
});

/** Re-runs the title fetch: one sweep, like the cron. */
export const POST = () => withDb((db) => fetchTitles(db, 'sweep', SWEEP));
