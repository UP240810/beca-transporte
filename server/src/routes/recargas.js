const express = require("express");
const db = require("../db");
const { TZ, hoyLocal, aLocal, fechaValida } = require("../tiempo");
const { authRequired } = require("../middleware/auth");
const { verificarQRIdentidad } = require("../qr");
const { csvCelda } = require("../csv");
const { PCT_ESTUDIANTE } = require("../porcentajes");
const { rutasConSaldo, costoViajeCompleto, saldoPesos, viajesCompletos, sincronizarTotal, ajustarTramo } = require("../saldos");

const router = express.Router();

const MONTO_MAX_RECARGA = 500;

function fichaAlumno(alumno) {
  const rutas = rutasConSaldo(alumno.id);
  const dosRutas = rutas.length > 1;
  // Lo que paga el estudiante por "un viaje": con una ruta, su 40 %; con dos, un viaje en cada tramo.
  const costoPorViaje = costoViajeCompleto(rutas) || 0;
  const costoBoleto = rutas.reduce((s, r) => s + r.costoBoleto, 0);

  const usadosMes = db.prepare(`
    SELECT COUNT(*) as n FROM viajes_consumidos
    WHERE alumno_id = ? AND resultado = 'valido'
      AND strftime('%Y-%m', creado_en, ${TZ}) = strftime('%Y-%m', 'now', ${TZ})
  `).get(alumno.id)?.n || 0;

  const hace7 = db.prepare(`
    SELECT 'recarga' as tipo, rec.viajes AS viajes, rec.monto AS monto, rec.folio AS folio, rec.creado_en AS creado_en, null as resultado, null as ruta
    FROM recargas rec WHERE rec.alumno_id = ? AND date(rec.creado_en, ${TZ}) >= date('now', ${TZ}, '-7 days')
    UNION ALL
    SELECT 'devolucion' as tipo, -dv.viajes, -dv.monto, dv.folio, dv.creado_en, null as resultado, null as ruta
    FROM devoluciones dv WHERE dv.alumno_id = ? AND date(dv.creado_en, ${TZ}) >= date('now', ${TZ}, '-7 days')
    UNION ALL
    SELECT 'viaje' as tipo, 1 as viajes, null as monto, null as folio, vc.creado_en, vc.resultado, r.nombre as ruta
    FROM viajes_consumidos vc LEFT JOIN rutas r ON r.id = vc.ruta_id
    WHERE vc.alumno_id = ? AND date(vc.creado_en, ${TZ}) >= date('now', ${TZ}, '-7 days')
    ORDER BY creado_en DESC
    LIMIT 40
  `).all(alumno.id, alumno.id, alumno.id);

  return {
    id: alumno.id,
    matricula: alumno.matricula,
    nombre: `${alumno.nombre} ${alumno.apellidos}`,
    nombreSolo: alumno.nombre,
    apellidos: alumno.apellidos,
    fotoUrl: alumno.foto_url || null,
    activo: alumno.activo !== 0,
    viajesRestantes: alumno.viajes_restantes,
    viajesCompletos: viajesCompletos(rutas),
    saldoPesos: saldoPesos(rutas),
    viajesMes: usadosMes,
    dosRutas,
    rutas,
    costoPorViaje,
    costoBoleto,
    pctEstudiante: PCT_ESTUDIANTE,
    limiteRecarga: MONTO_MAX_RECARGA,
    historial7d: hace7,
  };
}

// GET /api/recargas/buscar?q=
router.get("/buscar", authRequired(["ventanilla"]), (req, res) => {
  const texto = String(req.query.q || "").trim().toLowerCase();
  if (texto.length < 2) return res.json([]);
  const q = `%${texto}%`;
  const alumnos = db.prepare(`
    SELECT * FROM alumnos
    WHERE lower(nombre || ' ' || apellidos) LIKE ? OR lower(matricula) LIKE ?
    ORDER BY activo DESC, nombre
    LIMIT 10
  `).all(q, q);

  res.json(alumnos.map(fichaAlumno));
});

// GET /api/recargas/alumno/:matricula — ficha completa
router.get("/alumno/:matricula", authRequired(["ventanilla"]), (req, res) => {
  const alumno = db.prepare(`SELECT * FROM alumnos WHERE matricula = ?`).get(String(req.params.matricula).trim().toLowerCase());
  if (!alumno) return res.status(404).json({ error: "Alumno no encontrado." });
  res.json(fichaAlumno(alumno));
});

// POST /api/recargas/por-qr  { qrToken } — identifica alumno por QR de la tarjeta
router.post("/por-qr", authRequired(["ventanilla"]), (req, res) => {
  const { qrToken } = req.body || {};
  if (!qrToken) return res.status(400).json({ error: "Falta el código QR." });

  let matricula;
  let versionEnToken = null;
  try {
    const payload = verificarQRIdentidad(qrToken);
    matricula = payload.matricula;
    versionEnToken = payload.v != null ? Number(payload.v) : 1;
  } catch {
    return res.status(400).json({ error: "QR inválido, vencido o no reconocido." });
  }

  const alumno = db.prepare(`SELECT * FROM alumnos WHERE matricula = ?`).get(matricula);
  if (!alumno) return res.status(404).json({ error: "Alumno no encontrado." });

  if (alumno.activo === 0) {
    return res.status(403).json({ error: "Este alumno está dado de baja del programa." });
  }

  const versionActual = alumno.qr_version != null ? Number(alumno.qr_version) : 1;
  if (versionEnToken !== versionActual) {
    return res.status(400).json({
      error: "Este QR ya no es válido (fue revocado). El estudiante debe abrir su app para obtener uno nuevo.",
    });
  }

  res.json(fichaAlumno(alumno));
});

const enteroPositivo = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/**
 * Convierte lo que pidió la ventanilla en "cuántos viajes por tramo".
 *   { viajes }  → con una ruta: esos viajes; con dos: viajes completos (los mismos en cada tramo)
 *   { monto }   → los viajes (o viajes completos) que alcanzan con ese dinero, sin fracciones
 *   { porRuta: [{ rutaId, viajes }] } → solo con dos rutas, para cargar los tramos por separado
 * Devuelve { modo, plan: [{ ruta, viajes, monto }], viajes, monto } o lanza Error con mensaje claro.
 */
function planDeCarga(rutas, body, { operacion = "recarga" } = {}) {
  if (!rutas.length) throw new Error("El estudiante no tiene rutas asignadas. Avisa a Desarrollo Social.");
  const sinPrecio = rutas.find((r) => !(r.costoBoleto > 0));
  if (sinPrecio) {
    const e = new Error(`La ruta "${sinPrecio.nombre}" todavía no tiene precio de boleto. Avisa a Desarrollo Social (Rutas) antes de continuar.`);
    e.status = 409;
    throw e;
  }

  const completo = costoViajeCompleto(rutas);
  let modo;
  let plan;

  if (Array.isArray(body.porRuta) && body.porRuta.length) {
    modo = "por-ruta";
    const vistos = new Set();
    plan = body.porRuta.map((p) => {
      const ruta = rutas.find((r) => r.id === Number(p?.rutaId));
      if (!ruta) throw new Error("Una de las rutas no pertenece a este estudiante.");
      if (vistos.has(ruta.id)) throw new Error("No repitas la misma ruta.");
      vistos.add(ruta.id);
      const v = Number(p?.viajes);
      if (!Number.isFinite(v) || v < 0 || Math.floor(v) !== v) throw new Error("Los viajes por ruta deben ser números enteros.");
      return { ruta, viajes: v };
    }).filter((p) => p.viajes > 0);
    if (!plan.length) throw new Error(`Indica cuántos viajes ${operacion === "recarga" ? "cargar" : "devolver"} en al menos una ruta.`);
  } else if (enteroPositivo(body.viajes)) {
    modo = "viajes";
    const v = enteroPositivo(body.viajes);
    plan = rutas.map((ruta) => ({ ruta, viajes: v }));
  } else if (Number(body.monto) > 0) {
    modo = "monto";
    const v = Math.floor(Number(body.monto) / completo);
    if (v < 1) {
      throw new Error(
        rutas.length > 1
          ? `El monto mínimo es $${completo} (un viaje completo: un viaje en cada una de sus dos rutas). Recibido: $${Number(body.monto)}.`
          : `El monto mínimo es $${completo} (1 viaje al 40%). Recibido: $${Number(body.monto)}.`
      );
    }
    plan = rutas.map((ruta) => ({ ruta, viajes: v }));
  } else {
    throw new Error(operacion === "recarga"
      ? "Indica un número de viajes o un monto en pesos mayor a cero."
      : "Indica el monto o los viajes a devolver.");
  }

  plan = plan.map((p) => ({ ...p, monto: p.viajes * p.ruta.costoEstudiante }));
  return {
    modo,
    plan,
    viajes: plan.reduce((s, p) => s + p.viajes, 0),
    monto: plan.reduce((s, p) => s + p.monto, 0),
    costoViajeCompleto: completo,
  };
}

const detalleJson = (plan) => JSON.stringify(plan.map((p) => ({ rutaId: p.ruta.id, ruta: p.ruta.nombre, viajes: p.viajes, monto: p.monto, costoEstudiante: p.ruta.costoEstudiante })));

function folioUnico(prefijo, alumnoId, tabla) {
  const base = `${prefijo}-${hoyLocal().replace(/-/g, "")}-${String(alumnoId).padStart(4, "0")}`;
  const existe = db.prepare(`SELECT 1 FROM ${tabla} WHERE folio = ?`);
  for (let i = 0; i < 50; i++) {
    const folio = `${base}-${String(Date.now() + i).slice(-5)}${i ? `-${i}` : ""}`;
    if (!existe.get(folio)) return folio;
  }
  return `${base}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * POST /api/recargas
 * Body: { matricula, viajes } | { matricula, monto } | { matricula, porRuta: [{ rutaId, viajes }] }
 * Límite: $500 por operación (lo que paga el estudiante).
 */
router.post("/", authRequired(["ventanilla"]), (req, res) => {
  const body = req.body || {};
  const matricula = String(body.matricula || "").trim().toLowerCase();
  if (!matricula) return res.status(400).json({ error: "Falta la matrícula del alumno." });

  const alumno = db.prepare(`SELECT * FROM alumnos WHERE matricula = ?`).get(matricula);
  if (!alumno) return res.status(404).json({ error: "Alumno no encontrado." });
  if (alumno.activo === 0) {
    return res.status(403).json({ error: "No se puede recargar: alumno dado de baja." });
  }

  const rutas = rutasConSaldo(alumno.id);
  let carga;
  try {
    carga = planDeCarga(rutas, body);
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message });
  }

  if (carga.monto > MONTO_MAX_RECARGA) {
    const maxViajes = Math.floor(MONTO_MAX_RECARGA / carga.costoViajeCompleto);
    return res.status(400).json({
      error: rutas.length > 1
        ? `El límite por recarga es $${MONTO_MAX_RECARGA}. Un viaje completo (sus dos rutas) cuesta $${carga.costoViajeCompleto}: el máximo es ${maxViajes} viaje(s) completo(s).`
        : `El límite por recarga es $${MONTO_MAX_RECARGA}. Con el costo del estudiante ($${carga.costoViajeCompleto}/viaje) el máximo es ${maxViajes} viaje(s).`,
      limite: MONTO_MAX_RECARGA,
      costoPorViajeEstudiante: carga.costoViajeCompleto,
      maxViajes,
    });
  }

  const saldoAnterior = alumno.viajes_restantes;
  const folio = folioUnico("REC", alumno.id, "recargas");

  db.transaction(() => {
    db.prepare(`
      INSERT INTO recargas (folio, alumno_id, viajes, monto, staff_usuario_id, detalle) VALUES (?, ?, ?, ?, ?, ?)
    `).run(folio, alumno.id, carga.viajes, carga.monto, req.user.id, detalleJson(carga.plan));
    for (const p of carga.plan) ajustarTramo(alumno.id, p.ruta.id, p.viajes);
    sincronizarTotal(alumno.id);
  })();

  const despues = rutasConSaldo(alumno.id);
  const total = db.prepare(`SELECT viajes_restantes FROM alumnos WHERE id = ?`).get(alumno.id).viajes_restantes;

  res.status(201).json({
    ok: true,
    folio,
    modo: carga.modo,
    viajes: carga.viajes,
    monto: carga.monto,
    costoPorViaje: carga.costoViajeCompleto,
    costoBoleto: rutas.reduce((s, r) => s + r.costoBoleto, 0),
    pctEstudiante: PCT_ESTUDIANTE,
    dosRutas: rutas.length > 1,
    detalle: carga.plan.map((p) => ({ rutaId: p.ruta.id, ruta: p.ruta.nombre, viajes: p.viajes, monto: p.monto })),
    saldoPorRuta: despues.map((r) => ({ rutaId: r.id, ruta: r.nombre, viajes: r.viajes })),
    saldoAnterior,
    saldoNuevo: total,
    fecha: new Date().toISOString(),
    alumno: {
      matricula: alumno.matricula,
      nombre: `${alumno.nombre} ${alumno.apellidos}`,
      ruta: rutas.map((r) => r.nombre).join(" + ") || null,
      fotoUrl: alumno.foto_url || null,
    },
    atendidoPor: req.user.usuario || req.user.nombre || "ventanilla",
  });
});

function rangoFechas(req) {
  const hoy = hoyLocal();
  const desde = fechaValida(req.query.desde) || `${hoy.slice(0, 7)}-01`;
  const hasta = fechaValida(req.query.hasta) || hoy;
  return { desde, hasta };
}

function rutasTexto(alumnoId) {
  return db.prepare(`
    SELECT r.nombre FROM alumno_rutas ar JOIN rutas r ON r.id = ar.ruta_id WHERE ar.alumno_id = ? ORDER BY ar.orden
  `).all(alumnoId).map((r) => r.nombre).join(" + ");
}

// GET /api/recargas/reporte — CSV de recargas (y devoluciones, en negativo)
router.get("/reporte", authRequired(["recaudacion", "ventanilla"]), (req, res) => {
  const { desde, hasta } = rangoFechas(req);

  const filas = db.prepare(`
    SELECT 'Recarga' AS tipo, rec.folio, rec.creado_en AS creado_en, a.id AS alumno_id, a.matricula, a.nombre, a.apellidos,
           rec.viajes, rec.monto, u.usuario as atendido_por, NULL AS motivo
    FROM recargas rec
    JOIN alumnos a ON a.id = rec.alumno_id
    JOIN usuarios u ON u.id = rec.staff_usuario_id
    WHERE date(rec.creado_en, ${TZ}) BETWEEN date(?) AND date(?)
    UNION ALL
    SELECT 'Devolución' AS tipo, dv.folio, dv.creado_en, a.id, a.matricula, a.nombre, a.apellidos,
           -dv.viajes, -dv.monto, u.usuario, dv.motivo
    FROM devoluciones dv
    JOIN alumnos a ON a.id = dv.alumno_id
    JOIN usuarios u ON u.id = dv.ventanilla_usuario_id
    WHERE date(dv.creado_en, ${TZ}) BETWEEN date(?) AND date(?)
    ORDER BY creado_en ASC
  `).all(desde, hasta, desde, hasta);

  const celda = csvCelda;
  const encabezado = ["Fecha", "Tipo", "Folio", "Matrícula", "Nombre", "Ruta(s)", "Viajes", "Monto (MXN)", "Atendido por", "Motivo"];
  const lineas = [encabezado.join(",")];
  let totalViajes = 0, totalMonto = 0;
  for (const f of filas) {
    totalViajes += f.viajes;
    totalMonto += f.monto;
    lineas.push([
      celda(aLocal(f.creado_en)), celda(f.tipo), celda(f.folio || ""), celda(f.matricula), celda(`${f.nombre} ${f.apellidos}`),
      celda(rutasTexto(f.alumno_id)), celda(f.viajes), celda(f.monto), celda(f.atendido_por), celda(f.motivo || ""),
    ].join(","));
  }
  lineas.push("");
  lineas.push(["TOTAL NETO", "", "", "", "", "", celda(totalViajes), celda(totalMonto), "", ""].join(","));

  const csv = "﻿" + lineas.join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="recargas_${desde}_a_${hasta}.csv"`);
  res.send(csv);
});

// GET /api/recargas/hoy — resumen del día (hora de Calvillo), neto de devoluciones
router.get("/hoy", authRequired(["ventanilla"]), (req, res) => {
  const recargas = db.prepare(`
    SELECT rec.folio, rec.viajes, rec.monto, rec.creado_en, a.id AS alumno_id, a.nombre, a.apellidos, a.matricula
    FROM recargas rec
    JOIN alumnos a ON a.id = rec.alumno_id
    WHERE date(rec.creado_en, ${TZ}) = date('now', ${TZ})
    ORDER BY rec.creado_en DESC
  `).all();
  const devoluciones = db.prepare(`
    SELECT dv.folio, dv.viajes, dv.monto, dv.motivo, dv.creado_en, a.id AS alumno_id, a.nombre, a.apellidos, a.matricula
    FROM devoluciones dv
    JOIN alumnos a ON a.id = dv.alumno_id
    WHERE date(dv.creado_en, ${TZ}) = date('now', ${TZ})
    ORDER BY dv.creado_en DESC
  `).all();

  const totalRecargado = recargas.reduce((s, r) => s + r.monto, 0);
  const totalDevuelto = devoluciones.reduce((s, r) => s + r.monto, 0);
  const totalViajes = recargas.reduce((s, r) => s + r.viajes, 0) - devoluciones.reduce((s, r) => s + r.viajes, 0);
  const personas = new Set(recargas.map((r) => r.matricula)).size;

  res.json({
    // totalMonto = efectivo neto que debe haber en caja (recargas − devoluciones)
    totalMonto: totalRecargado - totalDevuelto,
    totalRecargado,
    totalDevuelto,
    totalViajes,
    personas,
    recargas: recargas.map((r) => ({
      folio: r.folio,
      matricula: r.matricula,
      nombre: `${r.nombre} ${r.apellidos}`,
      ruta: rutasTexto(r.alumno_id),
      viajes: r.viajes,
      monto: r.monto,
      hora: r.creado_en,
    })),
    devoluciones: devoluciones.map((d) => ({
      folio: d.folio,
      matricula: d.matricula,
      nombre: `${d.nombre} ${d.apellidos}`,
      viajes: d.viajes,
      monto: d.monto,
      motivo: d.motivo,
      hora: d.creado_en,
    })),
  });
});

// GET /api/recargas/cortes — CSV del corte (formato de Recaudación); las devoluciones restan
router.get("/cortes", authRequired(["ventanilla", "recaudacion", "contabilidad", "desarrollo_social"]), (req, res) => {
  const hoy = hoyLocal();
  const desde = fechaValida(req.query.desde) || hoy;
  const hasta = fechaValida(req.query.hasta) || hoy;

  const filas = db.prepare(`
    SELECT 'recarga' AS tipo, rec.id AS id, rec.folio AS folio, rec.viajes AS viajes, rec.monto AS monto, rec.creado_en AS creado_en, a.id AS alumno_id,
           a.matricula, a.nombre, a.apellidos
    FROM recargas rec
    JOIN alumnos a ON a.id = rec.alumno_id
    WHERE date(rec.creado_en, ${TZ}) >= date(?) AND date(rec.creado_en, ${TZ}) <= date(?)
    UNION ALL
    SELECT 'devolucion' AS tipo, dv.id, dv.folio, -dv.viajes, -dv.monto, dv.creado_en, a.id,
           a.matricula, a.nombre, a.apellidos
    FROM devoluciones dv
    JOIN alumnos a ON a.id = dv.alumno_id
    WHERE date(dv.creado_en, ${TZ}) >= date(?) AND date(dv.creado_en, ${TZ}) <= date(?)
    ORDER BY creado_en
  `).all(desde, hasta, desde, hasta);

  const esc = csvCelda;
  const headers = ["idventa", "idestudiante", "matricula", "nombre", "cantidad", "precio", "fecha", "40%", "folio", "tipo"];
  const lines = [headers.join(",")];
  let subtotal40 = 0;
  for (const f of filas) {
    subtotal40 += f.monto;
    lines.push([
      f.tipo === "recarga" ? f.id : `D${f.id}`,
      f.alumno_id,
      f.matricula,
      `${f.nombre} ${f.apellidos}`.trim(),
      f.viajes,
      f.monto,
      aLocal(f.creado_en).slice(0, 10),
      f.monto,
      f.folio || "",
      f.tipo === "recarga" ? "Recarga" : "Devolución",
    ].map(esc).join(","));
  }
  lines.push("");
  lines.push(["", "", "", "", "", "SUBTOTAL 40% (neto)", "", subtotal40, "", ""].map(esc).join(","));

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="cortes_boletos_${desde}_a_${hasta}.csv"`);
  res.send("﻿" + lines.join("\n"));
});

/**
 * POST /api/recargas/devolucion — regresar dinero (resta viajes y queda registrado)
 * Body: { matricula, monto | viajes | porRuta, motivo }  · el motivo es obligatorio (auditoría)
 */
router.post("/devolucion", authRequired(["ventanilla"]), (req, res) => {
  const body = req.body || {};
  const matricula = String(body.matricula || "").trim().toLowerCase();
  if (!matricula) return res.status(400).json({ error: "Falta matrícula." });
  const motivo = String(body.motivo || "").trim();
  if (motivo.length < 4) return res.status(400).json({ error: "Escribe el motivo de la devolución (queda registrado en el corte)." });

  const alumno = db.prepare(`SELECT * FROM alumnos WHERE matricula = ?`).get(matricula);
  if (!alumno) return res.status(404).json({ error: "Alumno no encontrado." });

  const rutas = rutasConSaldo(alumno.id);
  let carga;
  try {
    carga = planDeCarga(rutas, body, { operacion: "devolucion" });
  } catch (e) {
    const msg = String(e.message).replace("El monto mínimo es", "Monto mínimo de devolución:");
    return res.status(e.status || 400).json({ error: msg });
  }
  const falta = carga.plan.find((p) => p.ruta.viajes < p.viajes);
  if (falta) {
    return res.status(400).json({
      error: rutas.length > 1
        ? `El alumno no tiene suficientes viajes en la ruta "${falta.ruta.nombre}" para esa devolución (tiene ${falta.ruta.viajes}).`
        : "El alumno no tiene suficientes viajes para esa devolución.",
    });
  }

  const saldoAnterior = alumno.viajes_restantes;
  const folio = folioUnico("DEV", alumno.id, "devoluciones");
  db.transaction(() => {
    for (const p of carga.plan) ajustarTramo(alumno.id, p.ruta.id, -p.viajes);
    sincronizarTotal(alumno.id);
    db.prepare(`
      INSERT INTO devoluciones (folio, alumno_id, ventanilla_usuario_id, monto, viajes, motivo, detalle)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(folio, alumno.id, req.user.id, carga.monto, carga.viajes, motivo, detalleJson(carga.plan));
  })();

  res.json({
    ok: true,
    folio,
    matricula: alumno.matricula,
    nombre: `${alumno.nombre} ${alumno.apellidos}`,
    viajesDevueltos: carga.viajes,
    monto: carga.monto,
    detalle: carga.plan.map((p) => ({ rutaId: p.ruta.id, ruta: p.ruta.nombre, viajes: p.viajes, monto: p.monto })),
    saldoAnterior,
    saldoNuevo: saldoAnterior - carga.viajes,
  });
});

module.exports = router;
