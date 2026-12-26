import { NextResponse } from "next/server";
import { getMonthTransactions } from "@/lib/plaid";
import { getTxCategoryOverrides, currentMonthKey, txSignature, sigAmt } from "@/lib/notion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MONTH_RE = /^\d{4}-\d{2}$/;

export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams.get("month");
    const month = q && MONTH_RE.test(q) ? q : currentMonthKey();
    const [transactions, overrides] = await Promise.all([
      getMonthTransactions(month),
      getTxCategoryOverrides(month),
    ]);
    // La categoría manual gana sobre la automática. Busca por id, por el id
    // pendiente anterior, por firma monto+nombre (estable aunque cambie la fecha)
    // y por fecha+nombre (lo viejo), para no perderla aunque Plaid cambie el id.
    const merged = transactions.map((t) => {
      const manual =
        overrides.byId[t.id] ??
        (t.pendingId ? overrides.byId[t.pendingId] : undefined) ??
        overrides.bySig[sigAmt(t.amount, t.name)] ??
        overrides.bySig[txSignature(t.date, t.name)];
      return { ...t, category: manual ?? t.category, categoryManual: !!manual };
    });
    return NextResponse.json({ transactions: merged });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
