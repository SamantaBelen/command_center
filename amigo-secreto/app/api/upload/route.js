import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getGroup } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const BUCKET = process.env.SUPABASE_BUCKET || "amigo";
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key =
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY;
const supabase = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;

export async function POST(req) {
  if (!supabase) return NextResponse.json({ error: "Almacenamiento no configurado" }, { status: 500 });

  // Solo un participante válido (por su token) puede subir.
  const t = new URL(req.url).searchParams.get("t") || "";
  const group = await getGroup();
  const me = group?.people.find((p) => p.token === t);
  if (!me) return NextResponse.json({ error: "Link no válido" }, { status: 404 });

  const type = (req.headers.get("content-type") || "").split(";")[0].trim();
  if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) {
    return NextResponse.json({ error: "Formato de imagen no válido" }, { status: 400 });
  }

  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length) return NextResponse.json({ error: "Archivo vacío" }, { status: 400 });
  if (buf.length > 5 * 1024 * 1024) {
    return NextResponse.json({ error: "La imagen es muy grande" }, { status: 413 });
  }

  const ext = type.split("/")[1].replace("jpeg", "jpg");
  const path = `wish/${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, buf, { contentType: type, upsert: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return NextResponse.json({ url: data.publicUrl });
}
