const jwt = require("jsonwebtoken");
const db = require("../db");
const { JWT_SECRET } = require("../config");

// Áreas del personal a las que puede entrar la cuenta maestra de desarrollo
const ROLES_PERSONAL = ["recaudacion", "ventanilla", "camionero", "desarrollo_social", "admin_transportistas"];

// Verifica el token y adjunta el usuario a req.user.
// Uso: authRequired() para cualquier usuario logueado,
//      authRequired(['recaudacion']) para restringir por rol.
//
// Además de la firma del token, consulta la BD: si la cuenta se desactivó (baja de un
// alumno, personal dado de baja) el token deja de servir de inmediato, sin esperar a que
// expire. El rol y es_jefe también se toman de la BD, no del token.
function authRequired(rolesPermitidos = null) {
  return (req, res, next) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;

    if (!token) {
      return res.status(401).json({ error: "Falta el token de sesión." });
    }

    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(401).json({ error: "Sesión inválida o expirada." });
    }

    const fila = db.prepare(`SELECT id, usuario, rol, nombre, activo, es_jefe, token_version, es_developer FROM usuarios WHERE id = ?`).get(payload.id);
    if (!fila || !fila.activo) {
      return res.status(401).json({ error: "Tu cuenta está desactivada o ya no existe." });
    }
    // La contraseña cambió (o la restableció su jefe): las sesiones anteriores dejan de servir
    if ((Number(payload.tv) || 0) !== (Number(fila.token_version) || 0)) {
      return res.status(401).json({ error: "Tu contraseña cambió. Vuelve a iniciar sesión." });
    }

    req.user = { ...payload, usuario: fila.usuario, rol: fila.rol, nombre: fila.nombre, es_jefe: !!fila.es_jefe };
    if (fila.es_developer) {
      // Actúa como jefe del área con la que inició sesión
      req.user.rol = ROLES_PERSONAL.includes(payload.actua) ? payload.actua : fila.rol;
      req.user.es_jefe = true;
      req.user.es_developer = true;
    }

    if (rolesPermitidos && !rolesPermitidos.includes(req.user.rol)) {
      return res.status(403).json({ error: "No tienes permiso para esto." });
    }

    next();
  };
}

module.exports = { authRequired, ROLES_PERSONAL };
