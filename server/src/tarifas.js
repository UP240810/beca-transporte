/**
 * Tarifas de referencia de los camiones (hojas pegadas afuera de las cajas).
 * Fila = comunidad de origen, columna = comunidad de destino. Es una SUGERENCIA:
 * Desarrollo Social da el visto bueno al precio de cada estudiante al aprobar su solicitud.
 * Para actualizar precios edita tarifas.json (null = sin tarifa directa, "=" en la hoja).
 */
const data = require("./tarifas.json");

const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

function listarTarifas() {
  return data;
}

/** Devuelve todas las tablas donde existen ambas comunidades (p. ej. Calvillo→Presa sale en las dos). */
function buscarTarifa(origen, destino) {
  const o = norm(origen), d = norm(destino);
  if (!o || !d || o === d) return [];
  const res = [];
  for (const t of data.tablas) {
    const nombres = t.comunidades.map(norm);
    const i = nombres.indexOf(o), j = nombres.indexOf(d);
    if (i < 0 || j < 0) continue;
    res.push({
      tablaId: t.id,
      tabla: t.nombre,
      origen: t.comunidades[i],
      destino: t.comunidades[j],
      tarifa: t.matriz[i][j],          // origen → destino (null = sin tarifa directa)
      tarifaInversa: t.matriz[j][i],   // destino → origen (la hoja impresa no siempre es simétrica)
    });
  }
  return res;
}

module.exports = { listarTarifas, buscarTarifa, norm };
