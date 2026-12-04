import { NextResponse } from "next/server";
import { syncPlaid } from "@/lib/plaid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called from the app (button, with the auth cookie) or from automation
// (header x-sync-key === SYNC_SECRET, allowed through by the middleware).
export async function POST() {
  try {
    const summary = await syncPlaid();
    return NextResponse.json({ ok: true, summary });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
