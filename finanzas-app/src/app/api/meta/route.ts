import { NextResponse } from "next/server";
import { setMetaAporte, addSavingsGoal, deleteSavingsGoal } from "@/lib/notion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const op = body?.op ?? "aporte";

    if (op === "add") {
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      const target = Number(body?.target);
      if (!name || !Number.isFinite(target) || target <= 0) {
        return NextResponse.json({ error: "datos inválidos" }, { status: 400 });
      }
      const rawA = body?.aporte;
      const aporteMes =
        rawA === null || rawA === "" || rawA === undefined ? null : Number(rawA);
      if (aporteMes !== null && (!Number.isFinite(aporteMes) || aporteMes < 0)) {
        return NextResponse.json({ error: "aporte inválido" }, { status: 400 });
      }
      const goal = await addSavingsGoal({ name, target, aporteMes });
      return NextResponse.json({ ok: true, goal });
    }

    if (op === "delete") {
      if (typeof body?.id !== "string" || !body.id) {
        return NextResponse.json({ error: "id requerido" }, { status: 400 });
      }
      await deleteSavingsGoal(body.id);
      return NextResponse.json({ ok: true });
    }

    // default: set/clear a goal's monthly contribution
    if (typeof body?.id !== "string" || !body.id) {
      return NextResponse.json({ error: "id requerido" }, { status: 400 });
    }
    const raw = body?.aporte;
    const amount =
      raw === null || raw === "" || raw === undefined ? null : Number(raw);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      return NextResponse.json({ error: "aporte inválido" }, { status: 400 });
    }
    await setMetaAporte(body.id, amount);
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
