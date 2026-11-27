import { NextResponse } from 'next/server';
import { neonDb } from '@/lib/db';
import { fetchTitles, SWEEP } from '@/lib/title-fetch';
import { discordFromEnv } from '@/lib/discord';
import { drain, CRON_BUDGET_MS } from '@/lib/discord-queue';

export const maxDuration = 60; // Vercel Hobby max: title fetch + Discord jobs at 1 req/s outrun the default

// Daily Vercel cron (vercel.json). Auth: middleware.ts requires `Authorization: Bearer ${CRON_SECRET}`.
export async function GET() {
  const deadline = Date.now() + CRON_BUDGET_MS;
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is not set' }, { status: 500 });
  const db = neonDb(process.env.DATABASE_URL);
  try {
    const titles = await fetchTitles(db, 'sweep', SWEEP);
    const d = discordFromEnv();
    // ponytail: up to 25 jobs but none started after the deadline (the title sweep's time counts); leftovers wait for the next run.
    // The title sweep is parallel and has no deadline of its own (bounded by per-fetch timeouts).
    return NextResponse.json({ titles, discord: d ? await drain(db, 25, d.api, d.channels, undefined, deadline) : 'skipped' });
  } finally {
    await db.close?.();
  }
}
