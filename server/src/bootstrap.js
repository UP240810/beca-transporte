/**
 * Arranque seguro para producción.
 *
 * - NUNCA borra datos (a diferencia de seed.js, que es solo para desarrollo).
 * - Si la tabla de rutas está vacía, carga el catálogo oficial.
 * - Si NO existe ningún usuario de personal, crea las cuentas de jefe de área con una
 *   contraseña tomada de BOOTSTRAP_PASSWORD (mín. 10 caracteres) o, si no está definida,
 *   una contraseña aleatoria distinta por cuenta que se imprime UNA sola vez en los logs.
 *   Cámbialas en cuanto entres (Personal → restablecer contraseña).
 */
const bcrypt = require("bcryptjs");
const db = require("./db");
const { generarPassword } = require("./passwords");

const CATALOGO = [
  ["ARBOLEDAS → CALVILLO", "R001"], ["ARBOLEDAS → EL RODEO", "R002"], ["COLOMOS → MALPASO", "R003"],
  ["CRUCERO DE LAS PILAS → FRACC VALLE DE HUEJUCAR", "R004"], ["EL CUERVERO → MALPASO", "R005"],
  ["EL RODEO → CALVILLO", "R006"], ["EL SALITRE → OJO DE AGUA", "R007"], ["EL TEPALCATE → CALVILLO", "R008"],
  ["EL TEPALCATE → LOS PATOS", "R009"], ["FRACC VALLE DE HUEJUCAR → OJO DE AGUA", "R010"],
  ["LAS ANIMAS → CALVILLO", "R011"], ["LAS TINAJAS → EL SALITRE", "R012"], ["LAS TINAJAS → OJO DE AGUA", "R013"],
  ["LOS ARCOS → CALVILLO", "R014"], ["MESA GRANDE → CALVILLO", "R015"], ["OJO DE AGUA → CALVILLO", "R016"],
  ["OJOCALIENTE → CALVILLO", "R017"], ["POTRERO DE LOS LÓPEZ → CALVILLO", "R018"], ["SAN TADEO → CALVILLO", "R019"],
];

// Cuentas de fábrica: SOLO los tres jefes. Ellos dan de alta al resto:
//   andres              (Recaudación)          → cajeros de la ventanilla de cobros
//   jefe.transportistas (Transportistas)       → choferes
//   jefe.desarrollo     (Desarrollo Social)    → personal de Desarrollo Social que aprueba solicitudes
// Los estudiantes los da de alta Desarrollo Social (al aprobar su solicitud o con "Alta manual").
const JEFES = [
  ["andres", "recaudacion", "Andrés — Jefe de Recaudación"],
  ["jefe.transportistas", "admin_transportistas", "Jefe de Transportistas"],
  ["jefe.desarrollo", "desarrollo_social", "Jefe de Desarrollo Social"],
];

// Cuenta maestra de desarrollo (soporte técnico): entra por el login de CUALQUIER área del
// personal y actúa como jefe de esa área. No aparece en las listas de «Personal», así que
// ningún jefe puede desactivarla ni cambiarle la contraseña. Se crea:
//   - al arrancar por primera vez / después de un reset de fábrica, o
//   - en cualquier arranque si se define DEV_PASSWORD y todavía no existe.
// Usuario: DEV_USUARIO (por defecto "developer"). Contraseña: DEV_PASSWORD, BOOTSTRAP_PASSWORD o aleatoria.
function asegurarDeveloper({ forzar = false } = {}) {
  const existe = db.prepare(`SELECT id FROM usuarios WHERE es_developer = 1`).get();
  if (existe) return null;
  const passEnv = process.env.DEV_PASSWORD;
  if (!forzar && !passEnv) return null;
  if (passEnv && passEnv.length < 12) throw new Error("DEV_PASSWORD debe tener al menos 12 caracteres.");
  const usuario = String(process.env.DEV_USUARIO || "developer").trim().toLowerCase();
  if (db.prepare(`SELECT id FROM usuarios WHERE usuario = ?`).get(usuario)) {
    console.warn(`[bootstrap] No se creó la cuenta de desarrollo: el usuario "${usuario}" ya existe.`);
    return null;
  }
  const pass = passEnv || process.env.BOOTSTRAP_PASSWORD || generarPassword(14);
  db.prepare(`INSERT INTO usuarios (usuario, password_hash, rol, nombre, es_jefe, es_developer) VALUES (?, ?, 'desarrollo_social', 'Desarrollo (soporte)', 1, 1)`)
    .run(usuario, bcrypt.hashSync(pass, 10));
  console.log(`\n[bootstrap] Cuenta maestra de desarrollo creada: ${usuario}` +
    (passEnv || process.env.BOOTSTRAP_PASSWORD ? " (contraseña de la variable de entorno)" : `   contraseña temporal: ${pass}`));
  console.log("[bootstrap] Entra por el login de cualquier área. Cambia la contraseña en «Mi cuenta».\n");
  return { usuario, pass };
}

function asegurarBootstrap() {
  const { n: rutas } = db.prepare(`SELECT COUNT(*) AS n FROM rutas`).get();
  if (rutas === 0) {
    const ins = db.prepare(`INSERT INTO rutas (nombre, codigo, descuento_pct, costo_por_viaje) VALUES (?, ?, 60, 0)`);
    db.transaction(() => CATALOGO.forEach(([nombre, codigo]) => ins.run(nombre, codigo)))();
    console.log(`[bootstrap] Catálogo de ${CATALOGO.length} rutas cargado (precio 0: Desarrollo Social lo fija al aprobar).`);
  }

  const { n: personal } = db.prepare(`SELECT COUNT(*) AS n FROM usuarios WHERE rol <> 'alumno'`).get();
  if (personal > 0) { asegurarDeveloper(); return; }

  const fija = process.env.BOOTSTRAP_PASSWORD;
  if (fija && fija.length < 10) {
    throw new Error("BOOTSTRAP_PASSWORD debe tener al menos 10 caracteres.");
  }
  const ins = db.prepare(`INSERT INTO usuarios (usuario, password_hash, rol, nombre, es_jefe) VALUES (?, ?, ?, ?, 1)`);
  const creadas = [];
  db.transaction(() => {
    for (const [usuario, rol, nombre] of JEFES) {
      const pass = fija || generarPassword(12);
      ins.run(usuario, bcrypt.hashSync(pass, 10), rol, nombre);
      creadas.push({ usuario, pass });
    }
  })();

  console.log("\n[bootstrap] No había personal: se crearon las cuentas de jefe de área.");
  if (fija) {
    console.log("[bootstrap] Todas usan la contraseña de BOOTSTRAP_PASSWORD. Cámbiala al entrar.");
    creadas.forEach((c) => console.log(`   ${c.usuario}`));
  } else {
    console.log("[bootstrap] CONTRASEÑAS TEMPORALES (solo se muestran ahora, guárdalas):");
    creadas.forEach((c) => console.log(`   ${c.usuario.padEnd(22)} ${c.pass}`));
  }
  console.log("");
  asegurarDeveloper({ forzar: true });
}

module.exports = { asegurarBootstrap, asegurarDeveloper };
