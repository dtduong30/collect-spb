import { NextResponse } from 'next/server';
import { neonDb } from '@/lib/db';
import { fetchTitles, SWEEP } from '@/lib/title-fetch';

export const maxDuration = 60; // Vercel Hobby max

// Daily Vercel cron (vercel.json). Auth: middleware.ts requires `Authorization: Bearer ${CRON_SECRET}`.
export async function GET() {
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is not set' }, { status: 500 });
  const db = neonDb(process.env.DATABASE_URL);
  try {
    return NextResponse.json({ titles: await fetchTitles(db, 'sweep', SWEEP) });
  } finally {
    await db.close?.();
  }
}
