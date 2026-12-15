/**
 * Escapa un valor para CSV y neutraliza "inyección de fórmulas": si un texto (por ejemplo
 * un nombre capturado en el formulario público) empieza con = + - @ tab o retorno,
 * Excel lo ejecutaría como fórmula al abrir el archivo. Se antepone un apóstrofo.
 * Los números (incluidos los negativos) no se tocan.
 */
function csvCelda(v) {
  let s = v == null ? "" : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
module.exports = { csvCelda };
