import { NextResponse } from "next/server";
import { getAccountBalances } from "@/lib/plaid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  try {
    const accounts = await getAccountBalances();
    return NextResponse.json({ accounts });
  } catch (e: any) {
    // No reventar el Inicio si el banco no está conectado todavía.
    return NextResponse.json({ accounts: [], error: e?.message ?? "error" });
  }
}
