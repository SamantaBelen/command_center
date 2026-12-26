import { NextResponse } from "next/server";
import { setTxCategory, currentMonthKey } from "@/lib/notion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    if (!b?.txId || typeof b.txId !== "string") {
      return NextResponse.json({ error: "txId requerido" }, { status: 400 });
    }
    const category = b.category ? String(b.category) : null; // null = volver a automática
    const name = String(b.name ?? "");
    const date = typeof b.date === "string" && DATE_RE.test(b.date) ? b.date : "";
    const amount = Number(b.amount);
    // El mes del override = el de la transacción (para verlo al cambiar de mes).
    const month = date ? date.slice(0, 7) : currentMonthKey();
    await setTxCategory(b.txId, category, name, date, month, Number.isFinite(amount) ? amount : undefined);
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
