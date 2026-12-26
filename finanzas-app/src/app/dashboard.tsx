"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  FinanceData,
  Recurrente,
  PersonDebt,
  PersonDebtItem,
  SavingsGoal,
} from "@/lib/notion";
import PlaidPanel from "./plaid-panel";

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGO = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MESES[(m || 1) - 1]} ${y}`;
}
// Current month ("YYYY-MM" and a long label), in Eastern — matches how the
// server decides "este mes" for recurrentes.
function currentMonthKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}
function monthLabelLong(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  const name = MESES_LARGO[(m || 1) - 1];
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}
const money = (n: number | null | undefined) =>
  (n ?? 0).toLocaleString("es-US", { style: "currency", currency: "USD" });

const diaMes = (d: string | null | undefined) => {
  if (!d) return "";
  const [, m, day] = d.split("-").map(Number);
  return `${day} ${MESES[(m || 1) - 1]}`;
};

type Tab = "inicio" | "recurrentes" | "banco" | "deudas";

export default function Dashboard({ data }: { data: FinanceData }) {
  const [tab, setTab] = useState<Tab>("inicio");
  // Remember the last tab so a refresh/reload (e.g. after Sincronizar) returns
  // here instead of jumping back to Inicio.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("fin_tab") as Tab | null;
      if (saved && saved !== "inicio") setTab(saved);
    } catch {}
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("fin_tab", tab);
    } catch {}
  }, [tab]);

  const [recs, setRecs] = useState(data.recurrentes);
  const [people, setPeople] = useState<PersonDebt[]>(data.peopleDebts);
  const [savings, setSavings] = useState<SavingsGoal[]>(data.savings);

  async function toggleRec(r: Recurrente) {
    const done = !r.listoMes;
    const patch = (x: Recurrente) => (x.id === r.id ? { ...x, listoMes: done } : x);
    setRecs((cur) => ({ ...cur, mensual: cur.mensual.map(patch), anual: cur.anual.map(patch) }));
    try {
      const res = await fetch("/api/recurrente", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: r.id, done }),
      });
      if (!res.ok) throw new Error();
    } catch {
      const revert = (x: Recurrente) => (x.id === r.id ? { ...x, listoMes: !done } : x);
      setRecs((cur) => ({ ...cur, mensual: cur.mensual.map(revert), anual: cur.anual.map(revert) }));
    }
  }

  return (
    <main className="fin">
      <header className="fin-head">
        <h1>💰 Finanzas</h1>
        <span className="fin-month">{monthLabelLong(currentMonthKey())}</span>
      </header>

      <nav className="fin-tabs">
        <button className={tab === "inicio" ? "on" : ""} onClick={() => setTab("inicio")}>Inicio</button>
        <button className={tab === "recurrentes" ? "on" : ""} onClick={() => setTab("recurrentes")}>Recurr.</button>
        <button className={tab === "banco" ? "on" : ""} onClick={() => setTab("banco")}>Banco</button>
        <button className={tab === "deudas" ? "on" : ""} onClick={() => setTab("deudas")}>Metas/Deudas</button>
      </nav>

      {tab === "inicio" && (
        <HomeTab recs={recs} people={people} savings={savings} onGo={setTab} />
      )}
      {tab === "recurrentes" && <RecurrentesTab recs={recs} onToggle={toggleRec} />}
      {tab === "banco" && <MovimientosTab recs={recs} setRecs={setRecs} />}
      {tab === "deudas" && (
        <DeudasTab
          people={people}
          setPeople={setPeople}
          savings={savings}
          setSavings={setSavings}
        />
      )}
    </main>
  );
}

function HomeTab({
  recs,
  people,
  savings,
  onGo,
}: {
  recs: FinanceData["recurrentes"];
  people: PersonDebt[];
  savings: SavingsGoal[];
  onGo: (t: Tab) => void;
}) {
  // Recurrentes (fijo mensual)
  const totalMes = recs.totalMensual;
  const pagadoMes = recs.mensual.filter((r) => r.listoMes).reduce((s, r) => s + (r.monto ?? 0), 0);
  const faltanMes = Math.max(0, totalMes - pagadoMes);
  const listasMes = recs.mensual.filter((r) => r.listoMes).length;

  // Deudas marcadas "este mes" (📅): pagado / total marcado, y cuánto falta.
  const marcadas = people.flatMap((p) => p.items).filter((it) => it.esteMes);
  const marcadoTotal = marcadas.reduce((s, it) => s + it.monto, 0);
  const pagadoMarcado = marcadas.filter((it) => it.pagado).reduce((s, it) => s + it.monto, 0);
  const deudasFaltan = marcadoTotal - pagadoMarcado;
  const nPagadasMarcadas = marcadas.filter((it) => it.pagado).length;
  const totalDeudas = people.reduce((s, p) => s + p.total, 0);

  // Metas: aporte planeado este mes + progreso general.
  const ahorrado = savings.reduce((s, g) => s + (g.current ?? 0), 0);
  const metaTotal = savings.reduce((s, g) => s + (g.target ?? 0), 0);
  const aporteEsteMes = savings.reduce((s, g) => s + (g.aporteMes ?? 0), 0);
  const nMetasMes = savings.filter((g) => (g.aporteMes ?? 0) > 0).length;

  // Total del mes = recurrentes + deudas marcadas + aportes de metas.
  const planTotal = totalMes + marcadoTotal + aporteEsteMes;
  const pagadoTotal = pagadoMes + pagadoMarcado; // las metas aún no tienen "pagado"
  const faltaTotal = faltanMes + deudasFaltan + aporteEsteMes;

  return (
    <section className="fin-sec">
      {/* Total del mes (destacado) */}
      <div className="fin-card fin-home-card fin-home-total">
        <div className="fin-home-card-top">
          <span className="fin-home-card-title">💰 Total este mes</span>
        </div>
        <div className="fin-home-card-amt">
          {money(faltaTotal)} <span className="fin-muted">a pagar</span>
        </div>
        <Bar pct={planTotal ? (pagadoTotal / planTotal) * 100 : 0} />
        <span className="fin-hint" style={{ marginTop: 6 }}>
          cubierto {money(pagadoTotal)} de {money(planTotal)}
        </span>
      </div>

      {/* Cuentas del banco + conectar */}
      <AccountsCard />

      {/* Recurrentes */}
      <button className="fin-card fin-home-card" onClick={() => onGo("recurrentes")}>
        <div className="fin-home-card-top">
          <span className="fin-home-card-title">🔁 Recurrentes</span>
          <span className="fin-home-chev">›</span>
        </div>
        <div className="fin-home-card-amt">
          {money(pagadoMes)} <span className="fin-muted">/ {money(totalMes)}</span>
        </div>
        <Bar pct={totalMes ? (pagadoMes / totalMes) * 100 : 0} tone="gold" />
        <span className="fin-hint" style={{ marginTop: 6 }}>
          {listasMes}/{recs.mensual.length} pagadas · faltan {money(faltanMes)}
        </span>
      </button>

      {/* Deudas este mes */}
      <button className="fin-card fin-home-card" onClick={() => onGo("deudas")}>
        <div className="fin-home-card-top">
          <span className="fin-home-card-title">🧾 Deudas este mes</span>
          <span className="fin-home-chev">›</span>
        </div>
        <div className="fin-home-card-amt">
          {money(pagadoMarcado)} <span className="fin-muted">/ {money(marcadoTotal)}</span>
        </div>
        <Bar pct={marcadoTotal ? (pagadoMarcado / marcadoTotal) * 100 : 0} tone="gold" />
        <span className="fin-hint" style={{ marginTop: 6 }}>
          {marcadas.length > 0
            ? `${nPagadasMarcadas}/${marcadas.length} pagadas · faltan ${money(deudasFaltan)}`
            : totalDeudas > 0
            ? `Marca cuáles pagar este mes (📅) · ${money(totalDeudas)} en total`
            : "No le debes nada a nadie 🎉"}
        </span>
      </button>

      {/* Metas este mes */}
      <button className="fin-card fin-home-card" onClick={() => onGo("deudas")}>
        <div className="fin-home-card-top">
          <span className="fin-home-card-title">🎯 Metas este mes</span>
          <span className="fin-home-chev">›</span>
        </div>
        <div className="fin-home-card-amt">
          {money(aporteEsteMes)} <span className="fin-muted">este mes</span>
        </div>
        <Bar pct={metaTotal ? (ahorrado / metaTotal) * 100 : 0} tone="gold" />
        <span className="fin-hint" style={{ marginTop: 6 }}>
          {savings.length === 0
            ? "Sin metas activas."
            : `ahorrado ${money(ahorrado)} / ${money(metaTotal)} · ${nMetasMes} con aporte`}
        </span>
      </button>
    </section>
  );
}

type AccountBalance = {
  id: string;
  name: string;
  type: string | null;
  available: number | null;
  current: number | null;
};

function AccountsCard() {
  const [accounts, setAccounts] = useState<AccountBalance[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string>("");

  async function load() {
    setLoading(true);
    setErr("");
    try {
      const r = await fetch("/api/plaid/accounts", { cache: "no-store" });
      const d = await r.json();
      setAccounts((d.accounts as AccountBalance[]) ?? []);
      if (d.error) setErr(String(d.error));
      setUpdatedAt(
        new Date().toLocaleTimeString("es-US", { hour: "numeric", minute: "2-digit" })
      );
    } catch {
      setAccounts([]);
      setErr("No se pudo conectar");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  // Preferir el "disponible" (lo que ves en el banco) y caer al actual.
  const bal = (a: AccountBalance) => a.available ?? a.current ?? 0;
  const total = (accounts ?? []).reduce((s, a) => s + bal(a), 0);

  return (
    <div className="fin-card fin-home-card fin-home-accounts">
      <div className="fin-home-card-top">
        <span className="fin-home-card-title">🏦 Cuentas</span>
        <button
          className="fin-tx-refresh"
          onClick={load}
          disabled={loading}
          aria-label="Actualizar saldos"
        >
          ↻
        </button>
      </div>

      {loading && !accounts && <p className="fin-muted" style={{ marginTop: 6 }}>Cargando saldos…</p>}

      {accounts && accounts.length > 0 && (
        <>
          <div className="fin-home-card-amt">{money(total)} <span className="fin-muted">en total</span></div>
          <ul className="fin-acct-list">
            {accounts.map((a) => (
              <li key={a.id} className="fin-acct-row">
                <span className="fin-acct-name">{a.name}</span>
                <span className="fin-acct-bal">{money(bal(a))}</span>
              </li>
            ))}
          </ul>
          {updatedAt && (
            <p className="fin-hint" style={{ marginTop: 8 }}>Actualizado {updatedAt}</p>
          )}
        </>
      )}

      {accounts && accounts.length === 0 && !loading && !err && (
        <p className="fin-hint" style={{ marginTop: 6 }}>
          Conecta tu banco para ver los saldos.
        </p>
      )}

      {err && (
        <p className="fin-upload-err" style={{ marginTop: 6 }}>
          No se pudieron actualizar los saldos: {err}
        </p>
      )}

      <div style={{ marginTop: 10 }}>
        <PlaidPanel onConnected={load} />
      </div>
    </div>
  );
}

function RecurrentesTab({
  recs,
  onToggle,
}: {
  recs: FinanceData["recurrentes"];
  onToggle: (r: Recurrente) => void;
}) {
  // Cuánto de lo que debo cada mes (fijo mensual) ya está pagado, en dólares.
  const totalMes = recs.totalMensual;
  const pagadoMes = useMemo(
    () => recs.mensual.filter((r) => r.listoMes).reduce((s, r) => s + (r.monto ?? 0), 0),
    [recs]
  );
  const listasMes = recs.mensual.filter((r) => r.listoMes).length;

  return (
    <section className="fin-sec">
      <div className="fin-card fin-sum">
        <div className="fin-sum-top">
          <span className="fin-label">Pagado en {monthLabelLong(currentMonthKey())}</span>
          <span className="fin-sum-amt">
            {money(pagadoMes)} <span className="fin-muted">/ {money(totalMes)}</span>
            <span className="fin-count">{listasMes}/{recs.mensual.length}</span>
          </span>
        </div>
        <Bar pct={totalMes ? (pagadoMes / totalMes) * 100 : 0} tone="gold" />
        <span className="fin-hint" style={{ marginTop: 2 }}>
          Faltan {money(Math.max(0, totalMes - pagadoMes))} · toca una para marcarla ✓
        </span>
      </div>

      <h2 className="fin-h2">Mensuales</h2>
      <ul className="fin-list">
        {recs.mensual.map((x) => (
          <RecRow key={x.id} r={x} onToggle={onToggle} />
        ))}
        {recs.mensual.length === 0 && <p className="fin-muted">—</p>}
      </ul>

      {recs.anual.length > 0 && (
        <>
          <h2 className="fin-h2">Anuales / otras</h2>
          <ul className="fin-list">
            {recs.anual.map((x) => (
              <RecRow key={x.id} r={x} onToggle={onToggle} />
            ))}
          </ul>
        </>
      )}

      {recs.canceladas.length > 0 && (
        <>
          <h2 className="fin-h2">Canceladas · no deberían reaparecer</h2>
          <div className="fin-cancel">
            {recs.canceladas.map((x) => (
              <span key={x.id} className="fin-cancel-pill">{x.name}</span>
            ))}
          </div>
          <p className="fin-hint">Si alguna de estas reaparece en el banco, es un cargo no deseado.</p>
        </>
      )}
    </section>
  );
}

function RecRow({ r, onToggle }: { r: Recurrente; onToggle: (r: Recurrente) => void }) {
  return (
    <li>
      <button className={`fin-rec tappable ${r.listoMes ? "done" : ""}`} onClick={() => onToggle(r)}>
        <span className={`fin-check ${r.listoMes ? "on" : ""}`}>{r.listoMes ? "✓" : ""}</span>
        <div className="fin-rec-main">
          <span className="fin-rec-name">{r.name}</span>
          <span className="fin-rec-when">
            {r.listoMes ? "Listo este mes" : r.cuando || "Pendiente"}
            {r.listoMes && r.txId && (r.ultimoCobro || r.ultimoMonto != null) && (
              <span className="fin-tx-link">
                {" "}🔗 {r.ultimoCobro ? `${diaMes(r.ultimoCobro)} · ` : ""}
                {money(Math.abs(r.ultimoMonto ?? 0))}
              </span>
            )}
            {r.priceChanged && <span className="fin-price"> · subió</span>}
          </span>
        </div>
        <span className="fin-rec-amt">{money(r.monto)}</span>
      </button>
    </li>
  );
}

function UploadActivity() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [msg, setMsg] = useState("");

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setStatus("sending");
    setMsg("");
    try {
      const csv = await f.text();
      const res = await fetch("/api/upload-activity", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ csv }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "error");
      setStatus("sent");
    } catch (err: any) {
      setStatus("error");
      setMsg(err?.message ?? "error");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="fin-upload">
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv,text/plain"
        style={{ display: "none" }}
        onChange={onFile}
      />
      <button
        className="fin-upload-btn"
        onClick={() => fileRef.current?.click()}
        disabled={status === "sending"}
      >
        {status === "sending" ? "Enviando…" : "⬆️  Subir CSV (Pichincha u otro banco)"}
      </button>
      {status === "sent" && (
        <p className="fin-upload-ok">
          Enviado ✓ · la routine está procesando. Te llega un push con el resumen.
        </p>
      )}
      {status === "error" && <p className="fin-upload-err">No se pudo enviar: {msg}</p>}
    </div>
  );
}

function MesTab({ data }: { data: FinanceData }) {
  const b = data.budget;
  const bal = data.balances;
  return (
    <section className="fin-sec">
      {b ? (
        <>
          <div className="fin-card fin-sum">
            <div className="fin-sum-top">
              <span className="fin-label">Presupuesto · {monthLabel(b.month)}</span>
              <span className="fin-sum-amt">
                {money(b.spent)} <span className="fin-muted">/ {money(b.planned)}</span>
              </span>
            </div>
            <Bar pct={b.planned > 0 ? (b.spent / b.planned) * 100 : 0} />
          </div>
          <ul className="fin-list">
            {b.rows.map((r) => (
              <li key={r.category} className="fin-cat">
                <div className="fin-cat-top">
                  <span className="fin-cat-name">{r.category}</span>
                  <span className="fin-cat-amt">
                    {money(r.spent)} <span className="fin-muted">/ {money(r.planned)}</span>
                  </span>
                </div>
                <Bar pct={r.pct} />
                <div className={`fin-cat-rem ${r.remaining < 0 ? "neg" : "pos"}`}>
                  {r.remaining < 0
                    ? `${money(Math.abs(r.remaining))} sobre el límite`
                    : `${money(r.remaining)} disponible`}
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="fin-muted">Sin presupuesto cargado todavía.</p>
      )}

      {bal && bal.rows.length > 0 && (
        <>
          <h2 className="fin-h2">Saldos · {monthLabel(bal.month)}</h2>
          <ul className="fin-list">
            {bal.rows.map((r, i) => (
              <li key={i} className="fin-card fin-bal">
                <div className="fin-bal-top">
                  <span className="fin-bal-name">{r.name}</span>
                  <span className="fin-bal-amt">{money(r.real)}</span>
                </div>
                <div className={`fin-chip ${r.ok ? "ok" : "warn"}`}>
                  {r.ok ? "✅ Cuadra" : `⚠️ Revisar · dif ${money(r.diferencia)}`}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function DeudasTab({
  people,
  setPeople,
  savings,
  setSavings,
}: {
  people: PersonDebt[];
  setPeople: React.Dispatch<React.SetStateAction<PersonDebt[]>>;
  savings: SavingsGoal[];
  setSavings: React.Dispatch<React.SetStateAction<SavingsGoal[]>>;
}) {
  const totalDebo = useMemo(() => people.reduce((s, p) => s + p.total, 0), [people]);
  const deudasEsteMes = useMemo(
    () =>
      people
        .flatMap((p) => p.items)
        .filter((it) => it.esteMes && !it.pagado)
        .reduce((s, it) => s + it.monto, 0),
    [people]
  );
  const nombres = useMemo(
    () => Array.from(new Set(people.map((p) => p.persona))).sort(),
    [people]
  );

  const withTotals = (items: PersonDebtItem[]) =>
    items.reduce((s, it) => s + (it.pagado ? 0 : it.monto), 0);

  function patchItem(persona: string, itemId: string, patch: Partial<PersonDebtItem>) {
    setPeople((cur) =>
      cur.map((p) =>
        p.persona !== persona
          ? p
          : (() => {
              const items = p.items.map((x) => (x.id === itemId ? { ...x, ...patch } : x));
              return { ...p, items, total: withTotals(items) };
            })()
      )
    );
  }

  async function post(body: any): Promise<boolean> {
    try {
      const res = await fetch("/api/deuda-persona", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function togglePaid(persona: string, item: PersonDebtItem) {
    const pagado = !item.pagado;
    const fecha = pagado ? new Date().toLocaleDateString("en-CA") : null; // YYYY-MM-DD local
    // Al pagar, se marca "este mes" para que cuente en el Inicio.
    patchItem(persona, item.id, pagado ? { pagado, fecha, esteMes: true } : { pagado, fecha });
    if (!(await post({ op: "paid", id: item.id, pagado }))) {
      patchItem(persona, item.id, { pagado: item.pagado, fecha: item.fecha, esteMes: item.esteMes });
    }
  }

  async function toggleEsteMes(persona: string, item: PersonDebtItem) {
    const esteMes = !item.esteMes;
    patchItem(persona, item.id, { esteMes });
    if (!(await post({ op: "mes", id: item.id, esteMes }))) {
      patchItem(persona, item.id, { esteMes: item.esteMes });
    }
  }

  async function removeItem(persona: string, item: PersonDebtItem) {
    const snapshot = people;
    setPeople((cur) =>
      cur
        .map((p) =>
          p.persona !== persona
            ? p
            : (() => {
                const items = p.items.filter((x) => x.id !== item.id);
                return { ...p, items, total: withTotals(items) };
              })()
        )
        .filter((p) => p.items.length > 0)
    );
    if (!(await post({ op: "delete", id: item.id }))) setPeople(snapshot);
  }

  function addItem(persona: string, concepto: string, monto: number, id: string) {
    const item: PersonDebtItem = {
      id, concepto, monto, pagado: false, esteMes: false, fecha: null,
    };
    setPeople((cur) => {
      const existing = cur.find((p) => p.persona === persona);
      if (existing) {
        return cur.map((p) =>
          p.persona !== persona ? p : { ...p, items: [...p.items, item], total: p.total + monto }
        );
      }
      return [...cur, { persona, total: monto, items: [item] }];
    });
  }

  function setAporte(id: string, amount: number | null) {
    setSavings((cur) => cur.map((g) => (g.id === id ? { ...g, aporteMes: amount } : g)));
    fetch("/api/meta", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, aporte: amount }),
    }).catch(() => {});
  }

  function addMeta(goal: SavingsGoal) {
    setSavings((cur) => [...cur, goal]);
  }

  function deleteMeta(id: string) {
    const snapshot = savings;
    setSavings((cur) => cur.filter((g) => g.id !== id));
    fetch("/api/meta", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "delete", id }),
    })
      .then((r) => {
        if (!r.ok) throw new Error();
      })
      .catch(() => setSavings(snapshot));
  }

  return (
    <section className="fin-sec">
      <div className="fin-card fin-sum">
        <div className="fin-sum-top">
          <span className="fin-label">Le debo a la gente</span>
          <span className="fin-sum-amt">{money(totalDebo)}</span>
        </div>
        <span className="fin-hint" style={{ marginTop: 2 }}>
          A pagar este mes: <b>{money(deudasEsteMes)}</b> · 📅 marca cuáles pagar · toca el ítem para pagarlo ✓
        </span>
      </div>

      {people.map((p) => (
        <div key={p.persona} className="fin-card fin-pdebt">
          <div className="fin-pdebt-top">
            <span className="fin-pdebt-name">{p.persona}</span>
            <span className="fin-pdebt-amt">{money(p.total)}</span>
          </div>
          <ul className="fin-pdebt-items">
            {p.items.map((it) => (
              <li
                key={it.id}
                className={`fin-pitem ${it.pagado ? "pagado" : ""} ${it.esteMes ? "mes" : ""}`}
              >
                <button
                  className="fin-pitem-main"
                  onClick={() => togglePaid(p.persona, it)}
                  title={it.pagado ? "Marcar como pendiente" : "Marcar como pagado"}
                >
                  <span className={`fin-check ${it.pagado ? "on" : ""}`}>
                    {it.pagado ? "✓" : ""}
                  </span>
                  <span className="fin-pitem-concepto">
                    <span>{it.concepto}</span>
                    {it.pagado && it.fecha && (
                      <span className="fin-pitem-fecha">pagado {diaMes(it.fecha)}</span>
                    )}
                  </span>
                  <span className="fin-pitem-monto">{money(it.monto)}</span>
                </button>
                <button
                  className={`fin-pitem-mes ${it.esteMes ? "on" : ""}`}
                  onClick={() => toggleEsteMes(p.persona, it)}
                  title={it.esteMes ? "Quitar de este mes" : "Pagar este mes"}
                  aria-label="Este mes"
                >
                  📅
                </button>
                <button
                  className="fin-pitem-del"
                  onClick={() => removeItem(p.persona, it)}
                  aria-label="Borrar"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {people.length === 0 && <p className="fin-muted">No le debes nada a nadie 🎉</p>}

      <AddPersonDebt nombres={nombres} onAdded={addItem} />

      <h2 className="fin-h2">Metas de ahorro</h2>
      <ul className="fin-list">
        {savings.map((g) => (
          <MetaRow key={g.id} g={g} onSaveAporte={setAporte} onDelete={deleteMeta} />
        ))}
        {savings.length === 0 && <p className="fin-muted">Sin metas activas.</p>}
      </ul>

      <AddMeta onAdded={addMeta} />
    </section>
  );
}

function AddMeta({ onAdded }: { onAdded: (g: SavingsGoal) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [aporte, setAporte] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    const t = Number(target);
    const a = aporte.trim() === "" ? null : Number(aporte);
    if (!n || !Number.isFinite(t) || t <= 0) {
      setErr("Completa nombre y meta.");
      return;
    }
    if (a !== null && (!Number.isFinite(a) || a < 0)) {
      setErr("Aporte inválido.");
      return;
    }
    setSaving(true);
    setErr("");
    try {
      const res = await fetch("/api/meta", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "add", name: n, target: t, aporte: a }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "error");
      onAdded(data.goal as SavingsGoal);
      setName("");
      setTarget("");
      setAporte("");
      setOpen(false);
    } catch (e: any) {
      setErr(e?.message ?? "error");
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button className="fin-add-btn" onClick={() => setOpen(true)}>
        ＋ Agregar meta
      </button>
    );
  }
  return (
    <form className="fin-card fin-addform" onSubmit={submit}>
      <input
        className="fin-input"
        placeholder="Nombre de la meta"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <input
        className="fin-input"
        type="number"
        inputMode="decimal"
        step="0.01"
        placeholder="Meta ($)"
        value={target}
        onChange={(e) => setTarget(e.target.value)}
      />
      <input
        className="fin-input"
        type="number"
        inputMode="decimal"
        step="0.01"
        placeholder="Aporte este mes ($) — opcional"
        value={aporte}
        onChange={(e) => setAporte(e.target.value)}
      />
      {err && <p className="fin-upload-err">{err}</p>}
      <div className="fin-addform-actions">
        <button
          type="button"
          className="fin-add-cancel"
          onClick={() => {
            setOpen(false);
            setErr("");
          }}
        >
          Cancelar
        </button>
        <button type="submit" className="fin-add-save" disabled={saving}>
          {saving ? "Guardando…" : "Agregar"}
        </button>
      </div>
    </form>
  );
}

function MetaRow({
  g,
  onSaveAporte,
  onDelete,
}: {
  g: SavingsGoal;
  onSaveAporte: (id: string, amount: number | null) => void;
  onDelete: (id: string) => void;
}) {
  const [val, setVal] = useState(g.aporteMes != null ? String(g.aporteMes) : "");

  function commit() {
    const trimmed = val.trim();
    const amount = trimmed === "" ? null : Number(trimmed);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      setVal(g.aporteMes != null ? String(g.aporteMes) : "");
      return;
    }
    if ((amount ?? null) !== (g.aporteMes ?? null)) onSaveAporte(g.id, amount);
  }

  return (
    <li className="fin-card fin-goal">
      <div className="fin-goal-top">
        <span className="fin-goal-name">{g.name}</span>
        <div className="fin-goal-right">
          <span className="fin-goal-amt">
            {money(g.current)} <span className="fin-muted">/ {money(g.target)}</span>
          </span>
          <button
            className="fin-goal-del"
            onClick={() => onDelete(g.id)}
            aria-label="Borrar meta"
          >
            ×
          </button>
        </div>
      </div>
      <Bar pct={g.pct} tone="gold" />
      <div className="fin-goal-mes">
        <span className="fin-goal-mes-lbl">Aporte este mes</span>
        <div className="fin-goal-mes-input">
          <span className="fin-muted">$</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            placeholder="0"
            value={val}
            onChange={(e) => setVal(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
          />
        </div>
      </div>
    </li>
  );
}

function AddPersonDebt({
  nombres,
  onAdded,
}: {
  nombres: string[];
  onAdded: (persona: string, concepto: string, monto: number, id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [persona, setPersona] = useState("");
  const [concepto, setConcepto] = useState("");
  const [monto, setMonto] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = persona.trim();
    const c = concepto.trim();
    const m = Number(monto);
    if (!p || !c || !Number.isFinite(m) || m <= 0) {
      setErr("Completa persona, concepto y monto.");
      return;
    }
    setSaving(true);
    setErr("");
    try {
      const res = await fetch("/api/deuda-persona", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "add", persona: p, concepto: c, monto: m }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "error");
      onAdded(p, c, m, data.id);
      setPersona("");
      setConcepto("");
      setMonto("");
      setOpen(false);
    } catch (e: any) {
      setErr(e?.message ?? "error");
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button className="fin-add-btn" onClick={() => setOpen(true)}>
        ＋ Agregar deuda
      </button>
    );
  }
  return (
    <form className="fin-card fin-addform" onSubmit={submit}>
      <input
        list="fin-personas"
        className="fin-input"
        placeholder="Persona (ej. Mamá)"
        value={persona}
        onChange={(e) => setPersona(e.target.value)}
      />
      <datalist id="fin-personas">
        {nombres.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <input
        className="fin-input"
        placeholder="¿Qué le debes? (concepto)"
        value={concepto}
        onChange={(e) => setConcepto(e.target.value)}
      />
      <input
        className="fin-input"
        type="number"
        inputMode="decimal"
        step="0.01"
        placeholder="Monto"
        value={monto}
        onChange={(e) => setMonto(e.target.value)}
      />
      {err && <p className="fin-upload-err">{err}</p>}
      <div className="fin-addform-actions">
        <button
          type="button"
          className="fin-add-cancel"
          onClick={() => {
            setOpen(false);
            setErr("");
          }}
        >
          Cancelar
        </button>
        <button type="submit" className="fin-add-save" disabled={saving}>
          {saving ? "Guardando…" : "Agregar"}
        </button>
      </div>
    </form>
  );
}

type MonthTxn = {
  id: string;
  date: string;
  name: string;
  amount: number;
  account: string;
  category: string;
  categoryManual?: boolean;
  pendingId?: string | null;
};

const CATEGORIAS = [
  "Comida",
  "Entretenimiento",
  "Transporte",
  "Compras",
  "Servicios",
  "Salud",
  "Cuidado personal",
  "Hogar",
  "Viajes",
  "Productividad",
  "Préstamos",
  "Transferencias",
  "Pagos",
  "Comisiones",
  "Otros",
  "Ahorros",
  "Favor: me deben",
  "Favor: yo debo",
  "Favor: conciliado",
];
const CAT_AHORROS = "Ahorros";
const FAVOR_ME_DEBEN = "Favor: me deben";
const FAVOR_YO_DEBO = "Favor: yo debo";
// Un favor es cualquier categoría que empiece con "Favor" (incluye la vieja
// "Favor (me pagan)", que se trata como "me deben").
const esFavor = (c: string) => c.startsWith("Favor");
const esMeDeben = (c: string) => c === FAVOR_ME_DEBEN || c === "Favor (me pagan)";
// Ocultas de la lista y que no cuentan como gasto: ahorros y favores.
const esOculto = (c: string) => c === CAT_AHORROS || esFavor(c);

// Firmas estables de un cargo (igual que el servidor). La de monto+nombre es más
// robusta porque Plaid a veces cambia la FECHA al postearse un cargo.
const normName = (name: string) => (name || "").slice(0, 200).trim().toLowerCase();
const txSig = (date: string, name: string) => `${date}|${normName(name)}`;
const sigAmt = (amount: number, name: string) =>
  `${Math.abs(Number(amount)).toFixed(2)}|${normName(name)}`;
// "Tx firma" guarda una LISTA de firmas (una por mes), separadas por salto de línea.
const sigList = (s: string | null | undefined): string[] =>
  s ? s.split("\n").map((x) => x.trim()).filter(Boolean) : [];

function MovimientosTab({
  recs,
  setRecs,
}: {
  recs: FinanceData["recurrentes"];
  setRecs: React.Dispatch<React.SetStateAction<FinanceData["recurrentes"]>>;
}) {
  const [txns, setTxns] = useState<MonthTxn[] | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [showAhorros, setShowAhorros] = useState(false);
  const [month, setMonth] = useState(currentMonthKey());

  const shiftMonth = (ym: string, delta: number) => {
    const [y, m] = ym.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  const puedeSiguiente = month < currentMonthKey();

  async function load() {
    setLoading(true);
    setErr("");
    try {
      const res = await fetch(`/api/plaid/transactions?month=${month}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "error");
      setTxns(data.transactions as MonthTxn[]);
    } catch (e: any) {
      setErr(e?.message ?? "error");
      setTxns([]);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const activeRecs = useMemo(() => [...recs.mensual, ...recs.anual], [recs]);
  const recByTx = useMemo(() => {
    const m = new Map<string, Recurrente>();
    activeRecs.forEach((r) => {
      if (r.txId) m.set(r.txId, r);
    });
    return m;
  }, [activeRecs]);
  // Cada recurrente tiene una LISTA de firmas (una por mes); cualquiera que
  // coincida marca el cargo como de ese recurrente.
  const recBySig = useMemo(() => {
    const m = new Map<string, Recurrente>();
    activeRecs.forEach((r) => sigList(r.txSig).forEach((s) => m.set(s, r)));
    return m;
  }, [activeRecs]);
  // Recurrente asignado a un cargo: por id, por id pendiente, por firma de
  // monto+nombre (estable aunque cambie la fecha), o por fecha+nombre (lo viejo).
  const recFor = (t: MonthTxn): Recurrente | undefined =>
    recByTx.get(t.id) ??
    (t.pendingId ? recByTx.get(t.pendingId) : undefined) ??
    recBySig.get(sigAmt(t.amount, t.name)) ??
    recBySig.get(txSig(t.date, t.name));

  const esMesActual = month === currentMonthKey();

  // Auto-sana: agrega la firma monto+nombre del cargo a la lista del recurrente
  // si todavía no está, sin borrar las de otros meses.
  useEffect(() => {
    if (!txns) return;
    const done = new Set<string>();
    for (const t of txns) {
      const rec = recFor(t);
      if (!rec || done.has(rec.id)) continue;
      const nuevaSig = sigAmt(t.amount, t.name);
      const lista = sigList(rec.txSig);
      if (!lista.includes(nuevaSig)) {
        done.add(rec.id);
        const firma = [...lista, nuevaSig].join("\n");
        patchRec(rec.id, { txSig: firma, txId: t.id });
        post({ op: "assign", id: rec.id, date: t.date, amount: t.amount, txId: t.id, firma });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txns]);

  function patchRec(recId: string, patch: Partial<Recurrente>) {
    setRecs((cur) => ({
      ...cur,
      mensual: cur.mensual.map((r) => (r.id === recId ? { ...r, ...patch } : r)),
      anual: cur.anual.map((r) => (r.id === recId ? { ...r, ...patch } : r)),
    }));
  }
  function post(body: any) {
    return fetch("/api/recurrente", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {});
  }

  function assign(txn: MonthTxn, recId: string) {
    const sig = sigAmt(txn.amount, txn.name);
    // Quita este cargo del recurrente que lo tuviera (solo esa firma, no las de
    // otros meses).
    const prev = recFor(txn);
    if (prev && prev.id !== recId) {
      const firma = sigList(prev.txSig).filter((s) => s !== sig).join("\n");
      patchRec(prev.id, { txSig: firma, ...(esMesActual ? { listoMes: false, ultimoCobro: null, ultimoMonto: null, priceChanged: false } : {}) });
      post({ op: "unassign", id: prev.id, firma, date: txn.date });
    }
    if (recId) {
      const rec = activeRecs.find((r) => r.id === recId);
      const priceChanged = rec?.monto != null && Math.abs(txn.amount - rec.monto) > 0.01;
      const firma = Array.from(new Set([...sigList(rec?.txSig), sig])).join("\n");
      patchRec(recId, {
        txId: txn.id, txSig: firma,
        ...(esMesActual ? { listoMes: true, ultimoCobro: txn.date, ultimoMonto: txn.amount, priceChanged } : {}),
      });
      post({ op: "assign", id: recId, date: txn.date, amount: txn.amount, txId: txn.id, firma });
    }
  }

  function setCategory(txn: MonthTxn, cat: string) {
    setTxns((cur) =>
      (cur ?? []).map((t) =>
        t.id === txn.id ? { ...t, category: cat, categoryManual: true } : t
      )
    );
    fetch("/api/categoria", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ txId: txn.id, category: cat, name: txn.name, date: txn.date, amount: txn.amount }),
    }).catch(() => {});
  }

  const fmtDate = (d: string) => {
    const [, m, day] = d.split("-").map(Number);
    return `${day} ${MESES[(m || 1) - 1]}`;
  };

  const esRecurrente = (t: MonthTxn) => !!recFor(t);

  // Resumen del mes: gasto real por categoría (excluye ahorros y favores),
  // y dentro de cada una cuánto es de recurrentes (fijo) vs variable.
  const resumen = useMemo(() => {
    const gasto = new Map<string, { total: number; fijo: number }>();
    let ahorros = 0;
    let teDeben = 0; // favores pendientes de cobrar
    let debes = 0; // favores pendientes de pagar
    let fijoTotal = 0;
    (txns ?? []).forEach((t) => {
      const c = t.category;
      if (c === CAT_AHORROS) { ahorros += t.amount; return; }
      if (esMeDeben(c)) { teDeben += t.amount; return; }
      if (c === FAVOR_YO_DEBO) { debes += t.amount; return; }
      if (esFavor(c)) return; // conciliado u otro favor: no cuenta ni queda pendiente
      const cur = gasto.get(c) ?? { total: 0, fijo: 0 };
      cur.total += t.amount;
      if (esRecurrente(t)) { cur.fijo += t.amount; fijoTotal += t.amount; }
      gasto.set(c, cur);
    });
    const rows = [...gasto.entries()].sort((a, b) => b[1].total - a[1].total);
    const total = rows.reduce((s, [, v]) => s + v.total, 0);
    return { rows, total, ahorros, teDeben, debes, fijoTotal };
  }, [txns, recByTx]);

  // Ahorros y favores se ocultan de la lista (salvo que pidas verlos).
  const ocultos = useMemo(
    () => (txns ?? []).filter((t) => esOculto(t.category)),
    [txns]
  );
  const visibles = useMemo(
    () => (txns ?? []).filter((t) => showAhorros || !esOculto(t.category)),
    [txns, showAhorros]
  );

  return (
    <section className="fin-sec">
      <div className="fin-card fin-sum">
        <div className="fin-sum-top">
          <div className="fin-month-nav">
            <button
              className="fin-month-arrow"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              aria-label="Mes anterior"
            >
              ‹
            </button>
            <span className="fin-label">{monthLabelLong(month)}</span>
            <button
              className="fin-month-arrow"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              disabled={!puedeSiguiente}
              aria-label="Mes siguiente"
            >
              ›
            </button>
          </div>
          <button className="fin-tx-refresh" onClick={load} aria-label="Recargar">
            ↻
          </button>
        </div>
        <span className="fin-hint" style={{ marginTop: 2 }}>
          {puedeSiguiente
            ? "Mes pasado — usa las flechas para volver al actual."
            : "Asigna el recurrente y la categoría de cada cargo. · v10 (fijo por mes)"}
        </span>
      </div>

      {resumen.rows.length > 0 && (
        <div className="fin-card">
          <div className="fin-sum-top">
            <span className="fin-label">En qué gastas este mes</span>
            <span className="fin-sum-amt">{money(resumen.total)}</span>
          </div>
          {resumen.fijoTotal > 0 && (
            <span className="fin-hint" style={{ marginTop: 2 }}>
              <span className="fin-dot fijo" /> Fijo (recurrentes) {money(resumen.fijoTotal)}
              {"  ·  "}
              <span className="fin-dot var" /> Variable {money(resumen.total - resumen.fijoTotal)}
            </span>
          )}
          <ul className="fin-cat-list">
            {resumen.rows.map(([cat, v]) => (
              <li key={cat} className="fin-cat-row">
                <div className="fin-cat-top">
                  <span className="fin-cat-name">{cat}</span>
                  <span className="fin-cat-amt">
                    {money(v.total)}
                    {v.fijo > 0 && (
                      <span className="fin-cat-fijo"> · 🔁 {money(v.fijo)}</span>
                    )}
                  </span>
                </div>
                <div className="fin-catbar">
                  <div
                    className="fin-catbar-var"
                    style={{ width: `${resumen.total ? (v.total / resumen.total) * 100 : 0}%` }}
                  />
                  <div
                    className="fin-catbar-fijo"
                    style={{ width: `${resumen.total ? (v.fijo / resumen.total) * 100 : 0}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          {resumen.ahorros > 0 && (
            <div className="fin-cat-aparte">
              <span className="fin-hint">No cuenta como gasto:</span>
              <div className="fin-cat-top">
                <span className="fin-cat-name">🏦 Ahorros</span>
                <span className="fin-cat-amt">{money(resumen.ahorros)}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {(resumen.teDeben > 0 || resumen.debes > 0) && (
        <div className="fin-card">
          <span className="fin-label">🤝 Por conciliar (favores)</span>
          <div className="fin-conc">
            {resumen.teDeben > 0 && (
              <div className="fin-conc-row deben">
                <span>Te deben</span>
                <span className="fin-cat-amt">{money(resumen.teDeben)}</span>
              </div>
            )}
            {resumen.debes > 0 && (
              <div className="fin-conc-row debes">
                <span>Debes</span>
                <span className="fin-cat-amt">{money(resumen.debes)}</span>
              </div>
            )}
          </div>
          <span className="fin-hint" style={{ marginTop: 6 }}>
            Cuando se salde, cambia ese cargo a "Favor: conciliado" y sale de aquí.
          </span>
        </div>
      )}

      {loading && <p className="fin-muted">Cargando movimientos…</p>}
      {err && <p className="fin-upload-err">No se pudieron cargar: {err}</p>}
      {!loading && txns && txns.length === 0 && !err && (
        <p className="fin-muted">No hay cargos en {monthLabelLong(month)}.</p>
      )}

      {ocultos.length > 0 && (
        <button className="fin-link-btn" onClick={() => setShowAhorros((v) => !v)}>
          {showAhorros
            ? "Ocultar ahorros y favores"
            : `Ver ${ocultos.length} oculto${ocultos.length > 1 ? "s" : ""} (ahorros y favores)`}
        </button>
      )}

      {visibles.length > 0 && (
        <ul className="fin-list">
          {visibles.map((t) => {
            const assigned = recFor(t);
            return (
              <li key={t.id} className={`fin-card fin-tx ${assigned ? "asignada" : ""}`}>
                <div className="fin-tx-top">
                  <span className="fin-tx-name">{t.name}</span>
                  <span className="fin-tx-amt">{money(t.amount)}</span>
                </div>
                <div className="fin-tx-bottom">
                  <span className="fin-tx-date">
                    {fmtDate(t.date)}
                    {t.account ? <span className="fin-tx-acct">{t.account}</span> : null}
                  </span>
                  <select
                    className="fin-tx-select"
                    value={assigned?.id ?? ""}
                    onChange={(e) => assign(t, e.target.value)}
                  >
                    <option value="">— sin asignar —</option>
                    {activeRecs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} · {money(r.monto)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="fin-tx-cat">
                  <span className="fin-tx-cat-label">Categoría</span>
                  <select
                    className={`fin-tx-select ${t.categoryManual ? "manual" : ""}`}
                    value={t.category}
                    onChange={(e) => setCategory(t, e.target.value)}
                  >
                    {CATEGORIAS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Bar({ pct, tone }: { pct: number; tone?: "gold" }) {
  const clamped = Math.max(0, Math.min(100, pct));
  const over = pct > 100;
  return (
    <div className="fin-bar">
      <div
        className={`fin-bar-fill ${over ? "over" : ""} ${tone === "gold" ? "gold" : ""}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
