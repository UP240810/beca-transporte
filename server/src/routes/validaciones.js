const express = require("express");
const db = require("../db");
const { TZ, hoyLocal, mesLocal } = require("../tiempo");
const { authRequired } = require("../middleware/auth");
const { verificarPaseQR } = require("../qr");
const { asegurarRecorrido } = require("./recorridos");
const { rutasConSaldo, sincronizarTotal, ajustarTramo } = require("../saldos");

const router = express.Router();

const MENSAJES = {
  valido: "Pase válido. Ruta correcta y con viajes disponibles.",
  "ruta-incorrecta": "Ruta incorrecta. Este estudiante no tiene descuento en la ruta de este turno.",
  "sin-saldo": "Saldo insuficiente. El estudiante debe recargar en la Presidencia Municipal.",
  revocado: "Pase revocado o alumno dado de baja. No se permite el viaje.",
  "pase-usado": "Este pase ya fue utilizado. El estudiante debe abrir su app y mostrar el pase nuevo.",
  cooldown: "Este estudiante ya se validó en esta ruta hace menos de 30 minutos. Espera media hora entre viajes de la misma ruta.",
};

function rutasDelAlumno(alumnoId) {
  return rutasConSaldo(alumnoId);
}

// POST /api/validaciones  { qrToken } o { matricula }, { rutaId }
router.post("/", authRequired(["camionero"]), (req, res) => {
  const { qrToken, matricula: matriculaDirecta, rutaId, escaneadoEn, recorridoClave } = req.body;
  if ((!qrToken && !matriculaDirecta) || !rutaId) {
    return res.status(400).json({ error: "Faltan datos del escaneo." });
  }

  // Hora real del escaneo (si el chofer estaba sin señal, el envío llega después).
  // Se ignora si no es una fecha válida o si está en el futuro (reloj mal puesto).
  let tsEscaneo = null;
  if (escaneadoEn) {
    const ms = Date.parse(escaneadoEn);
    if (!Number.isNaN(ms) && ms <= Date.now() + 10 * 60 * 1000) {
      tsEscaneo = new Date(ms).toISOString().slice(0, 19).replace("T", " ");
    }
  }

  let matricula = matriculaDirecta;
  let viaManual = true;
  let versionEnToken = null;
  let jti = null;

  if (qrToken) {
    try {
      // escaneadoEn: validaciones hechas sin señal que se envían después
      const payload = verificarPaseQR(qrToken, { escaneadoEn });
      jti = payload.jti || null;
      matricula = payload.matricula;
      versionEnToken = payload.v != null ? Number(payload.v) : 1;
      viaManual = false;
    } catch (e) {
      if (e.codigo === "CREDENCIAL") {
        return res.status(400).json({
          error: "Este es el QR de la credencial (identificación). Para viajar, el estudiante debe mostrar su pase de un solo uso desde la app.",
        });
      }
      return res.status(400).json({ error: "QR inválido, vencido o no reconocido." });
    }
  }

  const alumno = db.prepare(`SELECT * FROM alumnos WHERE matricula = ?`).get(String(matricula || "").trim().toLowerCase());
  if (!alumno) return res.status(404).json({ error: viaManual ? "No hay ningún estudiante con esa matrícula." : "Pase no reconocido." });

  const rutasAlumno = rutasDelAlumno(alumno.id);
  const rutaTurno = db.prepare(`SELECT id, nombre, codigo, costo_por_viaje FROM rutas WHERE id = ?`).get(rutaId);
  if (!rutaTurno) return res.status(404).json({ error: "La ruta del turno no existe." });

  // Saldo del tramo que maneja este chofer (con dos rutas, cada tramo tiene su saldo)
  const tramo = rutasAlumno.find((r) => r.id === Number(rutaId)) || null;
  const alumnoPayload = () => ({
    nombre: `${alumno.nombre} ${alumno.apellidos}`,
    matricula: alumno.matricula,
    ruta: rutasAlumno[0]?.nombre || null,
    rutas: rutasAlumno.map((r) => r.nombre),
    viajesRestantes: tramo ? tramo.viajes : alumno.viajes_restantes,
    viajesTotales: alumno.viajes_restantes,
  });

  if (alumno.activo === 0) {
    return res.json({
      resultado: "revocado",
      mensaje: MENSAJES.revocado,
      viaManual,
      alumno: alumnoPayload(),
      rutaTurno: rutaTurno ? { id: rutaTurno.id, nombre: rutaTurno.nombre, codigo: rutaTurno.codigo } : null,
    });
  }

  if (!viaManual && versionEnToken != null) {
    const versionActual = alumno.qr_version != null ? Number(alumno.qr_version) : 1;
    if (versionEnToken !== versionActual) {
      return res.json({
        resultado: "revocado",
        mensaje: "Este código QR ya no es válido (fue revocado o regenerado). El estudiante debe abrir su app para obtener uno nuevo.",
        viaManual,
        alumno: alumnoPayload(),
        rutaTurno: rutaTurno ? { id: rutaTurno.id, nombre: rutaTurno.nombre, codigo: rutaTurno.codigo } : null,
      });
    }
  }

  // Pase de un solo uso: cada QR trae un identificador único (jti) que solo se acepta una vez.
  if (!viaManual) {
    const respuestaPase = (mensaje) => res.json({
      resultado: "pase-usado",
      mensaje,
      viaManual,
      alumno: alumnoPayload(),
      rutaTurno: rutaTurno ? { id: rutaTurno.id, nombre: rutaTurno.nombre, codigo: rutaTurno.codigo } : null,
    });
    if (!jti) {
      return respuestaPase("Este QR es de una versión anterior y ya no sirve. El estudiante debe abrir su app para obtener un pase nuevo.");
    }
    if (db.prepare(`SELECT 1 FROM pases_usados WHERE jti = ?`).get(jti)) {
      return respuestaPase(MENSAJES["pase-usado"]);
    }
  }

  let resultado;
  if (!tramo) {
    resultado = "ruta-incorrecta";
  } else if (tramo.viajes <= 0) {
    resultado = "sin-saldo";
  } else {
    resultado = "valido";
  }

  // Si el chofer evaluó offline y rechazó (sin saldo / ruta), NO cobrar al sincronizar
  // aunque el alumno haya recargado después. Solo se registra el rechazo.
  const resultadoLocal = req.body?.resultadoLocal;
  if (resultadoLocal === "sin-saldo" || resultadoLocal === "ruta-incorrecta") {
    resultado = resultadoLocal;
  }

  // Cooldown: mínimo 30 minutos entre validaciones exitosas del mismo alumno EN LA MISMA RUTA.
  // Con trasbordo (A→B y luego B→C) el segundo camión sí debe aceptarlo de inmediato.
  if (resultado === "valido") {
    const reciente = db.prepare(`
      SELECT 1 AS ok FROM viajes_consumidos
      WHERE alumno_id = ? AND ruta_id = ? AND resultado = 'valido'
        AND ABS(strftime('%s', creado_en) - strftime('%s', COALESCE(?, datetime('now')))) < 1800
      LIMIT 1
    `).get(alumno.id, Number(rutaId), tsEscaneo);
    if (reciente) resultado = "cooldown";
  }

  const registrar = db.transaction(() => {
    // Se consume primero: si otro escaneo ganó la carrera, la restricción UNIQUE aborta todo.
    if (resultado === "valido" && jti) {
      db.prepare(`INSERT INTO pases_usados (jti, alumno_id, ruta_id) VALUES (?, ?, ?)`).run(jti, alumno.id, rutaId);
    }
    const recorrido = recorridoClave
      ? asegurarRecorrido({ clave: recorridoClave, operadorId: req.user.id, rutaId, iniciadoEn: escaneadoEn })
      : null;
    db.prepare(`
      INSERT INTO viajes_consumidos (alumno_id, ruta_id, operador_usuario_id, resultado, recorrido_id, creado_en,
                                     costo_boleto, via_manual, fuera_de_linea)
      VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')), ?, ?, ?)
    `).run(alumno.id, Number(rutaId), req.user.id, resultado, recorrido ? recorrido.id : null, tsEscaneo,
      Number(rutaTurno.costo_por_viaje) || null, viaManual ? 1 : 0, escaneadoEn ? 1 : 0);

    if (resultado === "valido") {
      ajustarTramo(alumno.id, Number(rutaId), -1);
      sincronizarTotal(alumno.id);
    }
  });
  try {
    // "cooldown" no es un viaje: el esquema de la BD solo admite valido / ruta-incorrecta / sin-saldo,
    // así que no se registra (antes el INSERT fallaba y se respondía "pase usado" por error).
    // Tampoco se consume el pase: sigue sirviendo cuando se cumplan los 30 minutos.
    if (resultado !== "cooldown") registrar();
  } catch (e) {
    if (e.codigo === "SIN_SALDO_TRAMO") {
      // Dos escaneos simultáneos con el último viaje: el segundo se queda sin saldo
      return res.json({ resultado: "sin-saldo", mensaje: MENSAJES["sin-saldo"], viaManual, alumno: alumnoPayload(),
        rutaTurno: { id: rutaTurno.id, nombre: rutaTurno.nombre, codigo: rutaTurno.codigo } });
    }
    if (String(e.code || "").startsWith("SQLITE_CONSTRAINT")) {
      return res.json({
        resultado: "pase-usado",
        mensaje: MENSAJES["pase-usado"],
        viaManual,
        alumno: alumnoPayload(),
        rutaTurno: rutaTurno ? { id: rutaTurno.id, nombre: rutaTurno.nombre, codigo: rutaTurno.codigo } : null,
      });
    }
    throw e;
  }

  const viajesRestantes = tramo
    ? (resultado === "valido" ? tramo.viajes - 1 : tramo.viajes)
    : alumno.viajes_restantes;

  res.json({
    resultado,
    mensaje: MENSAJES[resultado],
    viaManual,
    alumno: {
      ...alumnoPayload(),
      viajesRestantes,
      viajesTotales: resultado === "valido" ? alumno.viajes_restantes - 1 : alumno.viajes_restantes,
    },
    rutaTurno: rutaTurno
      ? { id: rutaTurno.id, nombre: rutaTurno.nombre, codigo: rutaTurno.codigo }
      : null,
    costoDescontado: resultado === "valido" ? (rutaTurno?.costo_por_viaje || null) : null,
  });
});

// GET /api/validaciones/hoy — resumen simple (compat)
router.get("/hoy", authRequired(["camionero"]), (req, res) => {
  const { n } = db.prepare(`
    SELECT COUNT(*) as n FROM viajes_consumidos
    WHERE operador_usuario_id = ? AND date(creado_en, ${TZ}) = date('now', ${TZ}) AND resultado = 'valido'
  `).get(req.user.id);
  res.json({ validadosHoy: n });
});

// GET /api/validaciones/resumen?fecha=YYYY-MM-DD
// Resumen del día (o de una fecha) para el camionero: totales + detalle
router.get("/resumen", authRequired(["camionero"]), (req, res) => {
  const fecha = String(req.query.fecha || hoyLocal());
  // Solo aceptar formato simple de fecha
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    return res.status(400).json({ error: "Fecha inválida. Usa YYYY-MM-DD." });
  }

  const filas = db.prepare(`
    SELECT
      vc.resultado,
      vc.creado_en,
      a.matricula,
      a.nombre,
      a.apellidos,
      r.nombre AS ruta_nombre,
      r.codigo AS ruta_codigo,
      COALESCE(vc.costo_boleto, r.costo_por_viaje) AS costo_por_viaje
    FROM viajes_consumidos vc
    JOIN alumnos a ON a.id = vc.alumno_id
    JOIN rutas r ON r.id = vc.ruta_id
    WHERE vc.operador_usuario_id = ?
      AND date(vc.creado_en, ${TZ}) = date(?)
    ORDER BY vc.creado_en DESC
  `).all(req.user.id, fecha);

  let validos = 0;
  let rechazados = 0;
  let montoEstimado = 0;

  const detalle = filas.map((f) => {
    if (f.resultado === "valido") {
      validos += 1;
      montoEstimado += f.costo_por_viaje || 0;
    } else {
      rechazados += 1;
    }
    return {
      hora: f.creado_en,
      matricula: f.matricula,
      nombre: `${f.nombre} ${f.apellidos}`,
      ruta: f.ruta_nombre,
      codigo: f.ruta_codigo,
      resultado: f.resultado,
      monto: f.resultado === "valido" ? f.costo_por_viaje : 0,
    };
  });

  res.json({
    fecha,
    validos,
    rechazados,
    totalEscaneos: filas.length,
    montoEstimado,
    detalle,
  });
});

module.exports = router;
