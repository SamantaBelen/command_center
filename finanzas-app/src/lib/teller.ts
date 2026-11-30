import https from "node:https";
import {
  currentMonthKey,
  getRecurrentesRaw,
  markRecurrenteCobrado,
  type Recurrente,
} from "./notion";

// Teller REST API. Auth = access_token (HTTP Basic, token as username) over
// mutual TLS (client cert + key). In the "sandbox" environment no cert is
// needed; "development"/"production" require the cert Teller issues.
const BASE = "https://api.teller.io";

type TellerAccount = {
  id: string;
  name?: string;
  last_four?: string;
  institution?: { name?: string };
};
type TellerTxn = {
  id: string;
  account_id: string;
  date: string; // YYYY-MM-DD
  description?: string;
  amount: string; // signed string; negative = money out (a charge)
  details?: { category?: string | null; counterparty?: { name?: string | null } | null };
};

// PEM values stored in env vars arrive with literal "\n"; restore real newlines.
function pem(v: string | undefined): string | undefined {
  return v ? v.replace(/\\n/g, "\n") : undefined;
}

function tellerGet<T>(path: string): Promise<T> {
  const token = process.env.TELLER_ACCESS_TOKEN;
  if (!token) return Promise.reject(new Error("TELLER_ACCESS_TOKEN no configurado"));
  const cert = pem(process.env.TELLER_CERT);
  const key = pem(process.env.TELLER_KEY);
  const auth = Buffer.from(`${token}:`).toString("base64");
  return new Promise<T>((resolve, reject) => {
    const req = https.request(
      `${BASE}${path}`,
      {
        method: "GET",
        headers: { Authorization: `Basic ${auth}`, Accept: "application/json" },
        ...(cert && key ? { cert, key } : {}),
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          const sc = res.statusCode ?? 0;
          if (sc >= 200 && sc < 300) {
            try {
              resolve(JSON.parse(data) as T);
            } catch {
              reject(new Error("Respuesta no-JSON de Teller"));
            }
          } else {
            reject(new Error(`Teller ${sc}: ${data.slice(0, 200)}`));
          }
        });
      },
    );
    req.on("error", reject);
    req.setTimeout(20000, () => req.destroy(new Error("Teller timeout")));
    req.end();
  });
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
function txnText(t: TellerTxn): string {
  return norm(`${t.description ?? ""} ${t.details?.counterparty?.name ?? ""}`);
}
function amountMatch(expected: number | null, amt: number): boolean {
  if (expected == null) return false;
  return Math.abs(amt - expected) <= Math.max(0.75, expected * 0.02);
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

export async function syncTeller(): Promise<SyncSummary> {
  const month = currentMonthKey();
  const accounts = await tellerGet<TellerAccount[]>("/accounts");

  const charges: TellerTxn[] = [];
  for (const a of accounts) {
    const txns = await tellerGet<TellerTxn[]>(`/accounts/${a.id}/transactions?count=500`);
    for (const t of txns) {
      if (t.date?.slice(0, 7) === month && Number(t.amount) < 0) charges.push(t);
    }
  }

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
    const cands = charges.filter((t) => !used.has(t.id));

    // 1) amount match (strong signal)
    let match = cands.find((t) => amountMatch(r.monto, Math.abs(Number(t.amount))));
    let via: "monto" | "nombre" = "monto";

    // 2) name-token match (fallback)
    if (!match && rtoks.length) {
      match = cands.find((t) => {
        const tt = txnText(t);
        return rtoks.some((tok) => tt.includes(tok));
      });
      if (match) via = "nombre";
    }

    if (match) {
      used.add(match.id);
      const amt = Math.abs(Number(match.amount));
      await markRecurrenteCobrado(r.id, match.date, amt);
      marcadas.push({ name: r.name, amount: amt, date: match.date, via });
    } else {
      pendientes.push(r.name);
    }
  }

  // alertas: a charge that looks like a CANCELLED recurrente = possible unwanted charge
  const alertas: SyncSummary["alertas"] = [];
  for (const c of canceladas) {
    const ctoks = tokens(c.name);
    const hit = charges.find((t) => {
      if (used.has(t.id)) return false;
      const amt = Math.abs(Number(t.amount));
      const byAmt = amountMatch(c.monto, amt);
      const byName = ctoks.length > 0 && ctoks.some((tok) => txnText(t).includes(tok));
      return byAmt || byName;
    });
    if (hit) alertas.push({ name: c.name, amount: Math.abs(Number(hit.amount)), date: hit.date });
  }

  return {
    cuentas: accounts.length,
    transacciones: charges.length,
    marcadas,
    yaEstaban,
    pendientes,
    alertas,
  };
}
