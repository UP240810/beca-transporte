/**
 * Imprime las tablas de tarifas (server/src/tarifas.json) como cuadrícula para compararlas
 * contra las hojas pegadas afuera de las cajas, y lista los pares donde la tarifa cambia
 * según el sentido (A→B ≠ B→A).   npm run tarifas
 */
const { listarTarifas } = require("../src/tarifas");
const { tablas } = listarTarifas();

for (const t of tablas) {
  const w = 5;
  console.log(`\n=== ${t.nombre} ===  (fila = origen, columna = destino, "=" = sin tarifa directa)\n`);
  console.log("".padEnd(17) + t.comunidades.map((c) => c.slice(0, 4).padEnd(w)).join(""));
  t.matriz.forEach((fila, i) => {
    console.log(t.comunidades[i].slice(0, 16).padEnd(17) + fila.map((v) => String(v == null ? "=" : v).padEnd(w)).join(""));
  });
  const dif = [];
  for (let i = 0; i < t.comunidades.length; i++) {
    for (let j = i + 1; j < t.comunidades.length; j++) {
      const a = t.matriz[i][j], b = t.matriz[j][i];
      if (a !== b) dif.push(`${t.comunidades[i]} → ${t.comunidades[j]}: $${a ?? "="}   |   ${t.comunidades[j]} → ${t.comunidades[i]}: $${b ?? "="}`);
    }
  }
  console.log(`\nPares con tarifa distinta según el sentido (${dif.length}) — confirma que así viene en la hoja:`);
  dif.forEach((d) => console.log("  " + d));
}
