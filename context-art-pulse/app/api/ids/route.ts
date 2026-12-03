import { NextResponse } from "next/server";
import { neonDb } from "@/lib/db";
import { allIds } from "@/lib/ids-server";

export async function GET() {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "DATABASE_URL is not set" }, { status: 500 });
  }
  const db = neonDb(process.env.DATABASE_URL);
  try {
    const data = await allIds(db);
    return NextResponse.json(data);
  } finally {
    await db.close?.();
  }
}
