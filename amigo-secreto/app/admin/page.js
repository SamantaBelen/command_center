"use client";

import { useEffect, useState } from "react";
import { fechaLarga } from "@/lib/fmt";

export default function Admin() {
  const [key, setKey] = useState("");
  const [authed, setAuthed] = useState(false);
  const [state, setState] = useState(null);
  const [form, setForm] = useState({ title: "Amigo secreto familiar", budget: "", date: "", deadline: "", names: "", exclusions: "" });
  const [msg, setMsg] = useState({ type: "", text: "" });
  const [busy, setBusy] = useState(false);
  const [verify, setVerify] = useState(null);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    try {
      const k = localStorage.getItem("adminKey");
      if (k) { setKey(k); fetchState(k); }
    } catch {}
  }, []);

  async function call(method, k, body) {
    const r = await fetch("/api/admin", {
      method,
      headers: { "Content-Type": "application/json", "x-admin-key": k },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Error");
    return j;
  }

  async function fetchState(k) {
    try {
      const j = await call("GET", k);
      setAuthed(true);
      try { localStorage.setItem("adminKey", k); } catch {}
      setState(j);
      if (j.group) {
        setForm({
          title: j.group.title, budget: j.group.budget, date: j.group.date, deadline: j.group.deadline,
          names: j.group.people.map((p) => p.name).join("\n"),
          exclusions: j.group.exclusions.map((e) => e.join(" - ")).join("\n"),
        });
      }
    } catch (e) {
      setMsg({ type: "error", text: e.message });
    }
  }

  const set = (f) => (e) => setForm({ ...form, [f]: e.target.value });

  async function doDraw() {
    const again = state?.group;
    if (again && !confirm("¿Volver a sortear? Los links siguen igual pero a cada uno le puede tocar otra persona. Las listas de deseos se mantienen.")) return;
    setBusy(true); setMsg({ type: "", text: "" });
    try {
      const names = form.names.split("\n").map((s) => s.trim()).filter(Boolean);
      const exclusions = form.exclusions.split("\n").map((s) => s.trim()).filter(Boolean)
        .map((line) => line.split(/\s+-\s+|,/).map((s) => s.trim()));
      if (exclusions.some((p) => p.length !== 2)) throw new Error('Escribe cada excepción así: "Ana - Luis"');
      const j = await call("POST", key, { action: "draw", ...form, names, exclusions });
      setState(j);
      setMsg({ type: "ok", text: "¡Sorteo hecho! Manda a cada uno su link." });
    } catch (e) {
      setMsg({ type: "error", text: e.message });
    } finally { setBusy(false); }
  }

  async function doVerify() {
    setBusy(true); setMsg({ type: "", text: "" });
    try {
      const j = await call("POST", key, { action: "verify" });
      setVerify(j.verify);
    } catch (e) {
      setMsg({ type: "error", text: e.message });
    } finally { setBusy(false); }
  }

  async function saveSettings() {
    setBusy(true); setMsg({ type: "", text: "" });
    try {
      const j = await call("POST", key, { action: "settings", ...form });
      setState(j);
      setMsg({ type: "ok", text: "Datos guardados, sin cambiar el sorteo." });
    } catch (e) {
      setMsg({ type: "error", text: e.message });
    } finally { setBusy(false); }
  }

  const linkFor = (p) => `${origin}/p/${p.token}`;
  const waText = (p) => {
    const g = state.group;
    const lines = [
      `¡Hola ${p.name}! 🎁`,
      `Este es tu link personal del ${g.title}. Ábrelo y toca el sobre para ver a quién te tocó (¡es secreto!).`,
      g.deadline ? `Ahí mismo escribe tu lista de deseos hasta el ${fechaLarga(g.deadline)}.` : `Ahí mismo escribe tu lista de deseos.`,
      linkFor(p),
    ];
    return `https://wa.me/?text=${encodeURIComponent(lines.join("\n\n"))}`;
  };

  if (!authed) {
    return (
      <main className="wrap">
        <p className="eyebrow">Organizadora</p>
        <h1>Entrar</h1>
        <label htmlFor="k">Clave de administradora</label>
        <input id="k" type="password" value={key} onChange={(e) => setKey(e.target.value)} />
        <button className="full" style={{ marginTop: 14 }} onClick={() => fetchState(key)}>Entrar</button>
        {msg.text && <div className="error">{msg.text}</div>}
      </main>
    );
  }

  const g = state?.group;

  return (
    <main className="wrap">
      <p className="eyebrow">Organizadora</p>
      <h1>Armar el sorteo</h1>
      {state && !state.hasDb && (
        <div className="error">Falta conectar la base de datos (Upstash Redis). Sin ella nada se guarda en Vercel.</div>
      )}

      <section className="section panel">
        <label htmlFor="t">Nombre del intercambio</label>
        <input id="t" value={form.title} onChange={set("title")} />
        <label htmlFor="d">Fecha del intercambio</label>
        <input id="d" type="date" value={form.date} onChange={set("date")} />
        <label htmlFor="b">Presupuesto</label>
        <div className="money-field">
          <span className="money-sign">$</span>
          <input
            id="b"
            type="number"
            min="0"
            step="1"
            inputMode="decimal"
            placeholder="50"
            value={form.budget}
            onChange={set("budget")}
          />
        </div>
        <label htmlFor="dl">Listas de deseos hasta el</label>
        <input id="dl" type="date" value={form.deadline} onChange={set("deadline")} />

        <label htmlFor="n">Participantes (uno por línea)</label>
        <textarea id="n" placeholder={"Samanta\nMamá\nPapá\nAbuela"} value={form.names} onChange={set("names")} />

        <label htmlFor="x">Quiénes no se pueden tocar entre sí (opcional)</label>
        <p className="muted small" style={{ margin: "0 0 6px" }}>
          Una pareja por línea, así: Mamá - Papá. Úsalo para parejas o para quien ayuda a alguien mayor a abrir su link.
        </p>
        <textarea id="x" style={{ minHeight: 90 }} placeholder="Mamá - Papá" value={form.exclusions} onChange={set("exclusions")} />

        <div className="actions">
          <button onClick={doDraw} disabled={busy}>{g ? "Volver a sortear" : "Hacer el sorteo"}</button>
          {g && <button className="btn-ghost" onClick={saveSettings} disabled={busy}>Solo guardar datos</button>}
        </div>
        {msg.text && <div className={msg.type}>{msg.text}</div>}
      </section>

      {g && (
        <section className="section">
          <h2>Links para mandar</h2>
          <p className="muted small" style={{ marginTop: 6 }}>
            No abras los links de los demás o verás a quién les tocó. El botón verde abre WhatsApp con el mensaje listo; solo eliges a la persona.
          </p>

          <div style={{ marginTop: 12 }}>
            <button className="btn-ghost" onClick={doVerify} disabled={busy}>
              Verificar distribución
            </button>
          </div>
          {verify && (
            <div className="panel" style={{ marginTop: 10 }}>
              <p style={{ margin: 0, fontWeight: 800 }}>
                {verify.todoBien ? "✓ Todo bien repartido" : "⚠️ Hay un problema en el sorteo"}
              </p>
              <ul className="check-list">
                <li>{verify.todosDan ? "✓" : "✗"} Cada quien le regala a una persona ({verify.personas} en total)</li>
                <li>{verify.todosReciben ? "✓" : "✗"} Cada quien recibe de una persona</li>
                <li>{verify.nadieASiMismo ? "✓" : "✗"} Nadie se regala a sí mismo</li>
                <li>{verify.exclusionesOk ? "✓" : "✗"} Las parejas que no se tocan se respetaron</li>
                <li>📝 {verify.conLista} de {verify.personas} ya pusieron al menos un deseo</li>
              </ul>
              {!verify.todoBien && <p className="muted small">Vuelve a sortear para corregirlo.</p>}
              <p className="muted small" style={{ marginTop: 6 }}>
                Esta revisión no te muestra a quién le tocó a quién — sigue siendo secreto.
              </p>
            </div>
          )}
          <div className="panel" style={{ marginTop: 14, paddingTop: 6, paddingBottom: 6 }}>
            {g.people.map((p) => (
              <div className="person-row" key={p.id}>
                <span className="name">{p.name}</span>
                <span className={`badge ${p.wishCount ? "done" : ""}`}>
                  {p.wishCount ? `${p.wishCount} idea${p.wishCount > 1 ? "s" : ""}` : "sin lista"}
                </span>
                <a className="btn btn-small wa" href={waText(p)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                <button
                  className="btn-small btn-ghost"
                  onClick={async () => {
                    try { await navigator.clipboard.writeText(linkFor(p)); setMsg({ type: "ok", text: `Link de ${p.name} copiado` }); } catch {}
                  }}
                >
                  Copiar
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
