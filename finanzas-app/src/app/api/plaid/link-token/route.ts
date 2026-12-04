import { NextResponse } from "next/server";
import { createLinkToken } from "@/lib/plaid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const link_token = await createLinkToken();
    return NextResponse.json({ link_token });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
