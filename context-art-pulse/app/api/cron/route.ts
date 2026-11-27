import { NextResponse } from 'next/server';
import { neonDb } from '@/lib/db';
import { fetchTitles, SWEEP } from '@/lib/title-fetch';
import { discordFromEnv } from '@/lib/discord';
import { drain } from '@/lib/discord-queue';

export const maxDuration = 60; // Vercel Hobby max: title fetch + Discord jobs at 1 req/s outrun the default

// Daily Vercel cron (vercel.json). Auth: middleware.ts requires `Authorization: Bearer ${CRON_SECRET}`.
export async function GET() {
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is not set' }, { status: 500 });
  const db = neonDb(process.env.DATABASE_URL);
  try {
    const titles = await fetchTitles(db, 'sweep', SWEEP);
    const d = discordFromEnv();
    // ponytail: 25 jobs, up to ~50 s at 1 request/second next to the title sweep; run the cron more often if the queue backs up
    return NextResponse.json({ titles, discord: d ? await drain(db, 25, d.api, d.channels) : 'skipped' });
  } finally {
    await db.close?.();
  }
}
