// Rutas del personal municipal.
//
// Los logins del personal (Desarrollo Social, ventanilla, recaudación, chofer, transportistas)
// ya NO están en rutas públicas como /recarga/login o /camionero/login. Cuelgan de una ruta
// secreta que se define con VITE_STAFF_PATH al compilar (ej. VITE_STAFF_PATH=equipo-calvillo-x7k2).
//
//   /<secreto>                  → lista de accesos del personal
//   /<secreto>/ventanilla       → login de ventanilla
//   /<secreto>/chofer           → login de chofer … etc.
//
// OJO: esto reduce la exposición pero NO es la seguridad real. La protección de verdad está
// en el servidor (contraseñas, límite de intentos y permisos por rol en cada endpoint del API).
const raw = String(import.meta.env.VITE_STAFF_PATH || "").trim().toLowerCase().replace(/^\/+|\/+$/g, "");

// Solo para desarrollo local: en producción el build exige VITE_STAFF_PATH (ver vite.config.js).
export const STAFF_BASE = raw || "acceso-personal";

const SLUGS = {
  desarrollo_social: "desarrollo-social",
  recaudacion: "recaudacion",
  contabilidad: "recaudacion",
  ventanilla: "ventanilla",
  camionero: "chofer",
  admin_transportistas: "transportistas",
};

export const staffHubPath = `/${STAFF_BASE}`;
export const staffSlug = (rol) => SLUGS[rol] || SLUGS.recaudacion;
export const staffLoginPath = (rol) => `/${STAFF_BASE}/${staffSlug(rol)}`;

// Para que un empleado con la sesión vencida regrese a SU login sin que el login sea público:
// se recuerda en este dispositivo la última vez que entró.
const KEY = "staff_login_path";
export function recordarLoginPersonal(rol) {
  try { localStorage.setItem(KEY, staffLoginPath(rol)); } catch { /* sin storage */ }
}
export function loginPersonalGuardado() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
