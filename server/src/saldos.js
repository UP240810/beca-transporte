/**
 * Saldo de viajes POR RUTA.
 *
 * - Un estudiante con una sola ruta funciona igual que siempre.
 * - Con dos rutas (trasbordo A→B y B→C) cada tramo tiene su propio saldo y su propio precio:
 *   el chofer de cada ruta descuenta un viaje de SU tramo, y en ventanilla se cobra cada tramo
 *   al 40 % de su boleto. "Viaje completo" = un viaje en cada tramo.
 * - alumnos.viajes_restantes se mantiene como la suma de los tramos (compatibilidad).
 */
const db = require("./db");
const { partesBoleto } = require("./porcentajes");

function rutasConSaldo(alumnoId) {
  return db.prepare(`
    SELECT r.id, r.nombre, r.codigo, r.costo_por_viaje, r.activa, ar.orden, ar.viajes_restantes AS viajes
    FROM alumno_rutas ar JOIN rutas r ON r.id = ar.ruta_id
    WHERE ar.alumno_id = ?
    ORDER BY ar.orden, ar.id
  `).all(alumnoId).map((r) => {
    const p = partesBoleto(r.costo_por_viaje);
    return {
      id: r.id,
      nombre: r.nombre,
      codigo: r.codigo,
      orden: r.orden,
      activa: !!r.activa,
      costoBoleto: Number(r.costo_por_viaje) || 0,
      costoEstudiante: Number(r.costo_por_viaje) > 0 ? p.costo40 : 0,
      viajes: Math.max(0, Number(r.viajes) || 0),
    };
  });
}

/** Lo que paga el estudiante por un "viaje completo" (un viaje en cada una de sus rutas). */
function costoViajeCompleto(rutas) {
  return rutas.reduce((s, r) => s + (r.costoEstudiante || 0), 0);
}

/** Saldo en pesos (al 40 %) de todas sus rutas. */
function saldoPesos(rutas) {
  return rutas.reduce((s, r) => s + r.viajes * (r.costoEstudiante || 0), 0);
}

/** Viajes completos que alcanza (el tramo con menos saldo manda). */
function viajesCompletos(rutas) {
  if (!rutas.length) return 0;
  return Math.min(...rutas.map((r) => r.viajes));
}

/** Recalcula alumnos.viajes_restantes = suma de tramos. Va dentro de la transacción. */
function sincronizarTotal(alumnoId) {
  db.prepare(`
    UPDATE alumnos SET viajes_restantes = (
      SELECT COALESCE(SUM(viajes_restantes), 0) FROM alumno_rutas WHERE alumno_id = ?
    ) WHERE id = ?
  `).run(alumnoId, alumnoId);
}

/** Suma (o resta) viajes a un tramo. No deja saldos negativos. Va dentro de la transacción. */
function ajustarTramo(alumnoId, rutaId, delta) {
  const info = db.prepare(`
    UPDATE alumno_rutas SET viajes_restantes = viajes_restantes + ?
    WHERE alumno_id = ? AND ruta_id = ? AND viajes_restantes + ? >= 0
  `).run(delta, alumnoId, rutaId, delta);
  if (info.changes !== 1) {
    const e = new Error("Saldo insuficiente en esa ruta.");
    e.codigo = "SIN_SALDO_TRAMO";
    throw e;
  }
}

module.exports = { rutasConSaldo, costoViajeCompleto, saldoPesos, viajesCompletos, sincronizarTotal, ajustarTramo };
