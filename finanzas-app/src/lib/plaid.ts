import {
  currentMonthKey,
  getRecurrentesRaw,
  markRecurrenteCobrado,
  type Recurrente,
} from "./notion";

// Plaid REST API. Auth = client_id + secret in the JSON body (no certificates).
// Sandbox for testing; production for real data (development was deprecated).
const ENV = process.env.PLAID_ENV ?? "sandbox";
const BASE =
  ENV === "production" ? "https://production.plaid.com" : "https://sandbox.plaid.com";
const CLIENT_ID = process.env.PLAID_CLIENT_ID;
const SECRET = process.env.PLAID_SECRET;

async function plaidPost<T>(path: string, body: any): Promise<T> {
  if (!CLIENT_ID || !SECRET) throw new Error("PLAID_CLIENT_ID / PLAID_SECRET no configurados");
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: CLIENT_ID, secret: SECRET, ...body }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (json as any)?.error_message || (json as any)?.error_code || `Plaid ${res.status}`
    );
  }
  return json as T;
}

// ---- Link / enrollment ------------------------------------------------------
export async function createLinkToken(): Promise<string> {
  const json = await plaidPost<any>("/link/token/create", {
    client_name: "Finanzas",
    language: "es",
    country_codes: ["US"],
    user: { client_user_id: "samanta" },
    products: ["transactions"],
  });
  return json.link_token as string;
}

export async function exchangePublicToken(publicToken: string): Promise<string> {
  const json = await plaidPost<any>("/item/public_token/exchange", {
    public_token: publicToken,
  });
  return json.access_token as string;
}

// ---- transactions -----------------------------------------------------------
type PlaidTxn = {
  transaction_id: string;
  account_id: string;
  date: string; // YYYY-MM-DD
  name: string;
  merchant_name?: string | null;
  amount: number; // POSITIVE = money out (a charge) in Plaid
  personal_finance_category?: { primary?: string } | null;
  category?: string[] | null; // categoría vieja de Plaid (fallback)
  // Cuando un cargo pendiente se postea, Plaid le da un id NUEVO y referencia el
  // id pendiente aquí. Se usa para no perder la categoría/recurrente asignados.
  pending_transaction_id?: string | null;
};

// Solo mostramos en Banco la cuenta principal (checking). La otra confunde.
const MAIN_ACCOUNT_MASK = process.env.PLAID_MAIN_ACCOUNT_MASK ?? "5244";

// Categorías en español que se muestran y se pueden elegir.
export const CATEGORIAS = [
  "Comida",
  "Entretenimiento",
  "Transporte",
  "Compras",
  "Servicios",
  "Salud",
  "Cuidado personal",
  "Hogar",
  "Viajes",
  "Préstamos",
  "Transferencias",
  "Pagos",
  "Comisiones",
  "Otros",
] as const;

const PFC_ES: Record<string, string> = {
  FOOD_AND_DRINK: "Comida",
  ENTERTAINMENT: "Entretenimiento",
  TRANSPORTATION: "Transporte",
  TRAVEL: "Viajes",
  GENERAL_MERCHANDISE: "Compras",
  PERSONAL_CARE: "Cuidado personal",
  MEDICAL: "Salud",
  RENT_AND_UTILITIES: "Servicios",
  HOME_IMPROVEMENT: "Hogar",
  GENERAL_SERVICES: "Servicios",
  LOAN_PAYMENTS: "Préstamos",
  BANK_FEES: "Comisiones",
  TRANSFER_OUT: "Transferencias",
  TRANSFER_IN: "Transferencias",
  INCOME: "Otros",
  GOVERNMENT_AND_NON_PROFIT: "Otros",
};

const LEGACY_ES: Record<string, string> = {
  "Food and Drink": "Comida",
  Restaurants: "Comida",
  Travel: "Viajes",
  Transportation: "Transporte",
  Transfer: "Transferencias",
  Payment: "Pagos",
  Shops: "Compras",
  Recreation: "Entretenimiento",
  Service: "Servicios",
  Healthcare: "Salud",
  "Bank Fees": "Comisiones",
};

// Categoría automática (en español) de una transacción de Plaid.
function autoCategoria(t: PlaidTxn): string {
  const pfc = t.personal_finance_category?.primary;
  if (pfc && PFC_ES[pfc]) return PFC_ES[pfc];
  const legacy = t.category?.[0];
  if (legacy && LEGACY_ES[legacy]) return LEGACY_ES[legacy];
  return "Otros";
}

// One token per connected bank. PLAID_ACCESS_TOKEN can hold several, separated
// by comma or whitespace, so more than one bank shows up.
function accessTokens(): string[] {
  const raw = process.env.PLAID_ACCESS_TOKEN;
  if (!raw) throw new Error("PLAID_ACCESS_TOKEN no configurado (conecta el banco primero)");
  const list = raw.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);
  if (!list.length) throw new Error("PLAID_ACCESS_TOKEN vacío");
  return list;
}

function todayET(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Suma n días a una fecha YYYY-MM-DD.
function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

type PlaidAccount = { account_id: string; name?: string; official_name?: string; mask?: string };

// Último día de un mes YYYY-MM, como YYYY-MM-DD.
function lastDayOfMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

async function getMonthCharges(
  refresh = false,
  month: string = currentMonthKey(),
): Promise<{
  charges: PlaidTxn[];
  accounts: number;
  accountNames: Record<string, string>;
  accountMask: Record<string, string>;
}> {
  const esActual = month === currentMonthKey();
  const start = `${month}-01`;
  // Mes actual: hasta hoy+1 (colchón para pendientes). Mes pasado: fin de mes.
  const end = esActual ? addDays(todayET(), 1) : lastDayOfMonth(month);
  const tokens = accessTokens();
  const all: PlaidTxn[] = [];
  const accountNames: Record<string, string> = {};
  const accountMask: Record<string, string> = {};
  // Solo tiene sentido forzar sincronización para el mes actual.
  if (refresh && esActual) {
    await Promise.all(
      tokens.map((token) =>
        plaidPost<any>("/transactions/refresh", { access_token: token }).catch(() => {})
      )
    );
  }
  // One Plaid item (bank) per token — pull each and merge.
  for (const token of tokens) {
    let offset = 0;
    // paginate (500/page) until we've pulled every transaction in the window
    for (let guard = 0; guard < 20; guard++) {
      const json = await plaidPost<any>("/transactions/get", {
        access_token: token,
        start_date: start,
        end_date: end,
        options: { count: 500, offset, include_personal_finance_category: true },
      });
      const txns: PlaidTxn[] = json.transactions ?? [];
      all.push(...txns);
      for (const a of (json.accounts ?? []) as PlaidAccount[]) {
        const base = (a.name || a.official_name || "Cuenta").trim();
        // Plaid's name sometimes already ends in the last digits — don't repeat them.
        accountNames[a.account_id] =
          a.mask && !base.includes(a.mask) ? `${base} ••${a.mask}` : base;
        if (a.mask) accountMask[a.account_id] = a.mask;
      }
      const total = json.total_transactions ?? offset + txns.length;
      offset += txns.length;
      if (txns.length === 0 || offset >= total) break;
    }
  }
  // charges = money out = positive amount in Plaid
  return {
    charges: all.filter((t) => Number(t.amount) > 0),
    accounts: countAccounts(all),
    accountNames,
    accountMask,
  };
}

function countAccounts(txns: PlaidTxn[]): number {
  return new Set(txns.map((t) => t.account_id)).size;
}

// ---- balances ---------------------------------------------------------------
export type AccountBalance = {
  id: string;
  name: string;
  type: string | null;
  available: number | null;
  current: number | null;
};

// Current balance of every connected account (all banks in PLAID_ACCESS_TOKEN).
export async function getAccountBalances(): Promise<AccountBalance[]> {
  const tokens = accessTokens();
  const out: AccountBalance[] = [];
  for (const token of tokens) {
    let json: any;
    try {
      // Pide a Plaid un saldo no más viejo que 1h: si el cacheado es más viejo,
      // fuerza a Plaid a traer el saldo actual del banco (no el congelado).
      json = await plaidPost<any>("/accounts/balance/get", {
        access_token: token,
        options: { min_last_updated_datetime: new Date(Date.now() - 60 * 60 * 1000).toISOString() },
      });
    } catch {
      // Si el banco no soporta esa opción, pide el saldo normal.
      json = await plaidPost<any>("/accounts/balance/get", { access_token: token });
    }
    for (const a of (json.accounts ?? []) as any[]) {
      const base = (a.name || a.official_name || "Cuenta").trim();
      const name = a.mask && !base.includes(a.mask) ? `${base} ••${a.mask}` : base;
      out.push({
        id: a.account_id,
        name,
        type: a.subtype || a.type || null,
        available: a.balances?.available ?? null,
        current: a.balances?.current ?? null,
      });
    }
  }
  return out;
}

// Month's charges for the client (manual assignment tab), newest first.
export type MonthTxn = {
  id: string;
  date: string;
  name: string;
  amount: number;
  account: string;
  category: string; // categoría automática (en español)
  pendingId: string | null; // id del cargo pendiente del que vino (si aplica)
};
export async function getMonthTransactions(month: string = currentMonthKey()): Promise<MonthTxn[]> {
  const { charges, accountNames, accountMask } = await getMonthCharges(true, month);
  return charges
    // Solo la cuenta principal (checking ...5244); la otra confunde.
    .filter((t) => accountMask[t.account_id] === MAIN_ACCOUNT_MASK)
    .map((t) => ({
      id: t.transaction_id,
      date: t.date,
      name: (t.merchant_name || t.name || "—").trim(),
      amount: Math.abs(Number(t.amount)),
      account: accountNames[t.account_id] || "Cuenta",
      category: autoCategoria(t),
      pendingId: t.pending_transaction_id ?? null,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

// ---- matching helpers -------------------------------------------------------
function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
const STOP = new Set([
  "de", "del", "la", "el", "los", "las", "y", "the", "inc", "llc", "com",
  "app", "mensual", "anual", "pago", "cargo", "wf", "en",
]);
function tokens(name: string): string[] {
  return norm(name).split(" ").filter((t) => t.length >= 3 && !STOP.has(t));
}
function txnText(t: PlaidTxn): string {
  return norm(`${t.name ?? ""} ${t.merchant_name ?? ""}`);
}
// Tight: the charge amount basically equals the expected amount.
function amountMatch(expected: number | null, amt: number): boolean {
  if (expected == null) return false;
  return Math.abs(amt - expected) <= Math.max(0.75, expected * 0.02);
}
// Looser "in the ballpark": used to guard name matches so a wildly different
// amount (e.g. $400 vs $299.79) never matches just because a word coincides.
function amountNear(expected: number | null, amt: number): boolean {
  if (expected == null) return false;
  return Math.abs(amt - expected) <= Math.max(2, expected * 0.2);
}

// ---- sync -------------------------------------------------------------------
export type SyncMarcada = { name: string; amount: number; date: string; via: "monto" | "nombre" };
export type SyncSummary = {
  cuentas: number;
  transacciones: number;
  marcadas: SyncMarcada[];
  yaEstaban: number;
  pendientes: string[];
  alertas: { name: string; amount: number; date: string }[];
};

export async function syncPlaid(): Promise<SyncSummary> {
  const { charges, accounts } = await getMonthCharges();
  const recs: Recurrente[] = await getRecurrentesRaw();
  const activas = recs.filter((r) => r.estado === "Activa");
  const canceladas = recs.filter((r) => r.estado === "Cancelada");

  const used = new Set<string>();
  const marcadas: SyncMarcada[] = [];
  const pendientes: string[] = [];
  let yaEstaban = 0;

  for (const r of activas) {
    if (r.listoMes) {
      yaEstaban++;
      continue;
    }
    const rtoks = tokens(r.name);
    const cands = charges.filter((t) => !used.has(t.transaction_id));

    let match = cands.find((t) => amountMatch(r.monto, Math.abs(Number(t.amount))));
    let via: "monto" | "nombre" = "monto";
    // Name match only counts when the amount is also in the ballpark, so a
    // shared word (e.g. "Westlake", "Apple") can't mark the wrong charge.
    if (!match && rtoks.length) {
      match = cands.find((t) => {
        const amt = Math.abs(Number(t.amount));
        if (!amountNear(r.monto, amt)) return false;
        const tt = txnText(t);
        return rtoks.some((tok) => tt.includes(tok));
      });
      if (match) via = "nombre";
    }

    if (match) {
      used.add(match.transaction_id);
      const amt = Math.abs(Number(match.amount));
      await markRecurrenteCobrado(r.id, match.date, amt);
      marcadas.push({ name: r.name, amount: amt, date: match.date, via });
    } else {
      pendientes.push(r.name);
    }
  }

  const alertas: SyncSummary["alertas"] = [];
  for (const c of canceladas) {
    const ctoks = tokens(c.name);
    const hit = charges.find((t) => {
      if (used.has(t.transaction_id)) return false;
      const amt = Math.abs(Number(t.amount));
      const byAmt = amountMatch(c.monto, amt);
      const byName =
        amountNear(c.monto, amt) &&
        ctoks.length > 0 &&
        ctoks.some((tok) => txnText(t).includes(tok));
      return byAmt || byName;
    });
    if (hit) alertas.push({ name: c.name, amount: Math.abs(Number(hit.amount)), date: hit.date });
  }

  return {
    cuentas: accounts,
    transacciones: charges.length,
    marcadas,
    yaEstaban,
    pendientes,
    alertas,
  };
}
