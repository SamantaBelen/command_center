import { Client } from "@notionhq/client";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

const BUDGET_DB = process.env.NOTION_BUDGET_DB ?? "69c7b67130c34969a1a3ac0008ac1437";
const BALANCES_DB = process.env.NOTION_BALANCES_DB ?? "2dfcd460fcf645f2ba46e41252c9c554";
const RECURRENTES_DB = process.env.NOTION_RECURRENTES_DB ?? "e620040c92ab4a6480c84e82bcc0557e";
const DEBTS_DB = process.env.NOTION_DEBTS_DB ?? "f786f33e24e64f52b5345970ecf83de3";
const SAVINGS_DB = process.env.NOTION_SAVINGS_DB ?? "88ad297b1bb94844b162cf5ff8ec6899";
const PEOPLE_DEBTS_DB =
  process.env.NOTION_PEOPLE_DEBTS_DB ?? "42a2cd384e9781e3b2aaec46c43508c6";

// ---- property readers -------------------------------------------------------
function txt(p: any): string {
  const a = p?.title ?? p?.rich_text ?? [];
  return Array.isArray(a) ? a.map((x: any) => x.plain_text).join("").trim() : "";
}
function num(p: any): number | null {
  if (!p) return null;
  if (p.type === "number") return p.number ?? null;
  if (p.type === "formula") return p.formula?.type === "number" ? p.formula.number ?? null : null;
  if (p.type === "rollup") return p.rollup?.type === "number" ? p.rollup.number ?? null : null;
  return null;
}
function fstr(p: any): string {
  if (p?.type === "formula") {
    const f = p.formula;
    if (f?.type === "string") return f.string ?? "";
    if (f?.type === "number") return f.number != null ? String(f.number) : "";
  }
  return "";
}
function sel(p: any): string | null {
  return p?.select?.name ?? null;
}
function dstart(p: any): string | null {
  return p?.date?.start ?? null;
}

async function queryAll(dbId: string, body: any = {}): Promise<any[]> {
  const out: any[] = [];
  let cursor: string | undefined;
  do {
    const r: any = await notion.databases.query({
      database_id: dbId,
      page_size: 100,
      start_cursor: cursor,
      ...body,
    });
    out.push(...r.results);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return out;
}

// ---- month helpers ----------------------------------------------------------
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MESES[(m || 1) - 1]} ${y}`;
}

// ---- types ------------------------------------------------------------------
export type BudgetRow = {
  category: string;
  planned: number;
  spent: number; // abs(Actual)
  remaining: number; // planned - spent
  pct: number; // 0..100+
};
export type BalanceRow = {
  name: string;
  real: number | null;
  calculado: number | null;
  diferencia: number | null;
  ok: boolean;
  statusRaw: string;
};
export type Recurrente = {
  id: string;
  name: string;
  estado: string;
  cadencia: string;
  monto: number | null;
  cuando: string;
  categoria: string | null;
  ultimoCobro: string | null; // YYYY-MM-DD
  ultimoMonto: number | null;
  listoMes: boolean; // ultimoCobro falls in the current month
  priceChanged: boolean; // ultimoMonto differs from monto esperado
  txId: string | null; // the bank transaction assigned to this recurrente
  txSig: string | null; // firma estable (fecha+nombre) del cargo asignado
};

export function currentMonthKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
  }).format(new Date()); // "2026-11"
}
export type Debt = {
  name: string;
  owed: number | null;
  paid: number | null;
  saldo: number | null;
  priority: string | null;
  status: string | null;
  target: string | null;
};
export type SavingsGoal = {
  id: string;
  name: string;
  target: number | null;
  current: number | null;
  pct: number;
  status: string | null;
  targetDate: string | null;
  aporteMes: number | null; // cuánto aportar este mes
};
export type FinanceData = {
  budget: { month: string; rows: BudgetRow[]; planned: number; spent: number } | null;
  balances: { month: string; rows: BalanceRow[] } | null;
  recurrentes: {
    mensual: Recurrente[];
    anual: Recurrente[];
    canceladas: Recurrente[];
    totalMensual: number;
  };
  debts: Debt[];
  savings: SavingsGoal[];
  peopleDebts: PersonDebt[];
};

// Personal debts: who I owe, itemized by what I owe them.
export type PersonDebtItem = {
  id: string;
  concepto: string;
  monto: number;
  pagado: boolean;
  esteMes: boolean; // marcada para pagar este mes
  fecha: string | null;
};
export type PersonDebt = { persona: string; total: number; items: PersonDebtItem[] };

// ---- fetchers ---------------------------------------------------------------
function ym(dateStr: string | null): string | null {
  return dateStr ? dateStr.slice(0, 7) : null;
}
function latestMonth(months: (string | null)[]): string | null {
  const valid = months.filter((m): m is string => !!m);
  return valid.length ? valid.sort().reverse()[0] : null;
}

async function getBudget(): Promise<FinanceData["budget"]> {
  const rows = await queryAll(BUDGET_DB);
  const month = latestMonth(rows.map((p) => ym(dstart(p.properties?.Month))));
  if (!month) return null;
  const inMonth = rows.filter((p) => ym(dstart(p.properties?.Month)) === month);
  const out: BudgetRow[] = inMonth
    .map((p) => {
      const pr = p.properties ?? {};
      const planned = num(pr.Planned) ?? 0;
      const spent = Math.abs(num(pr.Actual) ?? 0);
      return {
        category: sel(pr.Category) ?? txt(pr.Name) ?? "—",
        planned,
        spent,
        remaining: planned - spent,
        pct: planned > 0 ? Math.round((spent / planned) * 100) : spent > 0 ? 100 : 0,
      };
    })
    .filter((r) => r.planned > 0 || r.spent > 0)
    .sort((a, b) => b.spent - a.spent);
  const planned = out.reduce((s, r) => s + r.planned, 0);
  const spent = out.reduce((s, r) => s + r.spent, 0);
  return { month, rows: out, planned, spent };
}

async function getBalances(): Promise<FinanceData["balances"]> {
  const rows = await queryAll(BALANCES_DB);
  const month = latestMonth(rows.map((p) => ym(dstart(p.properties?.Month))));
  if (!month) return null;
  const inMonth = rows.filter((p) => ym(dstart(p.properties?.Month)) === month);
  const out: BalanceRow[] = inMonth.map((p) => {
    const pr = p.properties ?? {};
    const statusRaw = fstr(pr.Status);
    const diferencia = num(pr.Diferencia);
    return {
      name: txt(pr.Name).replace(/\s*[—-]\s*\w+\s*\d{4}\s*$/, ""),
      real: num(pr["Balance End (Real)"]),
      calculado: num(pr["Balance End (Calculado)"]),
      diferencia,
      ok: statusRaw.includes("✅") || (diferencia != null && Math.abs(diferencia) < 0.01),
      statusRaw,
    };
  });
  return { month, rows: out };
}

// All recurrentes, mapped, regardless of estado. Used by the dashboard and by
// the Teller sync (which needs cancelled ones too, to flag reappearing charges).
export async function getRecurrentesRaw(): Promise<Recurrente[]> {
  const rows = await queryAll(RECURRENTES_DB);
  const month = currentMonthKey();
  return rows.map((p) => {
    const pr = p.properties ?? {};
    const monto = num(pr["Monto esperado"]);
    const ultimoCobro = dstart(pr["Último cobro"]);
    const ultimoMonto = num(pr["Último monto"]);
    return {
      id: p.id,
      name: txt(pr.Name),
      estado: sel(pr.Estado) ?? "",
      cadencia: sel(pr.Cadencia) ?? "",
      monto,
      cuando: txt(pr["Cuándo"]),
      categoria: sel(pr["Categoría"]),
      ultimoCobro,
      ultimoMonto,
      listoMes: !!ultimoCobro && ultimoCobro.slice(0, 7) === month,
      priceChanged:
        ultimoMonto != null && monto != null && Math.abs(Math.abs(ultimoMonto) - monto) > 0.01,
      txId: txt(pr["Tx id"]) || null,
      txSig: txt(pr["Tx firma"]) || null,
    };
  });
}

async function getRecurrentes(): Promise<FinanceData["recurrentes"]> {
  const all = await getRecurrentesRaw();
  const activas = all.filter((r) => r.estado === "Activa");
  const mensual = activas.filter((r) => r.cadencia === "Mensual").sort((a, b) => (b.monto ?? 0) - (a.monto ?? 0));
  const anual = activas.filter((r) => r.cadencia !== "Mensual").sort((a, b) => (b.monto ?? 0) - (a.monto ?? 0));
  const canceladas = all.filter((r) => r.estado === "Cancelada");
  const totalMensual = mensual.reduce((s, r) => s + (r.monto ?? 0), 0);
  return { mensual, anual, canceladas, totalMensual };
}

async function getDebts(): Promise<Debt[]> {
  const rows = await queryAll(DEBTS_DB);
  return rows
    .map((p) => {
      const pr = p.properties ?? {};
      return {
        name: txt(pr.Name),
        owed: num(pr["Amount Owed"]),
        paid: num(pr["Total Pagado"]),
        saldo: num(pr["Saldo Pendiente"]),
        priority: sel(pr.Priority),
        status: sel(pr.Status),
        target: dstart(pr["Target Date"]),
      };
    })
    .filter((d) => d.status !== "Pagada")
    .sort((a, b) => (b.saldo ?? 0) - (a.saldo ?? 0));
}

async function getSavings(): Promise<SavingsGoal[]> {
  const rows = await queryAll(SAVINGS_DB);
  return rows
    .map((p) => {
      const pr = p.properties ?? {};
      const target = num(pr["Target Amount"]);
      const current = num(pr["Current Amount"]);
      return {
        id: p.id,
        name: txt(pr.Name),
        target,
        current,
        pct: target && target > 0 ? Math.round(((current ?? 0) / target) * 100) : 0,
        status: sel(pr.Status),
        targetDate: dstart(pr["Target Date"]),
        aporteMes: num(pr["Aporte este mes"]),
      };
    })
    .filter((g) => g.status !== "Completada")
    .sort((a, b) => b.pct - a.pct);
}

async function getPeopleDebts(): Promise<PersonDebt[]> {
  let rows: any[];
  try {
    rows = await queryAll(PEOPLE_DEBTS_DB);
  } catch {
    // DB not shared with the integration yet (or missing) — don't break the
    // whole finances page; just show no people-debts until it's connected.
    return [];
  }
  const byPerson = new Map<string, PersonDebt>();
  for (const p of rows) {
    const pr = p.properties ?? {};
    const persona = sel(pr.Persona) ?? "Sin nombre";
    const item: PersonDebtItem = {
      id: p.id,
      concepto: txt(pr.Concepto) || "—",
      monto: num(pr.Monto) ?? 0,
      pagado: !!pr.Pagado?.checkbox,
      esteMes: !!pr["Este mes"]?.checkbox,
      fecha: dstart(pr.Fecha),
    };
    let g = byPerson.get(persona);
    if (!g) {
      g = { persona, total: 0, items: [] };
      byPerson.set(persona, g);
    }
    g.items.push(item);
    if (!item.pagado) g.total += item.monto;
  }
  const out = [...byPerson.values()];
  out.forEach((g) =>
    g.items.sort((a, b) => Number(a.pagado) - Number(b.pagado) || b.monto - a.monto)
  );
  // People I still owe something go first, then by amount.
  return out.sort((a, b) => b.total - a.total || a.persona.localeCompare(b.persona));
}

export async function getFinanceData(): Promise<FinanceData> {
  const [budget, balances, recurrentes, debts, savings, peopleDebts] = await Promise.all([
    getBudget(),
    getBalances(),
    getRecurrentes(),
    getDebts(),
    getSavings(),
    getPeopleDebts(),
  ]);
  return { budget, balances, recurrentes, debts, savings, peopleDebts };
}

// Add a debt item owed to a person. Returns the new page id.
export async function addPersonDebt(input: {
  persona: string;
  concepto: string;
  monto: number;
  fecha?: string | null;
}): Promise<string> {
  const res: any = await notion.pages.create({
    parent: { database_id: PEOPLE_DEBTS_DB },
    properties: {
      Concepto: { title: [{ text: { content: input.concepto } }] },
      Persona: { select: { name: input.persona } },
      Monto: { number: input.monto },
      Pagado: { checkbox: false },
      ...(input.fecha ? { Fecha: { date: { start: input.fecha } } } : {}),
    },
  });
  return res.id as string;
}

function todayISO(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Marca/desmarca pagada una deuda. Al pagar guarda la fecha de pago (Fecha);
// al desmarcar la limpia. Opcionalmente usa una fecha dada.
export async function setPersonDebtPaid(
  id: string,
  pagado: boolean,
  fecha?: string | null,
): Promise<void> {
  const props: any = {
    Pagado: { checkbox: pagado },
    Fecha: pagado ? { date: { start: fecha || todayISO() } } : { date: null },
  };
  // Al pagar, cuéntala en "este mes" para que el Inicio refleje el pago.
  if (pagado) props["Este mes"] = { checkbox: true };
  await notion.pages.update({ page_id: id, properties: props });
}

export async function deletePersonDebt(id: string): Promise<void> {
  await notion.pages.update({ page_id: id, archived: true });
}

// Mark/unmark a debt item to pay this month.
export async function setPersonDebtEsteMes(id: string, esteMes: boolean): Promise<void> {
  await notion.pages.update({
    page_id: id,
    properties: { "Este mes": { checkbox: esteMes } },
  });
}

// Set (or clear) a savings goal's planned contribution for this month.
export async function setMetaAporte(id: string, amount: number | null): Promise<void> {
  await notion.pages.update({
    page_id: id,
    properties: { "Aporte este mes": { number: amount } },
  });
}

export async function deleteSavingsGoal(id: string): Promise<void> {
  await notion.pages.update({ page_id: id, archived: true });
}

// Create a new (active) savings goal. Current Amount is a rollup, so it starts
// at 0 and grows via linked transactions.
export async function addSavingsGoal(input: {
  name: string;
  target: number;
  aporteMes?: number | null;
}): Promise<SavingsGoal> {
  const res: any = await notion.pages.create({
    parent: { database_id: SAVINGS_DB },
    properties: {
      Name: { title: [{ text: { content: input.name } }] },
      "Target Amount": { number: input.target },
      Status: { select: { name: "Activa" } },
      ...(input.aporteMes != null ? { "Aporte este mes": { number: input.aporteMes } } : {}),
    },
  });
  return {
    id: res.id,
    name: input.name,
    target: input.target,
    current: 0,
    pct: 0,
    status: "Activa",
    targetDate: null,
    aporteMes: input.aporteMes ?? null,
  };
}

// Mark a recurrente as charged this month (or clear it). Sets "Último cobro".
export async function setRecurrenteCobro(id: string, done: boolean): Promise<void> {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  await notion.pages.update({
    page_id: id,
    properties: { "Último cobro": done ? { date: { start: today } } : { date: null } },
  });
}

// Mark a recurrente as charged on a specific date and amount (used by Teller sync).
export async function markRecurrenteCobrado(
  id: string,
  isoDate: string,
  amount: number,
): Promise<void> {
  await notion.pages.update({
    page_id: id,
    properties: {
      "Último cobro": { date: { start: isoDate } },
      "Último monto": { number: Math.abs(amount) },
    },
  });
}

// Assign a specific bank transaction to a recurrente (manual matching).
// Assign a charge to a recurrente. "Tx firma" guarda una LISTA de firmas (una por
// mes/cargo, separadas por salto de línea) que el cliente ya calcula y envía, para
// que el recurrente quede marcado en todos los meses donde se asignó. "Último cobro"
// solo se toca cuando el cargo es del mes actual (para "listo este mes").
export async function assignTxToRecurrente(
  id: string,
  isoDate: string,
  amount: number,
  txId: string,
  firma = "",
): Promise<void> {
  const esMesActual = (isoDate || "").slice(0, 7) === currentMonthKey();
  const props: any = {
    "Tx id": { rich_text: txId ? [{ text: { content: txId } }] : [] },
    "Tx firma": { rich_text: firma ? [{ text: { content: firma.slice(0, 1900) } }] : [] },
  };
  if (esMesActual) {
    props["Último cobro"] = { date: { start: isoDate } };
    props["Último monto"] = { number: Math.abs(amount) };
  }
  await notion.pages.update({ page_id: id, properties: props });
}

// Quita un cargo de un recurrente: el cliente envía la lista de firmas ya sin esa.
// Si el cargo quitado era del mes actual, también limpia "Último cobro".
export async function unassignTxFromRecurrente(
  id: string,
  firma: string,
  isoDate: string,
): Promise<void> {
  const esMesActual = (isoDate || "").slice(0, 7) === currentMonthKey();
  const props: any = {
    "Tx firma": { rich_text: firma ? [{ text: { content: firma.slice(0, 1900) } }] : [] },
  };
  if (!firma) props["Tx id"] = { rich_text: [] };
  if (esMesActual) {
    props["Último cobro"] = { date: null };
    props["Último monto"] = { number: null };
  }
  await notion.pages.update({ page_id: id, properties: props });
}

// Clear a recurrente's charge/assignment entirely (back to pending).
export async function clearRecurrente(id: string): Promise<void> {
  await notion.pages.update({
    page_id: id,
    properties: {
      "Último cobro": { date: null },
      "Último monto": { number: null },
      "Tx id": { rich_text: [] },
      "Tx firma": { rich_text: [] },
    },
  });
}

// ---- category overrides (manual) -------------------------------------------
const TX_CATEGORIES_DB =
  process.env.NOTION_TX_CATEGORIES_DB ?? "4372cd384e9781aab09ee355ae302e3c";

const normName = (name: string) => (name || "").slice(0, 200).trim().toLowerCase();

// Firma por fecha+nombre (compatibilidad con lo ya guardado).
export function txSignature(date: string, name: string): string {
  return `${date}|${normName(name)}`;
}

// Firma por monto+nombre: más estable, porque Plaid a veces cambia la FECHA de
// un cargo al postearse, pero el monto del recurrente no cambia.
export function sigAmt(amount: number, name: string): string {
  return `${Math.abs(Number(amount)).toFixed(2)}|${normName(name)}`;
}

export type TxCategoryOverrides = {
  byId: Record<string, string>;
  bySig: Record<string, string>;
};

// Todas las categorías manuales, indexadas por id y por firma (fecha+nombre).
export async function getTxCategoryOverrides(_month?: string): Promise<TxCategoryOverrides> {
  const byId: Record<string, string> = {};
  const bySig: Record<string, string> = {};
  try {
    const rows = await queryAll(TX_CATEGORIES_DB, {});
    for (const r of rows) {
      const pr = r.properties || {};
      const txId = txt(pr["Tx id"]);
      const cat = sel(pr["Categoría"]);
      if (!cat) continue;
      if (txId) byId[txId] = cat;
      const fecha = dstart(pr["Fecha"]);
      const nombre = txt(pr["Nombre"]);
      const monto = num(pr["Monto"]);
      if (nombre && fecha) bySig[txSignature(fecha, nombre)] = cat;
      if (nombre && monto != null) bySig[sigAmt(monto, nombre)] = cat;
    }
  } catch {
    /* tabla no accesible: sin overrides */
  }
  return { byId, bySig };
}

// Set (or clear) the manual category of a transaction. Upserts by Tx id.
export async function setTxCategory(
  txId: string,
  category: string | null,
  name: string,
  isoDate: string,
  month: string,
  amount?: number,
): Promise<void> {
  const existing = await queryAll(TX_CATEGORIES_DB, {
    filter: { property: "Tx id", title: { equals: txId } },
  });
  const page = existing[0];

  // Sin categoría = volver a la automática: borra la fila si existe.
  if (!category) {
    if (page) await notion.pages.update({ page_id: page.id, archived: true });
    return;
  }

  if (page) {
    const props: any = { "Categoría": { select: { name: category } } };
    if (amount != null && Number.isFinite(amount)) props["Monto"] = { number: Math.abs(amount) };
    await notion.pages.update({ page_id: page.id, properties: props });
    return;
  }

  await notion.pages.create({
    parent: { database_id: TX_CATEGORIES_DB },
    properties: {
      "Tx id": { title: [{ text: { content: txId } }] },
      "Categoría": { select: { name: category } },
      "Nombre": { rich_text: [{ text: { content: name.slice(0, 200) } }] },
      "Fecha": isoDate ? { date: { start: isoDate } } : { date: null },
      "Monto": amount != null && Number.isFinite(amount) ? { number: Math.abs(amount) } : { number: null },
      "Mes": { rich_text: [{ text: { content: month } }] },
    },
  });
}
