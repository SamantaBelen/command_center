import { NextResponse } from "next/server";
import { setMetaAporte } from "@/lib/notion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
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
