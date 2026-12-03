"use client";

import { useState } from "react";

declare global {
  interface Window {
    TellerConnect?: any;
  }
}

const SCRIPT = "https://cdn.teller.io/connect/connect.js";

function loadConnect(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") return reject(new Error("sin window"));
    if (window.TellerConnect) return resolve();
    const existing = document.querySelector(`script[src="${SCRIPT}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("No se pudo cargar Teller Connect")));
      return;
    }
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("No se pudo cargar Teller Connect"));
    document.body.appendChild(s);
  });
}

type Summary = {
  cuentas: number;
  transacciones: number;
  marcadas: { name: string; amount: number; date: string }[];
  yaEstaban: number;
  pendientes: string[];
  alertas: { name: string; amount: number; date: string }[];
};

export default function TellerPanel() {
  const appId = process.env.NEXT_PUBLIC_TELLER_APP_ID;
  const env = process.env.NEXT_PUBLIC_TELLER_ENV ?? "sandbox";

  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [inst, setInst] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState<Summary | null>(null);
  const [err, setErr] = useState("");

  async function connect() {
    setErr("");
    if (!appId) {
      setErr("Falta NEXT_PUBLIC_TELLER_APP_ID en el entorno de Vercel.");
      return;
    }
    try {
      await loadConnect();
      const tc = window.TellerConnect.setup({
        applicationId: appId,
        environment: env,
        // Which Teller APIs the enrollment's token can reach. We read charges to
        // mark recurrentes, so we need transactions (+ balance for context).
        products: ["transactions", "balance"],
        onSuccess: (enrollment: any) => {
          setToken(enrollment?.accessToken ?? null);
          setInst(enrollment?.enrollment?.institution?.name ?? "tu banco");
        },
        onFailure: (f: any) => setErr(`Teller Connect falló: ${f?.message ?? ""}`),
      });
      tc.open();
    } catch (e: any) {
      setErr(e?.message ?? "error");
    }
  }

  async function sync() {
    setSyncing(true);
    setErr("");
    setResult(null);
    try {
      const res = await fetch("/api/teller/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "error");
      setResult(data.summary as Summary);
      // give her a moment to read the summary, then reload so the list recolors
      setTimeout(() => location.reload(), 3500);
    } catch (e: any) {
      setErr(e?.message ?? "error");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="fin-teller">
      <button className="fin-teller-sync" onClick={sync} disabled={syncing}>
        {syncing ? "Sincronizando…" : "🔄  Sincronizar Wells Fargo"}
      </button>

      {result && (
        <div className="fin-teller-res">
          <p className="fin-upload-ok">
            ✓ {result.marcadas.length} marcadas · {result.yaEstaban} ya estaban ·{" "}
            {result.pendientes.length} pendientes ({result.transacciones} cargos leídos)
          </p>
          {result.alertas.length > 0 && (
            <p className="fin-teller-alert">
              ⚠️ {result.alertas.length} cargo(s) parecidos a recurrentes canceladas — revísalos:{" "}
              {result.alertas.map((a) => a.name).join(", ")}
            </p>
          )}
        </div>
      )}

      <button className="fin-teller-link" onClick={() => setOpen((o) => !o)}>
        {open ? "Ocultar conexión" : "Conectar / reconectar banco"}
      </button>

      {open && (
        <div className="fin-teller-conn">
          <button className="fin-upload-btn" onClick={connect}>
            🔗 Abrir Teller Connect
          </button>
          {token && (
            <div className="fin-teller-token">
              <p className="fin-upload-ok">Conectado a {inst} ✓</p>
              <p className="fin-hint">
                Copia este token y pégalo en Vercel como <code>TELLER_ACCESS_TOKEN</code>, luego
                haz redeploy:
              </p>
              <code className="fin-teller-code">{token}</code>
              <button
                className="fin-teller-copy"
                onClick={() => navigator.clipboard?.writeText(token)}
              >
                Copiar token
              </button>
            </div>
          )}
        </div>
      )}

      {err && <p className="fin-upload-err">{err}</p>}
    </div>
  );
}
