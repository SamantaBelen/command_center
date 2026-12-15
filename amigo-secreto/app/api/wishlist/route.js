import { NextResponse } from "next/server";
import { getGroup, setKey, wishKey } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req) {
  const body = await req.json().catch(() => ({}));
  const group = await getGroup();
  const me = group?.people.find((p) => p.token === body.t);
  if (!me) return NextResponse.json({ error: "Este link no es válido" }, { status: 404 });

  const items = (Array.isArray(body.items) ? body.items : [])
    .slice(0, 25)
    .map((it) => {
      const text = String(it?.text ?? "").trim().slice(0, 200);
      let link = String(it?.link ?? "").trim().slice(0, 600);
      if (link && !/^https?:\/\//i.test(link)) link = "https://" + link;
      let image = String(it?.image ?? "").trim().slice(0, 600);
      if (image && !/^https?:\/\//i.test(image)) image = "";
      return { text, link, image };
    })
    .filter((it) => it.text || it.link || it.image);

  const saved = { items, updatedAt: new Date().toISOString() };
  await setKey(wishKey(me.id), saved);
  return NextResponse.json(saved);
}
