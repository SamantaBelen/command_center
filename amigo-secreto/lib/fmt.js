// Convierte "2026-12-24" en "24 de diciembre". Si no es una fecha ISO (texto
// libre viejo como "miércoles"), lo deja igual.
const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

export function fechaLarga(s) {
  if (!s) return s;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) return s;
  const [, , mo, d] = m;
  return `${Number(d)} de ${MESES[Number(mo) - 1]}`;
}

// Antepone "$" si no lo trae ya (evita "$$50").
export function conSigno(s) {
  const str = String(s ?? "").trim();
  if (!str) return str;
  return str.startsWith("$") ? str : `$${str}`;
}
