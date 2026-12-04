import { NextResponse } from "next/server";
import { exchangePublicToken } from "@/lib/plaid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (typeof body?.public_token !== "string" || !body.public_token) {
      return NextResponse.json({ error: "public_token requerido" }, { status: 400 });
    }
    const access_token = await exchangePublicToken(body.public_token);
    return NextResponse.json({ access_token });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "error" }, { status: 500 });
  }
}
