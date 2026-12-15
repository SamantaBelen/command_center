import { createClient } from "@supabase/supabase-js";

// Supabase como almacén key-value. Una sola tabla "amigo_kv" (key text PK, value jsonb).
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
// Usa la "secret key" (sb_secret_...) o la service_role: ambas son solo-servidor
// y saltan RLS, que es lo que necesita esta app. La publishable NO sirve aquí.
const key =
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY;

const supabase = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;

const TABLE = "amigo_kv";

// Sin Supabase (solo para probar en local) se guarda en memoria.
const mem = globalThis.__amigoMem || (globalThis.__amigoMem = new Map());

export const hasDb = !!supabase;

export async function getKey(k) {
  if (supabase) {
    const { data, error } = await supabase.from(TABLE).select("value").eq("key", k).maybeSingle();
    if (error) throw new Error(error.message);
    return data?.value ?? null;
  }
  const v = mem.get(k);
  return v === undefined ? null : structuredClone(v);
}

export async function setKey(k, value) {
  if (supabase) {
    const { error } = await supabase.from(TABLE).upsert({ key: k, value }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return;
  }
  mem.set(k, structuredClone(value));
}

export const GROUP_KEY = "amigo:group";
export const wishKey = (id) => `amigo:wish:${id}`;

export async function getGroup() {
  return getKey(GROUP_KEY);
}

export async function getWishes(id) {
  return (await getKey(wishKey(id))) || { items: [], updatedAt: null };
}
