"use client";

import { useCallback, useEffect, useState } from "react";
import { fechaLarga, conSigno } from "@/lib/fmt";

const safeLink = (l) => (/^https?:\/\//i.test(l || "") ? l : null);

function when(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("es", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
}

function shortHost(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

export default function Secret({ token }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async (first) => {
    try {
      const r = await fetch(`/api/me?t=${encodeURIComponent(token)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "No se pudo cargar");
      setData((prev) => (first || !prev ? j : { ...prev, recipient: j.recipient }));
      if (first) setItems(j.me.wishes.items.length ? j.me.wishes.items : [{ text: "", link: "" }]);
    } catch (e) {
      if (first) setError(e.message);
    }
  }, [token]);

  useEffect(() => {
    load(true);
    try { if (localStorage.getItem("abierto:" + token)) setOpen(true); } catch {}
    const onVis = () => document.visibilityState === "visible" && load(false);
    document.addEventListener("visibilitychange", onVis);
    const id = setInterval(() => load(false), 60000);
    return () => { document.removeEventListener("visibilitychange", onVis); clearInterval(id); };
  }, [load, token]);

  const openEnvelope = () => {
    setOpen(true);
    try { localStorage.setItem("abierto:" + token, "1"); } catch {}
  };

  const update = (i, field, value) => {
    setItems((list) => list.map((it, k) => (k === i ? { ...it, [field]: value } : it)));
    setDirty(true); setSaved("");
  };

  const save = async () => {
    setSaving(true); setSaved("");
    try {
      const r = await fetch("/api/wishlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ t: token, items }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "No se pudo guardar");
      setItems(j.items.length ? j.items : [{ text: "", link: "" }]);
      setDirty(false);
      setSaved("¡Guardado! Quien te regala ya lo puede ver.");
    } catch (e) {
      setSaved("No se pudo guardar. Revisa tu conexión e intenta otra vez.");
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <main className="wrap" style={{ textAlign: "center", paddingTop: 80 }}>
        <h1>Ups</h1>
        <p className="muted">{error}. Pídele el link otra vez a quien organiza.</p>
      </main>
    );
  }
  if (!data) {
    return <main className="wrap" style={{ textAlign: "center", paddingTop: 100 }}><p className="muted">Cargando…</p></main>;
  }

  const r = data.recipient;
  const wishes = r.wishes.items;

  return (
    <main className="wrap">
      <p className="eyebrow">{data.title}</p>
      <h1>Hola, {data.me.name}</h1>
      {(data.date || data.budget) && (
        <div className="chips">
          {data.date && <span className="chip">📅 {fechaLarga(data.date)}</span>}
          {data.budget && <span className="chip">💰 {conSigno(data.budget)}</span>}
        </div>
      )}

      <div className={`env-stage ${open ? "" : "closed"}`}>
        <div
          className={`env ${open ? "open" : ""}`}
          role="button"
          tabIndex={0}
          aria-label={open ? `Te tocó ${r.name}` : "Abrir el sobre"}
          onClick={openEnvelope}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && openEnvelope()}
        >
          <div className="env-back" />
          <div className="letter" aria-hidden={!open}>
            <p className="to">Te tocó regalarle a</p>
            <p className="who">{open ? r.name : ""}</p>
            <div className="deco" />
          </div>
          <div className="env-front" />
          <div className="env-flap" />
          <div className="seal" aria-hidden>✦</div>
        </div>
      </div>

      {!open && <p className="tap-hint">Toca el sobre para ver a quién te tocó 👆</p>}

      {open && (
        <>
          <div className="reveal">
            <div className="muted small">Te tocó regalarle a</div>
            <div className="big">{r.name}</div>
            <div className="muted small">Es secreto, ¡no le digas a nadie! 🤫</div>
          </div>

          <section className="section">
            <h2>Mira lo que {r.name} puede querer</h2>
            {wishes.length ? (
              <>
                <ul className="wish-list">
                  {wishes.map((w, i) => (
                    <li className="wish" key={i}>
                      {w.text && <div>{w.text}</div>}
                      {safeLink(w.link) && (
                        <a href={w.link} target="_blank" rel="noopener noreferrer nofollow">
                          Ver en {shortHost(w.link)} ↗
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="muted small" style={{ marginTop: 10 }}>Actualizado el {when(r.wishes.updatedAt)}</p>
              </>
            ) : (
              <div className="empty">
                {r.name} todavía no ha puesto ideas. Vuelve a mirar más tarde, esta página se actualiza sola.
              </div>
            )}
          </section>
        </>
      )}

      <section className="section">
        <h2>Tu lista de deseos</h2>
        <p className="muted small" style={{ marginTop: 6 }}>
          Escribe ideas de lo que te gustaría{data.deadline ? ` (hasta el ${fechaLarga(data.deadline)})` : ""}. Quien te regala las verá
          aquí, y puedes cambiarlas cuando quieras.
        </p>

        <div style={{ marginTop: 14 }}>
          {items.map((it, i) => (
            <div className="edit-item" key={i}>
              <input
                placeholder="Ej: una bufanda gris, un libro de cocina…"
                value={it.text}
                maxLength={200}
                onChange={(e) => update(i, "text", e.target.value)}
                aria-label={`Idea ${i + 1}`}
              />
              <div className="edit-row">
                <input
                  placeholder="Link (opcional)"
                  value={it.link}
                  inputMode="url"
                  maxLength={600}
                  onChange={(e) => update(i, "link", e.target.value)}
                  aria-label={`Link de la idea ${i + 1}`}
                />
                {items.length > 1 && (
                  <button
                    className="remove"
                    onClick={() => { setItems(items.filter((_, k) => k !== i)); setDirty(true); setSaved(""); }}
                    aria-label={`Quitar idea ${i + 1}`}
                  >
                    Quitar
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="actions">
          {items.length < 25 && (
            <button className="btn-ghost" onClick={() => setItems([...items, { text: "", link: "" }])}>
              + Otra idea
            </button>
          )}
          <button className="btn-green" onClick={save} disabled={saving || !dirty}>
            {saving ? "Guardando…" : "Guardar mi lista"}
          </button>
        </div>
        {saved && <div className={saved.startsWith("¡") ? "ok" : "error"}>{saved}</div>}
      </section>
    </main>
  );
}
