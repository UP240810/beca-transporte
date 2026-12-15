/**
 * Reinicio "de fábrica": borra TODOS los datos (alumnos, solicitudes, recargas, viajes, personal,
 * reportes…) y deja solo el catálogo de rutas y las tres cuentas de jefe (ver bootstrap.js).
 * Antes hace una copia de seguridad de la base en la carpeta "backups" junto al archivo de la BD.
 *
 * Dos formas de usarlo:
 *  - Una sola vez en el servidor: define RESET_FABRICA=<cualquier texto único> y reinicia. Solo se
 *    aplica si ese valor es distinto al del último reinicio, así que NO borra otra vez en cada deploy.
 *    Después quita la variable.
 *  - Desde la terminal: npm run reset-fabrica -- --confirmar
 */
const fs = require("fs");
const path = require("path");
const db = require("./db");
const { asegurarBootstrap } = require("./bootstrap");

function tablasDeDatos() {
  return db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'meta'`)
    .all().map((r) => r.name);
}

function contarRegistros() {
  const out = {};
  for (const t of tablasDeDatos()) out[t] = db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n;
  return out;
}

async function resetearAFabrica({ respaldo = true } = {}) {
  let archivoRespaldo = null;
  if (respaldo && db.name && db.name !== ":memory:") {
    const dir = path.join(path.dirname(db.name), "backups");
    fs.mkdirSync(dir, { recursive: true });
    const sello = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
    archivoRespaldo = path.join(dir, `antes-del-reset-${sello}.db`);
    await db.backup(archivoRespaldo);
  }

  db.pragma("foreign_keys = OFF");
  db.transaction(() => {
    for (const t of tablasDeDatos()) db.prepare(`DELETE FROM "${t}"`).run();
    try { db.prepare(`DELETE FROM sqlite_sequence`).run(); } catch { /* sin autoincrementos */ }
  })();
  db.pragma("foreign_keys = ON");
  db.exec("VACUUM");

  asegurarBootstrap(); // vuelve a cargar las rutas y las cuentas de jefe
  return { respaldo: archivoRespaldo };
}

async function resetSiSolicitado() {
  const marca = process.env.RESET_FABRICA;
  if (!marca) return;

  db.exec(`CREATE TABLE IF NOT EXISTS meta (clave TEXT PRIMARY KEY, valor TEXT)`);
  const previo = db.prepare(`SELECT valor FROM meta WHERE clave = 'reset_fabrica'`).get();
  if (previo && previo.valor === marca) {
    console.log("[reset] RESET_FABRICA ya se aplicó con este mismo valor: no se borra nada. Puedes quitar la variable.");
    return;
  }

  console.log("\n[reset] ⚠️  RESET_FABRICA detectada: se borran TODOS los datos y se regresa a fábrica.");
  const { respaldo } = await resetearAFabrica();
  db.prepare(`INSERT INTO meta (clave, valor) VALUES ('reset_fabrica', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`).run(marca);
  console.log(`[reset] Listo. Copia de seguridad previa: ${respaldo || "(sin copia)"}`);
  console.log("[reset] Quita la variable RESET_FABRICA de Railway para evitar confusiones.\n");
}

module.exports = { resetearAFabrica, resetSiSolicitado, contarRegistros };
