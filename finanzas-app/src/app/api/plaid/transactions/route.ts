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
    // La categoría manual gana sobre la automática. Si el cargo ya se posteó
    // (id nuevo), busca también por el id pendiente anterior para no perderla.
    const merged = transactions.map((t) => {
      const manual = overrides[t.id] ?? (t.pendingId ? overrides[t.pendingId] : undefined);
      return { ...t, category: manual ?? t.category, categoryManual: !!manual };
    });
    return NextResponse.json({ transactions: merged });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
