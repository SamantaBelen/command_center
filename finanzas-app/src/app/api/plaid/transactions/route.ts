import { NextResponse } from "next/server";
import { getMonthTransactions } from "@/lib/plaid";
import { getTxCategoryOverrides, currentMonthKey } from "@/lib/notion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const month = currentMonthKey();
    const [transactions, overrides] = await Promise.all([
      getMonthTransactions(),
      getTxCategoryOverrides(month),
    ]);
    // La categoría manual (si existe) gana sobre la automática de Plaid.
    const merged = transactions.map((t) => ({
      ...t,
      category: overrides[t.id] ?? t.category,
      categoryManual: !!overrides[t.id],
    }));
    return NextResponse.json({ transactions: merged });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
