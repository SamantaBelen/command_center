import { NextResponse } from "next/server";
import {
  addPersonDebt,
  setPersonDebtPaid,
  setPersonDebtEsteMes,
  deletePersonDebt,
} from "@/lib/notion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const op = body?.op ?? "add";

    if (op === "add") {
      const persona = typeof body?.persona === "string" ? body.persona.trim() : "";
      const concepto = typeof body?.concepto === "string" ? body.concepto.trim() : "";
      const monto = Number(body?.monto);
      if (!persona || !concepto || !Number.isFinite(monto) || monto <= 0) {
        return NextResponse.json({ error: "datos inválidos" }, { status: 400 });
      }
      const id = await addPersonDebt({
        persona,
        concepto,
        monto,
        fecha: typeof body?.fecha === "string" && body.fecha ? body.fecha : null,
      });
      return NextResponse.json({ ok: true, id });
    }

    if (op === "paid") {
      if (typeof body?.id !== "string" || !body.id) {
        return NextResponse.json({ error: "id requerido" }, { status: 400 });
      }
      await setPersonDebtPaid(body.id, Boolean(body.pagado));
      return NextResponse.json({ ok: true });
    }

    if (op === "mes") {
      if (typeof body?.id !== "string" || !body.id) {
        return NextResponse.json({ error: "id requerido" }, { status: 400 });
      }
      await setPersonDebtEsteMes(body.id, Boolean(body.esteMes));
      return NextResponse.json({ ok: true });
    }

    if (op === "delete") {
      if (typeof body?.id !== "string" || !body.id) {
        return NextResponse.json({ error: "id requerido" }, { status: 400 });
      }
      await deletePersonDebt(body.id);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "op inválida" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
