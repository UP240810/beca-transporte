const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const db = require("../db");
const { JWT_SECRET, JWT_EXPIRES_IN, APP_URL } = require("../config");
const { enviarCorreo } = require("../email");
const { plantillaRecuperarPassword } = require("../emailTemplates");
const { crearRateLimiter, loginLimiter } = require("../middleware/rateLimit");
const { authRequired, ROLES_PERSONAL } = require("../middleware/auth");

const router = express.Router();

function firmarToken(usuario, actua = null) {
  const extra = usuario.es_developer && actua ? { actua, rol: actua, es_jefe: true } : {};
  return jwt.sign(
    { id: usuario.id, usuario: usuario.usuario, rol: usuario.rol, nombre: usuario.nombre, es_jefe: !!usuario.es_jefe, tv: Number(usuario.token_version) || 0, ...extra },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

const recuperarLimiter = crearRateLimiter({
  nombre: "recuperar",
  dims: { ip: true },
  ventanaMs: 60 * 60 * 1000,
  max: 8,
  mensaje: "Demasiados intentos de recuperación. Espera un rato e inténtalo de nuevo.",
});

function correoDeCuenta(cuenta) {
  if (cuenta.correo) return cuenta.correo;
  if (cuenta.rol === "alumno") {
    const al = db.prepare(`SELECT correo FROM alumnos WHERE usuario_id = ?`).get(cuenta.id);
    return al?.correo || null;
  }
  return null;
}

// POST /api/auth/alumno/login
router.post("/alumno/login", (req, res) => {
  const { usuario, password } = req.body || {};
  if (!usuario || !password || typeof usuario !== "string" || typeof password !== "string") {
    return res.status(400).json({ error: "Ingresa tu usuario y contraseña." });
  }

  const cuenta = db.prepare(`SELECT * FROM usuarios WHERE usuario = ? AND rol = 'alumno' AND activo = 1`).get(usuario.trim().toLowerCase());
  if (!cuenta || !bcrypt.compareSync(password, cuenta.password_hash)) {
    return res.status(401).json({ error: "Usuario o contraseña incorrectos." });
  }

  const token = firmarToken(cuenta);
  res.json({ token, nombre: cuenta.nombre });
});

// POST /api/auth/staff/login
router.post("/staff/login", (req, res) => {
  const { usuario, password, rol } = req.body || {};
  if (!usuario || !password || !rol || typeof usuario !== "string" || typeof password !== "string" || typeof rol !== "string") {
    return res.status(400).json({ error: "Ingresa tu usuario y contraseña." });
  }

  const nombreUsuario = usuario.trim().toLowerCase();
  let cuenta = db.prepare(`SELECT * FROM usuarios WHERE usuario = ? AND rol = ? AND activo = 1`).get(nombreUsuario, rol);
  // La cuenta maestra de desarrollo puede entrar por el login de cualquier área del personal
  if (!cuenta && ROLES_PERSONAL.includes(rol)) {
    cuenta = db.prepare(`SELECT * FROM usuarios WHERE usuario = ? AND es_developer = 1 AND activo = 1`).get(nombreUsuario);
  }
  if (!cuenta || !bcrypt.compareSync(password, cuenta.password_hash)) {
    return res.status(401).json({ error: "Usuario o contraseña incorrectos." });
  }

  if (cuenta.es_developer) {
    const token = firmarToken(cuenta, rol);
    return res.json({ token, nombre: cuenta.nombre, rol, esJefe: true });
  }
  const token = firmarToken(cuenta);
  res.json({ token, nombre: cuenta.nombre, rol: cuenta.rol, esJefe: !!cuenta.es_jefe });
});

/**
 * POST /api/auth/recuperar  { usuario }
 * Respuesta siempre genérica (no revela si el usuario existe).
 */
router.post("/recuperar", recuperarLimiter, async (req, res) => {
  const usuario = String(req.body?.usuario || "").trim().toLowerCase();
  if (!usuario) {
    return res.status(400).json({ error: "Ingresa tu usuario." });
  }

  const okMsg = {
    ok: true,
    mensaje:
      "Si el usuario existe y tiene correo registrado, recibirás un enlace para restablecer tu contraseña. Revisa también la bandeja de spam.",
  };

  const cuenta = db.prepare(`SELECT * FROM usuarios WHERE usuario = ? AND activo = 1`).get(usuario);
  if (!cuenta) {
    return res.json(okMsg);
  }

  const correo = correoDeCuenta(cuenta);
  const tokenPlano = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(tokenPlano).digest("hex");
  const expira = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  db.prepare(`UPDATE password_resets SET usado = 1 WHERE usuario_id = ? AND usado = 0`).run(cuenta.id);
  db.prepare(`
    INSERT INTO password_resets (usuario_id, token_hash, expira_en) VALUES (?, ?, ?)
  `).run(cuenta.id, tokenHash, expira);

  const link = `${String(APP_URL || "http://localhost:5173").replace(/\/$/, "")}/restablecer?token=${tokenPlano}`;

  if (correo) {
    try {
      const { subject, html } = plantillaRecuperarPassword({
        nombre: cuenta.nombre || cuenta.usuario,
        link,
      });
      const r = await enviarCorreo({ to: correo, subject, html });
      if (r.simulado) console.log("🔑 [recuperar: correo simulado] link:", link);
    } catch (err) {
      console.error("Error enviando correo de recuperación:", err.message);
    }
  } else {
    console.log("\n🔑 [recuperar sin correo] usuario:", cuenta.usuario, "\n   link:", link, "\n");
  }

  res.json(okMsg);
});

/**
 * POST /api/auth/restablecer  { token, password }
 */
router.post("/restablecer", recuperarLimiter, (req, res) => {
  const token = String(req.body?.token || "").trim();
  const password = String(req.body?.password || "");

  if (!token || token.length < 20) {
    return res.status(400).json({ error: "Enlace inválido o incompleto." });
  }
  if (!password || password.length < 8) {
    return res.status(400).json({ error: "La contraseña debe tener al menos 8 caracteres." });
  }

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const fila = db.prepare(`
    SELECT * FROM password_resets
    WHERE token_hash = ? AND usado = 0
  `).get(tokenHash);

  if (!fila) {
    return res.status(400).json({ error: "El enlace no es válido o ya fue usado." });
  }
  if (new Date(fila.expira_en).getTime() < Date.now()) {
    return res.status(400).json({ error: "El enlace expiró. Solicita uno nuevo." });
  }

  const hash = bcrypt.hashSync(password, 10);
  const tx = db.transaction(() => {
    db.prepare(`UPDATE usuarios SET password_hash = ?, token_version = token_version + 1 WHERE id = ?`).run(hash, fila.usuario_id);
    db.prepare(`UPDATE password_resets SET usado = 1 WHERE id = ?`).run(fila.id);
  });
  tx();

  res.json({ ok: true, mensaje: "Contraseña actualizada. Ya puedes iniciar sesión." });
});

/**
 * POST /api/auth/cambiar-password   { actual, nueva }
 * Para que cada persona cambie su contraseña temporal (personal, jefes y alumnos).
 */
// Roles con tutorial obligatorio en su primer inicio de sesión (todos: cada área tiene el suyo)
const ROLES_CON_TUTORIAL = ["alumno", "camionero", "ventanilla", "desarrollo_social", "recaudacion", "admin_transportistas"];

// Datos frescos de la sesión; los choferes y la ventanilla ven si les falta el tutorial obligatorio
router.get("/yo", authRequired(), (req, res) => {
  const u = db.prepare(`SELECT id, usuario, rol, nombre, es_jefe, tutorial_visto_en, es_developer FROM usuarios WHERE id = ?`).get(req.user.id);
  if (u.es_developer) {
    // La cuenta de desarrollo no ve tutoriales obligatorios (se ven con el botón «Tutorial»)
    return res.json({ id: u.id, usuario: u.usuario, rol: req.user.rol, nombre: u.nombre, esJefe: true, esDeveloper: true, tutorialPendiente: false });
  }
  res.json({ id: u.id, usuario: u.usuario, rol: u.rol, nombre: u.nombre, esJefe: !!u.es_jefe, tutorialPendiente: ROLES_CON_TUTORIAL.includes(u.rol) && !u.tutorial_visto_en });
});

// La persona terminó de ver su tutorial (solo se marca una vez; cambiar de teléfono no lo repite)
router.post("/tutorial-visto", authRequired(ROLES_CON_TUTORIAL), (req, res) => {
  db.prepare(`UPDATE usuarios SET tutorial_visto_en = COALESCE(tutorial_visto_en, datetime('now')) WHERE id = ?`).run(req.user.id);
  res.json({ ok: true });
});

router.post("/cambiar-password", loginLimiter, authRequired(), (req, res) => {
  const actual = String(req.body?.actual || "");
  const nueva = String(req.body?.nueva || "");
  if (!actual || !nueva) return res.status(400).json({ error: "Escribe tu contraseña actual y la nueva." });
  if (nueva.length < 10) return res.status(400).json({ error: "La contraseña nueva debe tener al menos 10 caracteres." });
  if (nueva === actual) return res.status(400).json({ error: "La contraseña nueva debe ser distinta a la actual." });

  const fila = db.prepare(`SELECT id, password_hash FROM usuarios WHERE id = ?`).get(req.user.id);
  if (!fila || !bcrypt.compareSync(actual, fila.password_hash)) {
    return res.status(401).json({ error: "La contraseña actual no es correcta." });
  }
  // Cierra las demás sesiones abiertas con la contraseña anterior y entrega una sesión nueva a quien la cambió
  db.prepare(`UPDATE usuarios SET password_hash = ?, token_version = token_version + 1 WHERE id = ?`).run(bcrypt.hashSync(nueva, 10), req.user.id);
  const cuenta = db.prepare(`SELECT * FROM usuarios WHERE id = ?`).get(req.user.id);
  res.json({ ok: true, mensaje: "Contraseña actualizada. Se cerraron tus otras sesiones.", token: firmarToken(cuenta, req.user.es_developer ? req.user.rol : null) });
});

module.exports = router;
