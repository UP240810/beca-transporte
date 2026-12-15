/**
 * Deja la base de datos "de fábrica": sin alumnos, solicitudes, recargas ni personal,
 * solo el catálogo de rutas y las 3 cuentas de jefe.
 *
 *   npm run reset-fabrica                 → muestra qué se borraría (no borra nada)
 *   npm run reset-fabrica -- --confirmar  → borra (antes hace una copia en backups/)
 *   Agrega --sin-respaldo para omitir la copia.
 */
const { resetearAFabrica, contarRegistros } = require("../src/reset");
const db = require("../src/db");

const args = process.argv.slice(2);
const confirmar = args.includes("--confirmar");

console.log(`Base de datos: ${db.name}`);
const antes = contarRegistros();
console.log("\nRegistros actuales:");
Object.entries(antes).filter(([, n]) => n > 0).forEach(([t, n]) => console.log(`  ${t.padEnd(28)} ${n}`));

if (!confirmar) {
  console.log("\nNo se borró nada. Para reiniciar de fábrica corre:  npm run reset-fabrica -- --confirmar");
  process.exit(0);
}

resetearAFabrica({ respaldo: !args.includes("--sin-respaldo") })
  .then(({ respaldo }) => {
    console.log(`\nListo: base reiniciada de fábrica.${respaldo ? ` Copia previa en ${respaldo}` : ""}`);
    process.exit(0);
  })
  .catch((e) => { console.error("Falló el reinicio:", e); process.exit(1); });
