import { Redis } from "@upstash/redis";

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const redis = url && token ? new Redis({ url, token }) : null;

// Sin base de datos (solo para probar en local) se guarda en memoria.
const mem = globalThis.__amigoMem || (globalThis.__amigoMem = new Map());

export const hasDb = !!redis;

export async function getKey(key) {
  if (redis) return (await redis.get(key)) ?? null;
  const v = mem.get(key);
  return v === undefined ? null : structuredClone(v);
}

export async function setKey(key, value) {
  if (redis) return redis.set(key, value);
  mem.set(key, structuredClone(value));
}

export const GROUP_KEY = "amigo:group";
export const wishKey = (id) => `amigo:wish:${id}`;

export async function getGroup() {
  return getKey(GROUP_KEY);
}

export async function getWishes(id) {
  return (await getKey(wishKey(id))) || { items: [], updatedAt: null };
}
