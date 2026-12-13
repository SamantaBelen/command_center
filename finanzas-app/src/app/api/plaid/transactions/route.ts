import { NextResponse } from "next/server";
import { getMonthTransactions } from "@/lib/plaid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const transactions = await getMonthTransactions();
    return NextResponse.json({ transactions });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
