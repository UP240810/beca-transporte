const express = require("express");
const db = require("../db");
const { TZ, hoyLocal, mesLocal } = require("../tiempo");
const { authRequired } = require("../middleware/auth");
const { firmarPaseQR, firmarCredencialQR } = require("../qr");
const { cobroEstudiante } = require("../porcentajes");
const { rutasConSaldo, costoViajeCompleto, saldoPesos, viajesCompletos } = require("../saldos");

const router = express.Router();

// Umbral de "pocos viajes" — se puede mover a config después
const UMBRAL_POCOS_VIAJES = 5;

// GET /api/alumno/me — protegido, alumno logueado
router.get("/me", authRequired(["alumno"]), (req, res) => {
  const alumno = db.prepare(`SELECT * FROM alumnos WHERE usuario_id = ?`).get(req.user.id);
  if (!alumno) return res.status(404).json({ error: "No se encontró tu información de alumno." });

  if (alumno.activo === 0) {
    return res.status(403).json({ error: "Tu cuenta está dada de baja del programa de becas." });
  }

  const rutas = rutasConSaldo(alumno.id);

  const ultimoViaje = db.prepare(`
    SELECT creado_en FROM viajes_consumidos WHERE alumno_id = ? AND resultado = 'valido'
    ORDER BY creado_en DESC LIMIT 1
  `).get(alumno.id);

  const usadosMes = db.prepare(`
    SELECT COUNT(*) as n FROM viajes_consumidos
    WHERE alumno_id = ? AND resultado = 'valido'
    AND strftime('%Y-%m', creado_en, ${TZ}) = strftime('%Y-%m', 'now', ${TZ})
  `).get(alumno.id).n;

  // Con una ruta: su 40 %. Con dos (trasbordo): lo que cuesta un viaje completo (un viaje en cada tramo).
  const costoEstudiante = costoViajeCompleto(rutas) || cobroEstudiante(15);
  const minimoTramo = rutas.length ? Math.min(...rutas.map((r) => r.viajes)) : 0;
  const total = alumno.viajes_restantes;

  res.json({
    nombre: alumno.nombre,
    nombreCompleto: `${alumno.nombre} ${alumno.apellidos}`,
    matricula: alumno.matricula,
    escuela: alumno.escuela,
    foto: alumno.foto_url,
    dosRutas: rutas.length > 1,
    rutas: rutas.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      codigo: r.codigo,
      costoPorViaje: r.costoBoleto,
      costoEstudiante: r.costoEstudiante,
      viajes: r.viajes,
    })),
    viajesRestantes: total,
    viajesCompletos: viajesCompletos(rutas),
    // Lo que paga el estudiante por viaje (40% del boleto) y su saldo equivalente en pesos
    costoEstudiante,
    saldoPesos: saldoPesos(rutas),
    viajesLimiteMes: alumno.viajes_limite_mes,
    viajesUsadosMes: usadosMes,
    ultimoUso: ultimoViaje ? ultimoViaje.creado_en : null,
    pocosViajes: minimoTramo > 0 && minimoTramo <= UMBRAL_POCOS_VIAJES,
    // Con dos rutas basta con que un tramo se quede en cero para avisar
    sinSaldo: total <= 0 || minimoTramo <= 0,
    umbralPocosViajes: UMBRAL_POCOS_VIAJES,
  });
});

// GET /api/alumno/historial?limit=50
// Movimientos unificados tipo banco: recargas (ingreso) + viajes (egreso)
router.get("/historial", authRequired(["alumno"]), (req, res) => {
  const alumno = db.prepare(`SELECT * FROM alumnos WHERE usuario_id = ?`).get(req.user.id);
  if (!alumno) return res.status(404).json({ error: "No se encontró tu información de alumno." });
  if (alumno.activo === 0) {
    return res.status(403).json({ error: "Tu cuenta está dada de baja del programa de becas." });
  }

  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

  const recargas = db.prepare(`
    SELECT id, folio, viajes, monto, creado_en
    FROM recargas
    WHERE alumno_id = ?
    ORDER BY creado_en DESC
    LIMIT ?
  `).all(alumno.id, limit);

  const viajes = db.prepare(`
    SELECT vc.id, vc.resultado, vc.creado_en, r.nombre AS ruta_nombre, COALESCE(vc.costo_boleto, r.costo_por_viaje) AS costo_por_viaje
    FROM viajes_consumidos vc
    JOIN rutas r ON r.id = vc.ruta_id
    WHERE vc.alumno_id = ?
    ORDER BY vc.creado_en DESC
    LIMIT ?
  `).all(alumno.id, limit);

  const devoluciones = db.prepare(`
    SELECT id, folio, viajes, monto, motivo, creado_en FROM devoluciones
    WHERE alumno_id = ? ORDER BY creado_en DESC LIMIT ?
  `).all(alumno.id, limit);

  const movimientos = [];

  for (const d of devoluciones) {
    movimientos.push({
      id: `devolucion-${d.id}`,
      tipo: "devolucion",
      titulo: "Devolución en ventanilla",
      detalle: `${d.viajes} viaje${d.viajes === 1 ? "" : "s"} · $${d.monto}${d.folio ? ` · ${d.folio}` : ""}`,
      fecha: d.creado_en,
      viajes: -d.viajes,
      monto: -d.monto,
      folio: d.folio || null,
      signo: "-",
    });
  }

  for (const r of recargas) {
    movimientos.push({
      id: `recarga-${r.id}`,
      tipo: "recarga",
      titulo: "Recarga en ventanilla",
      detalle: `${r.viajes} viaje${r.viajes === 1 ? "" : "s"} · $${r.monto}${r.folio ? ` · ${r.folio}` : ""}`,
      fecha: r.creado_en,
      viajes: r.viajes,
      monto: r.monto,
      folio: r.folio || null,
      signo: "+",
    });
  }

  for (const v of viajes) {
    const valido = v.resultado === "valido";
    let titulo = "Viaje en camión";
    let detalle = v.ruta_nombre || "Ruta";
    if (v.resultado === "ruta-incorrecta") {
      titulo = "Intento rechazado";
      detalle = `Ruta incorrecta · ${v.ruta_nombre}`;
    } else if (v.resultado === "sin-saldo") {
      titulo = "Intento rechazado";
      detalle = "Sin viajes disponibles";
    } else if (v.resultado === "revocado") {
      titulo = "Intento rechazado";
      detalle = "Pase revocado o baja";
    } else if (valido) {
      detalle = v.ruta_nombre;
    }

    movimientos.push({
      id: `viaje-${v.id}`,
      tipo: valido ? "viaje" : "rechazo",
      titulo,
      detalle,
      fecha: v.creado_en,
      viajes: valido ? -1 : 0,
      monto: valido ? -cobroEstudiante(v.costo_por_viaje || 0) : 0,
      resultado: v.resultado,
      signo: valido ? "-" : "·",
    });
  }

  // Ordenar por fecha descendente y cortar
  movimientos.sort((a, b) => {
    const tb = Date.parse(String(b.fecha).replace(' ', 'T')) || 0;
    const ta = Date.parse(String(a.fecha).replace(' ', 'T')) || 0;
    return tb - ta; // más reciente primero
  });
  const lista = movimientos.slice(0, limit);

  res.json({
    movimientos: lista,
    viajesRestantes: alumno.viajes_restantes,
    pocosViajes: alumno.viajes_restantes > 0 && alumno.viajes_restantes <= UMBRAL_POCOS_VIAJES,
    sinSaldo: alumno.viajes_restantes <= 0,
    umbralPocosViajes: UMBRAL_POCOS_VIAJES,
  });
});

// GET /api/alumno/qr-token
router.get("/qr-token", authRequired(["alumno"]), (req, res) => {
  const alumno = db.prepare(`SELECT * FROM alumnos WHERE usuario_id = ?`).get(req.user.id);
  if (!alumno) return res.status(404).json({ error: "No se encontró tu información de alumno." });
  if (alumno.activo === 0) {
    return res.status(403).json({ error: "Tu cuenta está dada de baja; no se puede emitir un pase." });
  }
  // Pase descargable (PNG para cuando no cargue la página): solo con saldo disponible
  const descargable = req.query.descargable === "1";
  if (descargable && Number(alumno.viajes_restantes) <= 0) {
    return res.status(403).json({ error: "Necesitas saldo para generar un pase descargable. Recarga en la Presidencia Municipal." });
  }
  const { token, jti, exp } = firmarPaseQR(alumno, descargable ? { vigencia: process.env.PASE_DESCARGABLE_VIGENCIA || "7d" } : {});
  res.json({ token, jti, expiraEn: exp * 1000 });
});

// GET /api/alumno/credencial-qr — QR de identificación para la credencial física (PDF)
router.get("/credencial-qr", authRequired(["alumno"]), (req, res) => {
  const alumno = db.prepare(`SELECT * FROM alumnos WHERE usuario_id = ?`).get(req.user.id);
  if (!alumno) return res.status(404).json({ error: "No se encontró tu información de alumno." });
  if (alumno.activo === 0) return res.status(403).json({ error: "Tu cuenta está dada de baja." });
  res.json({ token: firmarCredencialQR(alumno) });
});

// GET /api/alumno/pase-estado/:jti — la app del alumno pregunta si su pase ya fue usado
router.get("/pase-estado/:jti", authRequired(["alumno"]), (req, res) => {
  const alumno = db.prepare(`SELECT id FROM alumnos WHERE usuario_id = ?`).get(req.user.id);
  if (!alumno) return res.status(404).json({ error: "No se encontró tu información de alumno." });
  const fila = db.prepare(`SELECT usado_en FROM pases_usados WHERE jti = ? AND alumno_id = ?`).get(req.params.jti, alumno.id);
  res.json({ usado: !!fila, usadoEn: fila?.usado_en || null });
});

module.exports = router;
