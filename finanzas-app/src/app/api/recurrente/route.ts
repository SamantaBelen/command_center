import { NextResponse } from "next/server";
import {
  setRecurrenteCobro,
  assignTxToRecurrente,
  unassignTxFromRecurrente,
  clearRecurrente,
} from "@/lib/notion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}/;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const op = body?.op ?? "toggle";

    if (typeof body?.id !== "string" || !body.id) {
      return NextResponse.json({ error: "id requerido" }, { status: 400 });
    }

    if (op === "assign") {
      if (!DATE_RE.test(body?.date ?? "")) {
        return NextResponse.json({ error: "date inválida" }, { status: 400 });
      }
      const amount = Number(body?.amount);
      if (!Number.isFinite(amount)) {
        return NextResponse.json({ error: "amount inválido" }, { status: 400 });
      }
      if (typeof body?.txId !== "string" || !body.txId) {
        return NextResponse.json({ error: "txId requerido" }, { status: 400 });
      }
      // El cliente envía la lista completa de firmas (una por mes).
      const firma = typeof body?.firma === "string" ? body.firma : "";
      await assignTxToRecurrente(body.id, body.date, amount, body.txId, firma);
      return NextResponse.json({ ok: true });
    }

    if (op === "unassign") {
      const firma = typeof body?.firma === "string" ? body.firma : "";
      const date = typeof body?.date === "string" ? body.date : "";
      await unassignTxFromRecurrente(body.id, firma, date);
      return NextResponse.json({ ok: true });
    }

    if (op === "clear") {
      await clearRecurrente(body.id);
      return NextResponse.json({ ok: true });
    }

    // default: toggle paid for this month (manual tap in Recurrentes)
    await setRecurrenteCobro(body.id, Boolean(body.done));
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "Notion error" }, { status: 500 });
  }
}
