import { NextResponse } from "next/server";
import { getGroup, getWishes } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req) {
  const t = new URL(req.url).searchParams.get("t") || "";
  const group = await getGroup();
  const me = group?.people.find((p) => p.token === t);
  if (!me) return NextResponse.json({ error: "Este link no es válido" }, { status: 404 });

  const recipient = group.people.find((p) => p.id === group.assignments[me.id]);
  const [mine, theirs] = await Promise.all([getWishes(me.id), getWishes(recipient.id)]);

  return NextResponse.json({
    title: group.title,
    budget: group.budget,
    date: group.date,
    deadline: group.deadline,
    me: { name: me.name, wishes: mine },
    recipient: { name: recipient.name, wishes: theirs },
  });
}
