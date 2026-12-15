/**
 * Traduce un error de SQLite por dato duplicado (UNIQUE) a un mensaje que Desarrollo Social
 * pueda entender y accionar, en vez de un "Error interno" genérico.
 * Devuelve null si el error no es de ese tipo.
 */
function mensajeDuplicado(err, { correo, matricula } = {}) {
  const code = String((err && err.code) || "");
  if (!code.startsWith("SQLITE_CONSTRAINT")) return null;
  const msg = String(err.message || "");
  if (msg.includes("alumnos.correo")) {
    return `Ya existe otro alumno con el correo ${correo || ""}. Si son hermanos o comparten correo, pide a la familia que use uno distinto (usa "Pedir corrección").`;
  }
  if (msg.includes("alumnos.matricula") || msg.includes("usuarios.usuario")) {
    return `Ya existe una cuenta con la matrícula ${matricula || ""}.`;
  }
  return null;
}
module.exports = { mensajeDuplicado };
