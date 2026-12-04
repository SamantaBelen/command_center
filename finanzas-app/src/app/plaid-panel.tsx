"use client";

import { useState } from "react";

declare global {
  interface Window {
    Plaid?: any;
  }
}

const SCRIPT = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";

function loadPlaid(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") return reject(new Error("sin window"));
    if (window.Plaid) return resolve();
    const existing = document.querySelector(`script[src="${SCRIPT}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("No se pudo cargar Plaid")));
      return;
    }
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("No se pudo cargar Plaid"));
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

export default function PlaidPanel() {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState<Summary | null>(null);
  const [err, setErr] = useState("");

  async function connect() {
    setErr("");
    setConnecting(true);
    try {
      const r = await fetch("/api/plaid/link-token");
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error ?? "No se pudo iniciar Plaid");
      await loadPlaid();
      const handler = window.Plaid.create({
        token: d.link_token,
        onSuccess: async (public_token: string) => {
          try {
            const ex = await fetch("/api/plaid/exchange", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ public_token }),
            });
            const data = await ex.json();
            if (!ex.ok) throw new Error(data?.error ?? "error");
            setToken(data.access_token);
          } catch (e: any) {
            setErr(e?.message ?? "error al intercambiar el token");
          }
        },
        onExit: (e: any) => {
          if (e) setErr(e?.error_message ?? e?.display_message ?? "Conexión cancelada");
        },
      });
      handler.open();
    } catch (e: any) {
      setErr(e?.message ?? "error");
    } finally {
      setConnecting(false);
    }
  }

  async function sync() {
    setSyncing(true);
    setErr("");
    setResult(null);
    try {
      const res = await fetch("/api/plaid/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "error");
      setResult(data.summary as Summary);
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
          <button className="fin-upload-btn" onClick={connect} disabled={connecting}>
            {connecting ? "Abriendo…" : "🔗 Conectar banco con Plaid"}
          </button>
          {token && (
            <div className="fin-teller-token">
              <p className="fin-upload-ok">Banco conectado ✓</p>
              <p className="fin-hint">
                Copia este token y pégalo en Vercel como <code>PLAID_ACCESS_TOKEN</code>, luego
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
