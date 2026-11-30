import { NextResponse } from "next/server";
import { syncTeller } from "@/lib/teller";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called two ways:
//  - from the app (button) with the auth cookie, OR
//  - from automation with header x-sync-key === SYNC_SECRET (middleware bypass).
export async function POST() {
  try {
    const summary = await syncTeller();
    return NextResponse.json({ ok: true, summary });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
