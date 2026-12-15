const express = require("express");
const db = require("../db");
const { authRequired } = require("../middleware/auth");
const { hoyLocal, fechaValida } = require("../tiempo");

/**
 * Periodo de inscripción configurable desde la app (Desarrollo Social), sin recompilar.
 * Si no hay fechas, las inscripciones están ABIERTAS. Valores iniciales opcionales:
 * INSCRIPCIONES_ABRE / INSCRIPCIONES_CIERRA (YYYY-MM-DD) en las variables del servidor.
 */
const router = express.Router();

function leer(clave) {
  return db.prepare(`SELECT valor FROM meta WHERE clave = ?`).get(clave)?.valor ?? null;
}
function escribir(clave, valor) {
  db.prepare(`INSERT INTO meta (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`).run(clave, valor);
}

function periodoInscripcion() {
  const guardado = leer("inscripciones");
  let abre = null, cierra = null;
  if (guardado) {
    try { ({ abre = null, cierra = null } = JSON.parse(guardado)); } catch { /* valor dañado: sin fechas */ }
  } else {
    abre = fechaValida(process.env.INSCRIPCIONES_ABRE);
    cierra = fechaValida(process.env.INSCRIPCIONES_CIERRA);
  }
  const hoy = hoyLocal();
  let abierta = true, estado = "abierta";
  if (abre && hoy < abre) { abierta = false; estado = "proxima"; }
  if (cierra && hoy > cierra) { abierta = false; estado = "cerrada"; }
  return { abre, cierra, abierta, estado, hoy };
}

// GET /api/config/publica — lo que necesita ver cualquiera (sin sesión)
router.get("/publica", (req, res) => {
  res.json({ inscripciones: periodoInscripcion() });
});

// PUT /api/config/inscripciones { abre, cierra } — Desarrollo Social (null = sin límite)
router.put("/inscripciones", authRequired(["desarrollo_social"]), (req, res) => {
  const b = req.body || {};
  const abre = b.abre ? fechaValida(b.abre) : null;
  const cierra = b.cierra ? fechaValida(b.cierra) : null;
  if ((b.abre && !abre) || (b.cierra && !cierra)) return res.status(400).json({ error: "Usa fechas válidas (AAAA-MM-DD)." });
  if (abre && cierra && cierra < abre) return res.status(400).json({ error: "La fecha de cierre no puede ser antes de la de apertura." });
  escribir("inscripciones", JSON.stringify({ abre, cierra, por: req.user.usuario, en: new Date().toISOString() }));
  res.json({ ok: true, inscripciones: periodoInscripcion() });
});

module.exports = { router, periodoInscripcion };
