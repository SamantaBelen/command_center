import { randomBytes } from "crypto";

export function normalize(name) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

export function makeId(name) {
  return normalize(name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "p";
}

export function makeToken() {
  return randomBytes(9).toString("base64url");
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomBytes(4).readUInt32LE(0) % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Devuelve { giverId: receiverId } o null si las excepciones lo hacen imposible.
export function draw(ids, blockedPairs) {
  const blocked = (a, b) => a === b || blockedPairs.has(`${a}|${b}`);
  for (let t = 0; t < 20000; t++) {
    const recv = shuffle(ids);
    if (ids.every((g, i) => !blocked(g, recv[i]))) {
      return Object.fromEntries(ids.map((g, i) => [g, recv[i]]));
    }
  }
  return null;
}
