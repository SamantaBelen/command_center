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

// Just the bank connection (enrollment → access token). Matching is manual in
// the "Banco" tab, so there is no auto-sync button here.
export default function PlaidPanel({ onConnected }: { onConnected?: () => void } = {}) {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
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
            onConnected?.();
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

  return (
    <div className="fin-teller">
      <button className="fin-teller-link" onClick={() => setOpen((o) => !o)}>
        {open ? "Ocultar conexión del banco" : "Conectar / reconectar banco"}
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
                haz redeploy. Si conectas <b>más de un banco</b>, pon todos los tokens separados
                por coma en esa misma variable:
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
