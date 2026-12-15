/**
 * Copia de seguridad de la base de datos (segura aunque el servidor esté en uso).
 *   npm run backup                 → server/backups/beca-AAAA-MM-DD-HHMM.db
 *   npm run backup -- /ruta/destino.db
 */
const fs = require("fs");
const path = require("path");
const db = require("../src/db");

const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, (c) => (c === "T" ? "-" : c === ":" ? "" : "-"));
const destino = process.argv[2] || path.join(__dirname, "..", "backups", `beca-${stamp}.db`);
fs.mkdirSync(path.dirname(destino), { recursive: true });

db.backup(destino)
  .then(() => { console.log("Respaldo listo:", destino, `(${(fs.statSync(destino).size / 1024).toFixed(0)} KB)`); process.exit(0); })
  .catch((e) => { console.error("No se pudo respaldar:", e.message); process.exit(1); });
