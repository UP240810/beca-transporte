const express = require("express");
const bcrypt = require("bcryptjs");
const db = require("../db");
const { authRequired } = require("../middleware/auth");
const { generarPassword } = require("../passwords");
const { enviarCorreo, estadoCorreo } = require("../email");

const router = express.Router();

const ROLES_STAFF = ["recaudacion", "ventanilla", "camionero", "desarrollo_social", "admin_transportistas"];

/**
 * Quién da de alta a quién. Solo el JEFE de cada área puede administrar personal:
 *  - Recaudación (Andrés)            → cajeros de la ventanilla de cobros
 *  - Admin. de transportistas        → choferes (camioneros)
 *  - Desarrollo Social (su jefe)     → el personal de Desarrollo Social que aprueba solicitudes
 * Los estudiantes los da de alta Desarrollo Social (aprobando su solicitud o con "Alta manual").
 */
const GESTIONA = {
  recaudacion: { crea: "ventanilla", etiqueta: "Cajeros de ventanilla de cobros", singular: "cajero(a) de ventanilla" },
  admin_transportistas: { crea: "camionero", etiqueta: "Choferes", singular: "chofer" },
  desarrollo_social: { crea: "desarrollo_social", etiqueta: "Personal de Desarrollo Social", singular: "persona de Desarrollo Social" },
};

function soloJefe(req, res, next) {
  const regla = GESTIONA[req.user?.rol];
  if (!req.user?.es_jefe || !regla) {
    return res.status(403).json({ error: "Solo el jefe del área puede administrar personal." });
  }
  req.regla = regla;
  next();
}

/** Lista las cuentas que el jefe administra. Quien no es jefe recibe la lista vacía. */
router.get("/", authRequired(ROLES_STAFF), (req, res) => {
  const regla = GESTIONA[req.user.rol];
  const soyJefe = !!req.user.es_jefe && !!regla;
  const filas = soyJefe
    ? db.prepare(`
        SELECT id, usuario, nombre, correo, activo, es_jefe, creado_en
        FROM usuarios WHERE rol = ? AND es_developer = 0
        ORDER BY es_jefe DESC, nombre COLLATE NOCASE
      `).all(regla.crea)
    : [];

  res.json({
    rol: req.user.rol,
    soyJefe,
    gestiona: regla ? { rol: regla.crea, etiqueta: regla.etiqueta, singular: regla.singular } : null,
    personal: filas.map((f) => ({
      id: f.id,
      usuario: f.usuario,
      nombre: f.nombre,
      correo: f.correo,
      activo: !!f.activo,
      esJefe: !!f.es_jefe,
      creadoEn: f.creado_en,
    })),
  });
});

/**
 * POST /api/personal
 * Body: { nombre, usuario, correo?, password? }
 * Solo jefe. La cuenta se crea con el rol que le toca administrar (ver GESTIONA).
 */
router.post("/", authRequired(ROLES_STAFF), soloJefe, (req, res) => {
  const nombre = String(req.body?.nombre || "").trim();
  const usuario = String(req.body?.usuario || "").trim().toLowerCase();
  const correo = req.body?.correo ? String(req.body.correo).trim().toLowerCase() : null;
  let password = req.body?.password ? String(req.body.password) : null;

  if (!nombre || nombre.length < 3) {
    return res.status(400).json({ error: "Indica el nombre completo (mín. 3 caracteres)." });
  }
  if (!usuario || usuario.length < 3) {
    return res.status(400).json({ error: "Indica un usuario de acceso (mín. 3 caracteres)." });
  }
  if (!/^[a-z0-9._-]+$/.test(usuario)) {
    return res.status(400).json({ error: "Usuario: solo letras minúsculas, números, punto, guion o guion bajo." });
  }
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
    return res.status(400).json({ error: "Correo inválido." });
  }
  if (db.prepare(`SELECT id FROM usuarios WHERE usuario = ?`).get(usuario)) {
    return res.status(409).json({ error: "Ese usuario ya existe. Elige otro." });
  }

  if (!password || password.length < 8) password = generarPassword();

  const info = db.prepare(`
    INSERT INTO usuarios (usuario, password_hash, rol, nombre, activo, es_jefe, correo)
    VALUES (?, ?, ?, ?, 1, 0, ?)
  `).run(usuario, bcrypt.hashSync(password, 10), req.regla.crea, nombre, correo);

  res.status(201).json({
    ok: true,
    id: info.lastInsertRowid,
    usuario,
    nombre,
    correo,
    rol: req.regla.crea,
    passwordTemporal: password,
    mensaje: "Cuenta creada. Entrégale el usuario y la contraseña temporal; la cambia al entrar (Mi cuenta).",
  });
});

/** Activar / desactivar (nunca a uno mismo ni a un jefe). */
router.patch("/:id/activo", authRequired(ROLES_STAFF), soloJefe, (req, res) => {
  const id = Number(req.params.id);
  const activo = req.body?.activo === true || req.body?.activo === 1 || req.body?.activo === "1";

  const fila = db.prepare(`SELECT * FROM usuarios WHERE id = ? AND rol = ? AND es_developer = 0`).get(id, req.regla.crea);
  if (!fila) return res.status(404).json({ error: "Persona no encontrada en tu área." });
  if (fila.id === req.user.id) return res.status(400).json({ error: "No puedes desactivar tu propia cuenta." });
  if (fila.es_jefe) return res.status(400).json({ error: "No se puede desactivar a un jefe de área." });

  db.prepare(`UPDATE usuarios SET activo = ? WHERE id = ?`).run(activo ? 1 : 0, id);
  res.json({ ok: true, id, activo: !!activo });
});

/** Restablecer la contraseña de alguien de tu equipo (la tuya la cambias en "Mi cuenta"). */
router.post("/:id/reset-password", authRequired(ROLES_STAFF), soloJefe, (req, res) => {
  const id = Number(req.params.id);
  const fila = db.prepare(`SELECT * FROM usuarios WHERE id = ? AND rol = ? AND es_developer = 0`).get(id, req.regla.crea);
  if (!fila) return res.status(404).json({ error: "Persona no encontrada en tu área." });
  if (fila.id === req.user.id || fila.es_jefe) {
    return res.status(400).json({ error: "La contraseña de un jefe se cambia desde Mi cuenta." });
  }

  const password = generarPassword();
  db.prepare(`UPDATE usuarios SET password_hash = ?, token_version = token_version + 1 WHERE id = ?`).run(bcrypt.hashSync(password, 10), id);
  res.json({
    ok: true,
    usuario: fila.usuario,
    passwordTemporal: password,
    mensaje: "Contraseña restablecida. Entrégala de forma segura.",
  });
});

/** GET /api/personal/correo-estado — ¿están saliendo los correos? (sin secretos) */
router.get("/correo-estado", authRequired(["desarrollo_social", "recaudacion"]), (req, res) => {
  res.json(estadoCorreo());
});

/** POST /api/personal/correo-prueba { para } — manda un correo de prueba para comprobar la configuración */
router.post("/correo-prueba", authRequired(["desarrollo_social", "recaudacion"]), async (req, res) => {
  const para = String(req.body?.para || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para)) return res.status(400).json({ error: "Escribe un correo válido." });
  try {
    const r = await enviarCorreo({
      to: para,
      subject: "Prueba de correo — Beca de Transporte Calvillo",
      html: `<p>Este es un correo de prueba enviado por <strong>${String(req.user.nombre || req.user.usuario).replace(/[<>&]/g, "")}</strong> desde el sistema de Beca de Transporte.</p><p>Si lo recibiste, los estudiantes también recibirán su usuario y contraseña al ser aprobados.</p>`,
    });
    if (r.simulado) return res.status(503).json({ ok: false, error: "No hay proveedor de correo configurado: no se envió nada.", estado: estadoCorreo() });
    res.json({ ok: true, via: r.via, mensaje: `Correo enviado a ${para} por ${r.via}. Revisa también la carpeta de spam.`, estado: estadoCorreo() });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message, estado: estadoCorreo() });
  }
});

module.exports = router;
