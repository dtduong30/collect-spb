import { NextResponse } from 'next/server';
import { neonDb } from '@/lib/db';
import { fetchTitles } from '@/lib/title-fetch';

// Daily Vercel cron (vercel.json). Auth: middleware.ts requires `Authorization: Bearer ${CRON_SECRET}`.
// Task 16 adds the Discord queue drain here.
export async function GET() {
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is not set' }, { status: 500 });
  const db = neonDb(process.env.DATABASE_URL);
  try {
    return NextResponse.json({ titles: await fetchTitles(db, 'sweep', 50) });
  } finally {
    await db.close?.();
  }
}
