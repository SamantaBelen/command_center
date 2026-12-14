import { NextResponse } from "next/server";
import { getGroup, setKey, GROUP_KEY, getWishes, hasDb } from "@/lib/store";
import { draw, makeId, makeToken, normalize } from "@/lib/draw";

export const dynamic = "force-dynamic";

function authorized(req) {
  const key = process.env.ADMIN_KEY;
  return !!key && req.headers.get("x-admin-key") === key;
}

const clean = (s, max = 120) => String(s ?? "").trim().slice(0, max);

async function summary(group) {
  if (!group) return { hasDb, group: null };
  const people = await Promise.all(
    group.people.map(async (p) => ({
      id: p.id,
      name: p.name,
      token: p.token,
      wishCount: (await getWishes(p.id)).items.length,
    }))
  );
  // Nunca devolvemos las asignaciones: ni la organizadora las ve.
  return {
    hasDb,
    group: {
      title: group.title,
      budget: group.budget,
      date: group.date,
      deadline: group.deadline,
      exclusions: group.exclusions || [],
      drawnAt: group.drawnAt,
      people,
    },
  };
}

export async function GET(req) {
  if (!authorized(req)) return NextResponse.json({ error: "Clave incorrecta" }, { status: 401 });
  return NextResponse.json(await summary(await getGroup()));
}

export async function POST(req) {
  if (!authorized(req)) return NextResponse.json({ error: "Clave incorrecta" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const existing = await getGroup();

  const info = {
    title: clean(body.title) || "Amigo secreto",
    budget: clean(body.budget, 60),
    date: clean(body.date, 60),
    deadline: clean(body.deadline, 60),
  };

  if (body.action === "settings") {
    if (!existing) return NextResponse.json({ error: "Primero haz el sorteo" }, { status: 400 });
    const updated = { ...existing, ...info };
    await setKey(GROUP_KEY, updated);
    return NextResponse.json(await summary(updated));
  }

  if (body.action !== "draw") return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });

  // Personas: se reutiliza el link de quien ya estaba, así no cambian.
  const seen = new Set();
  const people = [];
  for (const raw of Array.isArray(body.names) ? body.names : []) {
    const name = clean(raw, 60);
    if (!name) continue;
    const id = makeId(name);
    if (seen.has(id)) return NextResponse.json({ error: `"${name}" está repetido` }, { status: 400 });
    seen.add(id);
    const prev = existing?.people.find((p) => p.id === id);
    people.push({ id, name, token: prev?.token || makeToken() });
  }
  if (people.length < 3) return NextResponse.json({ error: "Hacen falta al menos 3 personas" }, { status: 400 });

  const byNorm = new Map(people.map((p) => [normalize(p.name), p]));
  const blocked = new Set();
  const exclusions = [];
  for (const pair of Array.isArray(body.exclusions) ? body.exclusions : []) {
    const [a, b] = (pair || []).map((n) => byNorm.get(normalize(String(n || ""))));
    if (!a || !b) {
      return NextResponse.json(
        { error: `No encuentro a "${(pair || []).join(" - ")}" en la lista de nombres` },
        { status: 400 }
      );
    }
    blocked.add(`${a.id}|${b.id}`);
    blocked.add(`${b.id}|${a.id}`);
    exclusions.push([a.name, b.name]);
  }

  const assignments = draw(people.map((p) => p.id), blocked);
  if (!assignments) {
    return NextResponse.json(
      { error: "Con esas excepciones no se puede hacer el sorteo. Quita alguna." },
      { status: 400 }
    );
  }

  const group = { ...info, people, exclusions, assignments, drawnAt: new Date().toISOString() };
  await setKey(GROUP_KEY, group);
  return NextResponse.json(await summary(group));
}
