/**
 * Hora local de Calvillo, Ags. México (centro) usa UTC−6 todo el año: el horario de verano
 * se eliminó en 2022. La base guarda todo en UTC; los reportes "de hoy" o "del mes" se cortan
 * con esta diferencia para que un viaje a las 19:00 no aparezca en el día siguiente.
 * Se puede ajustar con TZ_OFFSET_HORAS (por ejemplo -6).
 */
const OFFSET_HORAS = Number.isFinite(Number(process.env.TZ_OFFSET_HORAS)) && process.env.TZ_OFFSET_HORAS !== ""
  ? Number(process.env.TZ_OFFSET_HORAS)
  : -6;

// Modificador de SQLite, ya entrecomillado: date(creado_en, '-6 hours')
const TZ = `'${OFFSET_HORAS >= 0 ? "+" : ""}${OFFSET_HORAS} hours'`;

function hoyLocal(ms = Date.now()) {
  return new Date(ms + OFFSET_HORAS * 3600 * 1000).toISOString().slice(0, 10);
}
function mesLocal(ms = Date.now()) {
  return hoyLocal(ms).slice(0, 7);
}
/** Valida YYYY-MM-DD; si no es válida devuelve null. */
function fechaValida(s) {
  const v = String(s || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;
}

module.exports = { OFFSET_HORAS, TZ, hoyLocal, mesLocal, fechaValida };

/** "2026-12-10 01:30:00" (UTC, como lo guarda SQLite) → misma fecha en hora local, para CSV y correos. */
function aLocal(valor) {
  if (!valor) return "";
  const s = String(valor);
  const iso = s.includes("T") ? s : `${s.replace(" ", "T")}${/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? "" : "Z"}`;
  const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(ms)) return s;
  return new Date(ms + OFFSET_HORAS * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");
}
module.exports.aLocal = aLocal;
