/**
 * Pruebas de los cambios de diciembre 2026 (listos para usuarios reales):
 *  - Estudiantes con UNA o DOS rutas: saldo por tramo, cobro correcto de cada tramo, trasbordo sin "cooldown".
 *  - Hora local de Calvillo en reportes (un viaje a las 19:30 no se va al día siguiente).
 *  - Correo de aprobación con usuario y contraseña por Brevo / Resend / SMTP, y diagnóstico del correo.
 *  - Devoluciones con motivo, que restan en el corte.
 *  - Cambiar la contraseña cierra las sesiones abiertas.
 *  - Tutorial de primer inicio también para estudiantes.
 *
 *   cd server && node --test tests/dic2026.test.js
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "beca-dic-"));
process.env.NODE_ENV = "test";
process.env.DB_PATH = path.join(TMP, "dic.db");
process.env.JWT_SECRET = "secreto-dic-1234567890";
process.env.QR_SECRET = "qr-dic-1234567890";
process.env.BOOTSTRAP_PASSWORD = "Piloto-Prueba-2026";
process.env.APP_URL = "https://beca.example.com";
process.env.BREVO_API_KEY = "xkeysib-prueba";
process.env.BREVO_FROM = "Beca de Transporte Calvillo <beca.calvillo@example.com>";
delete process.env.RESEND_API_KEY;
delete process.env.SMTP_HOST;
delete process.env.REDIS_URL;

// --- Brevo falso: se intercepta fetch SOLO para api.brevo.com ---
const brevo = { enviados: [], fallar: null };
const fetchReal = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith("https://api.brevo.com/")) {
    assert.equal(opts.headers["api-key"], process.env.BREVO_API_KEY);
    const body = JSON.parse(opts.body);
    if (brevo.fallar) return new Response(JSON.stringify({ code: "unauthorized", message: brevo.fallar }), { status: 401 });
    brevo.enviados.push(body);
    return new Response(JSON.stringify({ messageId: `<brevo-${brevo.enviados.length}@test>` }), { status: 201 });
  }
  return fetchReal(url, opts);
};

const app = require("../src/app");
const db = require("../src/db");
const { asegurarBootstrap } = require("../src/bootstrap");

const PASS = process.env.BOOTSTRAP_PASSWORD;
let server, BASE;
const S = {};
const logOriginal = console.log, warnOriginal = console.warn, errOriginal = console.error;

async function call(method, ruta, { body, token, ip = "10.9.0.1" } = {}) {
  const h = { "x-forwarded-for": ip };
  if (body !== undefined) h["Content-Type"] = "application/json";
  if (token) h.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${ruta}`, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* CSV */ }
  return { status: res.status, data, text };
}
async function loginStaff(usuario, rol, password = PASS, ip = "10.9.1.1") {
  const r = await call("POST", "/auth/staff/login", { body: { usuario, password, rol }, ip });
  assert.equal(r.status, 200, `login ${usuario}: ${r.text}`);
  return r.data.token;
}
const PDF = "data:application/pdf;base64," + Buffer.from("%PDF-1.4\n%%EOF").toString("base64");
function solicitud(over = {}) {
  return {
    nombre: "Luz", apellidos: "Trasbordo Díaz", celular: "4651110000", correo: "luz@example.com",
    escuela: "UTC", carrera: "TI", grado: "1", matricula: "dos0001", direccion: "Calle 1", coloniaLocalidad: "Centro",
    trayectos: ["De El Rodeo a Calvillo", "De Calvillo a la UTC"],
    fotoBase64: "data:image/png;base64,iVBORw0KGgo=",
    estudioSocioeconomico: { vivienda: { tipo: "propia", techoLamina: "no", paredes: "1", piso: "1" }, familiares: [], ingresos: {}, egresos: {} },
    documentos: ["acta_nacimiento", "curp", "identificacion", "constancia_estudios", "comprobante_domicilio"].map((tipo) => ({ tipo, nombreArchivo: `${tipo}.pdf`, dataBase64: PDF })),
    ...over,
  };
}
async function pase(tokenAlumno) {
  const r = await call("GET", "/alumno/qr-token", { token: tokenAlumno });
  assert.equal(r.status, 200, r.text);
  return r.data.token;
}

before(async () => {
  console.log = () => {}; console.warn = () => {}; console.error = () => {};
  asegurarBootstrap();
  await new Promise((ok) => { server = app.listen(0, "127.0.0.1", ok); });
  BASE = `http://127.0.0.1:${server.address().port}/api`;
  S.ds = await loginStaff("jefe.desarrollo", "desarrollo_social");
  S.recau = await loginStaff("andres", "recaudacion");
  S.transp = await loginStaff("jefe.transportistas", "admin_transportistas");
  const caja = await call("POST", "/personal", { token: S.recau, body: { nombre: "Caja Dic", usuario: "caja.dic" } });
  S.vent = await loginStaff("caja.dic", "ventanilla", caja.data.passwordTemporal);
  const ch1 = await call("POST", "/personal", { token: S.transp, body: { nombre: "Chofer Uno", usuario: "chofer.uno" } });
  const ch2 = await call("POST", "/personal", { token: S.transp, body: { nombre: "Chofer Dos", usuario: "chofer.dos" } });
  S.chofer1 = await loginStaff("chofer.uno", "camionero", ch1.data.passwordTemporal);
  S.chofer2 = await loginStaff("chofer.dos", "camionero", ch2.data.passwordTemporal);
  const rutas = (await call("GET", "/rutas")).data;
  S.rA = rutas.find((r) => r.codigo === "R006"); // EL RODEO → CALVILLO
  S.rB = rutas.find((r) => r.codigo === "R014"); // LOS ARCOS → CALVILLO
  S.rC = rutas.find((r) => r.codigo === "R016");
});

after(() => {
  console.log = logOriginal; console.warn = warnOriginal; console.error = errOriginal;
  global.fetch = fetchReal;
  server?.close();
  try { db.close(); } catch { /* */ }
  fs.rmSync(TMP, { recursive: true, force: true });
});

// =====================================================================
describe("A. Correo de aprobación con usuario y contraseña", () => {
  it("al aprobar, el estudiante recibe AUTOMÁTICAMENTE un correo con su usuario y contraseña (Brevo)", async () => {
    const s = await call("POST", "/solicitudes", { body: solicitud(), ip: "10.9.2.1" });
    assert.equal(s.status, 201, s.text);
    S.folio = s.data.folio;
    const recibidos = brevo.enviados.length; // ya llegó el de "solicitud recibida"
    assert.ok(recibidos >= 1);
    assert.match(brevo.enviados.at(-1).subject, /recib/i);

    const ap = await call("POST", `/solicitudes/${S.folio}/aprobar`, { token: S.ds, body: { rutasAsignadas: [
      { rutaId: S.rA.id, costo_por_viaje: 20 }, { rutaId: S.rB.id, costo_por_viaje: 15 },
    ] } });
    assert.equal(ap.status, 200, ap.text);
    assert.equal(ap.data.correoEnviado, true);
    assert.equal(ap.data.usuario, "dos0001");
    const correo = brevo.enviados.at(-1);
    assert.deepEqual(correo.to, [{ email: "luz@example.com" }]);
    assert.equal(correo.sender.email, "beca.calvillo@example.com");
    assert.match(correo.subject, /aprobada/i);
    assert.ok(correo.htmlContent.includes("dos0001"), "el correo trae el usuario");
    assert.ok(correo.htmlContent.includes(ap.data.password), "el correo trae la contraseña");
    // con los datos del correo, el estudiante entra
    const login = await call("POST", "/auth/alumno/login", { body: { usuario: "dos0001", password: ap.data.password }, ip: "10.9.2.2" });
    assert.equal(login.status, 200);
    S.alumno = login.data.token;
  });

  it("si el proveedor rechaza el correo, la aprobación NO se pierde: responde correoEnviado=false con los datos para dárselos en persona", async () => {
    brevo.fallar = "Key not found";
    const s = await call("POST", "/solicitudes", { body: solicitud({ matricula: "dos0002", correo: "otro@example.com", trayectos: ["De Los Arcos a Calvillo"] }), ip: "10.9.2.3" });
    const ap = await call("POST", `/solicitudes/${s.data.folio}/aprobar`, { token: S.ds, body: { rutasAsignadas: [{ rutaId: S.rB.id, costo_por_viaje: 15 }] } });
    brevo.fallar = null;
    assert.equal(ap.status, 200);
    assert.equal(ap.data.correoEnviado, false);
    assert.ok(ap.data.password && ap.data.usuario === "dos0002");
    const est = await call("GET", "/personal/correo-estado", { token: S.ds });
    assert.equal(est.status, 200);
    assert.equal(est.data.proveedor, "brevo");
    assert.equal(est.data.ultimoEnvio.ok, false);
    assert.match(est.data.ultimoEnvio.error, /Key not found/);
    assert.ok(!JSON.stringify(est.data).includes(process.env.BREVO_API_KEY), "nunca expone la clave");
  });

  it("'Reenviar acceso' manda un correo nuevo con otra contraseña", async () => {
    const r = await call("POST", "/alumnos/dos0002/reenviar-acceso", { token: S.ds });
    assert.equal(r.status, 200);
    assert.equal(r.data.correoEnviado, true);
    assert.ok(brevo.enviados.at(-1).htmlContent.includes(r.data.password));
  });

  it("correo de prueba: solo Desarrollo Social y Recaudación; valida el correo", async () => {
    assert.equal((await call("POST", "/personal/correo-prueba", { token: S.vent, body: { para: "a@b.com" } })).status, 403);
    assert.equal((await call("POST", "/personal/correo-prueba", { token: S.ds, body: { para: "no-es-correo" } })).status, 400);
    const ok = await call("POST", "/personal/correo-prueba", { token: S.recau, body: { para: "andres@example.com" } });
    assert.equal(ok.status, 200, ok.text);
    assert.equal(brevo.enviados.at(-1).to[0].email, "andres@example.com");
  });
});

// =====================================================================
describe("B. Estudiante con DOS rutas (trasbordo)", () => {
  it("la ventanilla ve sus dos tramos con su precio y el costo de un viaje completo", async () => {
    const f = await call("GET", "/recargas/alumno/dos0001", { token: S.vent });
    assert.equal(f.status, 200);
    assert.equal(f.data.dosRutas, true);
    assert.deepEqual(f.data.rutas.map((r) => [r.id, r.costoBoleto, r.costoEstudiante, r.viajes]), [[S.rA.id, 20, 8, 0], [S.rB.id, 15, 6, 0]]);
    assert.equal(f.data.costoPorViaje, 14); // 8 + 6
  });

  it("recargar 5 viajes completos cobra cada tramo a SU precio ($70) y carga 5 viajes en cada ruta", async () => {
    const r = await call("POST", "/recargas", { token: S.vent, body: { matricula: "dos0001", viajes: 5 } });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.data.monto, 70);
    assert.deepEqual(r.data.saldoPorRuta.map((x) => x.viajes), [5, 5]);
    assert.equal(r.data.saldoNuevo, 10);
  });

  it("recargar por monto: $100 alcanzan 7 viajes completos ($98), sin fracciones", async () => {
    const r = await call("POST", "/recargas", { token: S.vent, body: { matricula: "dos0001", monto: 100 } });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.data.monto, 98);
    assert.deepEqual(r.data.saldoPorRuta.map((x) => x.viajes), [12, 12]);
  });

  it("recargar solo un tramo (por ruta) y respetar el tope de $500", async () => {
    const r = await call("POST", "/recargas", { token: S.vent, body: { matricula: "dos0001", porRuta: [{ rutaId: S.rB.id, viajes: 3 }] } });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.data.monto, 18);
    assert.deepEqual(r.data.saldoPorRuta.map((x) => x.viajes), [12, 15]);
    const ajena = await call("POST", "/recargas", { token: S.vent, body: { matricula: "dos0001", porRuta: [{ rutaId: S.rC.id, viajes: 1 }] } });
    assert.equal(ajena.status, 400);
    const tope = await call("POST", "/recargas", { token: S.vent, body: { matricula: "dos0001", viajes: 36 } }); // 36 × 14 = 504
    assert.equal(tope.status, 400);
    assert.equal(tope.data.maxViajes, 35);
  });

  it("trasbordo: el chofer de la ruta 1 y luego el de la ruta 2 lo validan seguido (sin 'cooldown'), cada uno descuenta SU tramo", async () => {
    const v1 = await call("POST", "/validaciones", { token: S.chofer1, body: { qrToken: await pase(S.alumno), rutaId: S.rA.id } });
    assert.equal(v1.data.resultado, "valido", v1.text);
    assert.equal(v1.data.alumno.viajesRestantes, 11);
    const v2 = await call("POST", "/validaciones", { token: S.chofer2, body: { qrToken: await pase(S.alumno), rutaId: S.rB.id } });
    assert.equal(v2.data.resultado, "valido", v2.text);
    assert.equal(v2.data.alumno.viajesRestantes, 14);
    // otra vez en la ruta 1 en menos de 30 min: eso sí es cooldown
    const v3 = await call("POST", "/validaciones", { token: S.chofer1, body: { qrToken: await pase(S.alumno), rutaId: S.rA.id } });
    assert.equal(v3.data.resultado, "cooldown");
    const t = db.prepare("SELECT viajes_restantes v FROM alumnos WHERE matricula = 'dos0001'").get().v;
    assert.equal(t, 25);
  });

  it("cada viaje guarda el precio de su tramo; si después cambia el precio, el reporte viejo no cambia", async () => {
    const viajes = db.prepare("SELECT ruta_id, costo_boleto, via_manual, fuera_de_linea FROM viajes_consumidos WHERE resultado = 'valido' ORDER BY id").all();
    assert.deepEqual(viajes.map((v) => [v.ruta_id, v.costo_boleto, v.via_manual]), [[S.rA.id, 20, 0], [S.rB.id, 15, 0]]);
    await call("PATCH", `/rutas/${S.rA.id}`, { token: S.ds, body: { costo_por_viaje: 30 } });
    const mes = await call("GET", "/reportes/viajes-mensual", { token: S.ds });
    assert.equal(mes.data.sum100, 35, "20 + 15, no 30 + 15");
    await call("PATCH", `/rutas/${S.rA.id}`, { token: S.ds, body: { costo_por_viaje: 20 } });
  });

  it("el manifiesto de cada ruta trae el saldo de ESE tramo", async () => {
    const mA = await call("GET", `/rutas/${S.rA.id}/manifiesto`, { token: S.chofer1 });
    const mB = await call("GET", `/rutas/${S.rB.id}/manifiesto`, { token: S.chofer2 });
    assert.equal(mA.data.alumnos.find((a) => a.matricula === "dos0001").viajesRestantes, 11);
    assert.equal(mB.data.alumnos.find((a) => a.matricula === "dos0001").viajesRestantes, 14);
  });

  it("si un tramo se queda en cero, ese chofer rechaza por saldo aunque el otro tramo tenga viajes", async () => {
    const a = db.prepare("SELECT id FROM alumnos WHERE matricula = 'dos0001'").get();
    db.prepare("UPDATE alumno_rutas SET viajes_restantes = 0 WHERE alumno_id = ? AND ruta_id = ?").run(a.id, S.rA.id);
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-2 hours')").run();
    const v = await call("POST", "/validaciones", { token: S.chofer1, body: { qrToken: await pase(S.alumno), rutaId: S.rA.id } });
    assert.equal(v.data.resultado, "sin-saldo");
    const v2 = await call("POST", "/validaciones", { token: S.chofer2, body: { qrToken: await pase(S.alumno), rutaId: S.rB.id } });
    assert.equal(v2.data.resultado, "valido");
    db.prepare("UPDATE alumno_rutas SET viajes_restantes = 11 WHERE alumno_id = ? AND ruta_id = ?").run(a.id, S.rA.id);
    db.prepare("UPDATE alumnos SET viajes_restantes = (SELECT SUM(viajes_restantes) FROM alumno_rutas WHERE alumno_id = ?) WHERE id = ?").run(a.id, a.id);
  });

  it("la app del estudiante muestra el saldo de cada ruta y su equivalente en pesos", async () => {
    const me = await call("GET", "/alumno/me", { token: S.alumno });
    assert.equal(me.status, 200);
    assert.equal(me.data.dosRutas, true);
    assert.deepEqual(me.data.rutas.map((r) => r.viajes), [11, 13]);
    assert.equal(me.data.viajesCompletos, 11);
    assert.equal(me.data.saldoPesos, 11 * 8 + 13 * 6);
    assert.equal(me.data.costoEstudiante, 14);
  });

  it("devolución: exige motivo; sin ruta devuelve viajes completos; con ruta solo ese tramo; nunca deja negativos", async () => {
    const sinMotivo = await call("POST", "/recargas/devolucion", { token: S.vent, body: { matricula: "dos0001", viajes: 1 } });
    assert.equal(sinMotivo.status, 400);
    const completa = await call("POST", "/recargas/devolucion", { token: S.vent, body: { matricula: "dos0001", viajes: 2, motivo: "Se cambió de escuela" } });
    assert.equal(completa.status, 200, completa.text);
    assert.equal(completa.data.monto, 28);
    const tramo = await call("POST", "/recargas/devolucion", { token: S.vent, body: { matricula: "dos0001", porRuta: [{ rutaId: S.rB.id, viajes: 2 }], motivo: "Error de captura" } });
    assert.equal(tramo.status, 200, tramo.text);
    assert.equal(tramo.data.monto, 12);
    const demasiado = await call("POST", "/recargas/devolucion", { token: S.vent, body: { matricula: "dos0001", porRuta: [{ rutaId: S.rA.id, viajes: 99 }], motivo: "x prueba" } });
    assert.equal(demasiado.status, 400);
    assert.deepEqual((await call("GET", "/alumno/me", { token: S.alumno })).data.rutas.map((r) => r.viajes), [9, 9]);
  });

  it("el corte del día resta las devoluciones (efectivo neto)", async () => {
    const hoy = await call("GET", "/recargas/hoy", { token: S.vent });
    assert.equal(hoy.data.totalRecargado, 70 + 98 + 18);
    assert.equal(hoy.data.totalDevuelto, 28 + 12);
    assert.equal(hoy.data.totalMonto, 186 - 40);
    const csv = await call("GET", "/recargas/cortes", { token: S.vent });
    assert.equal(csv.status, 200);
    assert.match(csv.text, /Devolución/);
    assert.match(csv.text, /SUBTOTAL 40% \(neto\),,146/);
  });
});

// =====================================================================
describe("C. Estudiante con UNA ruta sigue funcionando igual", () => {
  it("recarga, viaje y saldo", async () => {
    const r = await call("POST", "/recargas", { token: S.vent, body: { matricula: "dos0002", monto: 30 } });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.data.viajes, 5);
    assert.equal(r.data.monto, 30);
    assert.equal(r.data.dosRutas, false);
    const v = await call("POST", "/validaciones", { token: S.chofer2, body: { matricula: "DOS0002", rutaId: S.rB.id } });
    assert.equal(v.data.resultado, "valido");
    assert.equal(v.data.viaManual, true);
    assert.equal(v.data.alumno.viajesRestantes, 4);
    const fila = db.prepare("SELECT via_manual, fuera_de_linea FROM viajes_consumidos ORDER BY id DESC LIMIT 1").get();
    assert.deepEqual([fila.via_manual, fila.fuera_de_linea], [1, 0]);
  });

  it("un escaneo hecho sin señal queda marcado como fuera de línea", async () => {
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-3 hours')").run();
    const v = await call("POST", "/validaciones", { token: S.chofer2, body: { matricula: "dos0002", rutaId: S.rB.id, escaneadoEn: new Date(Date.now() - 60000).toISOString() } });
    assert.equal(v.data.resultado, "valido");
    assert.equal(db.prepare("SELECT fuera_de_linea f FROM viajes_consumidos ORDER BY id DESC LIMIT 1").get().f, 1);
  });

  it("alta manual: máximo dos rutas, sin repetir, y que existan", async () => {
    const base = { nombre: "M", apellidos: "N", telefono: "1", correo: "m@example.com", escuela: "E", carrera: "C", grado: "1", matricula: "man0001" };
    assert.equal((await call("POST", "/alumnos", { token: S.ds, body: { ...base, rutaIds: [S.rA.id, S.rB.id, S.rC.id] } })).status, 400);
    assert.equal((await call("POST", "/alumnos", { token: S.ds, body: { ...base, rutaIds: [S.rA.id, S.rA.id] } })).status, 400);
    assert.equal((await call("POST", "/alumnos", { token: S.ds, body: { ...base, rutaIds: [99999] } })).status, 400);
    assert.equal((await call("POST", "/alumnos", { token: S.ds, body: { ...base, correo: "malo", rutaIds: [S.rA.id] } })).status, 400);
    const ok = await call("POST", "/alumnos", { token: S.ds, body: { ...base, rutaIds: [S.rA.id, S.rB.id] } });
    assert.equal(ok.status, 201, ok.text);
    assert.equal(ok.data.correoEnviado, true);
  });

  it("editar a un alumno con el correo de otro da un mensaje claro (409), no error 500", async () => {
    const a = db.prepare("SELECT id FROM alumnos WHERE matricula = 'man0001'").get();
    const r = await call("PATCH", `/alumnos/${a.id}`, { token: S.ds, body: { correo: "luz@example.com" } });
    assert.equal(r.status, 409);
  });
});

// =====================================================================
describe("D. Hora local de Calvillo (UTC−6)", () => {
  it("un viaje a las 19:30 de Calvillo (01:30 UTC del día siguiente) cuenta en SU día", async () => {
    const a = db.prepare("SELECT id FROM alumnos WHERE matricula = 'dos0002'").get();
    const ch = db.prepare("SELECT id FROM usuarios WHERE usuario = 'chofer.dos'").get();
    db.prepare(`INSERT INTO viajes_consumidos (alumno_id, ruta_id, operador_usuario_id, resultado, creado_en, costo_boleto)
                VALUES (?, ?, ?, 'valido', '2026-03-11 01:30:00', 15)`).run(a.id, S.rB.id, ch.id);
    const dia10 = await call("GET", "/validaciones/resumen?fecha=2026-03-10", { token: S.chofer2 });
    const dia11 = await call("GET", "/validaciones/resumen?fecha=2026-03-11", { token: S.chofer2 });
    assert.equal(dia10.data.validos, 1);
    assert.equal(dia11.data.validos, 0);
    const tr = await call("GET", "/reportes/transportistas?desde=2026-03-10&hasta=2026-03-10", { token: S.transp });
    assert.equal(tr.data.totalViajes, 1);
  });

  it("los CSV muestran la hora local", async () => {
    const csv = await call("GET", "/contabilidad/viajes.csv?desde=2026-03-10&hasta=2026-03-10", { token: S.recau });
    assert.match(csv.text, /2026-03-10 19:30:00/);
    assert.doesNotMatch(csv.text, /2026-03-11 01:30:00/);
  });
});

// =====================================================================
describe("E. Sesiones y tutoriales", () => {
  it("cambiar la contraseña cierra las otras sesiones y entrega una sesión nueva", async () => {
    const otra = await loginStaff("caja.dic", "ventanilla", undefined, "10.9.5.1").catch(() => null);
    assert.equal(otra, null, "la contraseña temporal no es la de fábrica");
    const tok1 = S.vent;
    const tokNueva = (await call("POST", "/personal", { token: S.recau, body: { nombre: "Caja Dos", usuario: "caja.dos" } })).data;
    const t1 = await loginStaff("caja.dos", "ventanilla", tokNueva.passwordTemporal, "10.9.5.2");
    const t2 = await loginStaff("caja.dos", "ventanilla", tokNueva.passwordTemporal, "10.9.5.3");
    const r = await call("POST", "/auth/cambiar-password", { token: t1, body: { actual: tokNueva.passwordTemporal, nueva: "ClaveNueva-2026x" }, ip: "10.9.5.4" });
    assert.equal(r.status, 200, r.text);
    assert.ok(r.data.token);
    assert.equal((await call("GET", "/auth/yo", { token: t2 })).status, 401, "la otra sesión se cerró");
    assert.equal((await call("GET", "/auth/yo", { token: r.data.token })).status, 200, "la sesión nueva sirve");
    assert.equal((await call("GET", "/auth/yo", { token: tok1 })).status, 200, "las sesiones de otras personas no se tocan");
  });

  it("cuando el jefe restablece la contraseña de alguien, esa persona tiene que volver a entrar", async () => {
    const lista = await call("GET", "/personal", { token: S.transp });
    const ch = lista.data.personal.find((p) => p.usuario === "chofer.uno");
    const r = await call("POST", `/personal/${ch.id}/reset-password`, { token: S.transp });
    assert.equal(r.status, 200);
    assert.equal((await call("GET", "/auth/yo", { token: S.chofer1 })).status, 401);
  });

  it("los estudiantes también tienen tutorial de primer inicio, que se marca una sola vez", async () => {
    assert.equal((await call("GET", "/auth/yo", { token: S.alumno })).data.tutorialPendiente, true);
    assert.equal((await call("POST", "/auth/tutorial-visto", { token: S.alumno })).status, 200);
    assert.equal((await call("GET", "/auth/yo", { token: S.alumno })).data.tutorialPendiente, false);
  });

  it("login con datos que no son texto responde 400, no 500", async () => {
    assert.equal((await call("POST", "/auth/alumno/login", { body: { usuario: 123, password: ["x"] }, ip: "10.9.5.9" })).status, 400);
    assert.equal((await call("POST", "/auth/staff/login", { body: { usuario: {}, password: "x", rol: "ventanilla" }, ip: "10.9.5.9" })).status, 400);
  });
});

// =====================================================================
describe("G. Límite de peticiones por cuenta (no por IP compartida)", () => {
  it("un estudiante consultando su pase cada 3 s durante 20 min no se bloquea, y otros de su misma red tampoco", async () => {
    for (let i = 0; i < 420; i++) {
      const r = await call("GET", "/alumno/pase-estado/x", { token: S.alumno, ip: "10.9.7.1" });
      assert.notEqual(r.status, 429, `bloqueado en la consulta ${i + 1}`);
    }
  });
});

// =====================================================================
describe("F. Periodo de inscripción configurable", () => {
  it("sin fechas, las inscripciones están abiertas", async () => {
    const r = await call("GET", "/config/publica");
    assert.equal(r.status, 200);
    assert.equal(r.data.inscripciones.abierta, true);
  });
  it("solo Desarrollo Social cambia el periodo, con fechas válidas", async () => {
    assert.equal((await call("PUT", "/config/inscripciones", { token: S.vent, body: { abre: "2026-01-01" } })).status, 403);
    assert.equal((await call("PUT", "/config/inscripciones", { token: S.ds, body: { abre: "mañana" } })).status, 400);
    assert.equal((await call("PUT", "/config/inscripciones", { token: S.ds, body: { abre: "2026-02-10", cierra: "2026-02-01" } })).status, 400);
  });
  it("cerradas: una solicitud nueva se rechaza, pero quien tiene una corrección sí puede reenviar", async () => {
    const ok = await call("PUT", "/config/inscripciones", { token: S.ds, body: { abre: "2020-01-01", cierra: "2020-01-31" } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.inscripciones.estado, "cerrada");
    const nueva = await call("POST", "/solicitudes", { body: solicitud({ matricula: "cerr0001", correo: "cerr@example.com" }), ip: "10.9.6.1" });
    assert.equal(nueva.status, 403);
    assert.match(nueva.data.error, /cerraron/);
    // alguien con corrección pendiente
    const s = db.prepare(`INSERT INTO solicitudes (folio, nombre, apellidos, telefono, correo, escuela, carrera, grado, matricula, estado)
      VALUES ('SOL-CORR-1', 'Ana', 'C', '1', 'corr@example.com', 'E', 'C', '1', 'corr0001', 'corregir')`).run();
    assert.ok(s.changes);
    const reenvio = await call("POST", "/solicitudes", { body: solicitud({ matricula: "corr0001", correo: "corr@example.com" }), ip: "10.9.6.2" });
    assert.equal(reenvio.status, 201, reenvio.text);
    // se vuelven a abrir
    await call("PUT", "/config/inscripciones", { token: S.ds, body: { abre: null, cierra: null } });
    assert.equal((await call("GET", "/config/publica")).data.inscripciones.abierta, true);
  });
});

// =====================================================================
describe("H. Cuenta maestra de desarrollo", () => {
  it("se crea en el primer arranque y entra por el login de cualquier área, como jefe de esa área", async () => {
    const dev = db.prepare(`SELECT usuario, es_developer FROM usuarios WHERE es_developer = 1`).get();
    assert.ok(dev, "existe la cuenta de desarrollo");
    for (const rol of ["recaudacion", "ventanilla", "camionero", "desarrollo_social", "admin_transportistas"]) {
      const r = await call("POST", "/auth/staff/login", { body: { usuario: dev.usuario, password: PASS, rol }, ip: "10.9.8.1" });
      assert.equal(r.status, 200, `${rol}: ${r.text}`);
      assert.equal(r.data.rol, rol); assert.equal(r.data.esJefe, true);
      const yo = await call("GET", "/auth/yo", { token: r.data.token });
      assert.equal(yo.data.rol, rol); assert.equal(yo.data.tutorialPendiente, false);
    }
  });

  it("puede usar las pantallas de cada área y no aparece en «Personal»", async () => {
    const dev = db.prepare(`SELECT usuario FROM usuarios WHERE es_developer = 1`).get().usuario;
    const tDS = (await call("POST", "/auth/staff/login", { body: { usuario: dev, password: PASS, rol: "desarrollo_social" }, ip: "10.9.8.2" })).data.token;
    assert.equal((await call("GET", "/solicitudes", { token: tDS })).status, 200);
    const tRec = (await call("POST", "/auth/staff/login", { body: { usuario: dev, password: PASS, rol: "recaudacion" }, ip: "10.9.8.2" })).data.token;
    const pers = await call("GET", "/personal", { token: tRec });
    assert.equal(pers.status, 200);
    assert.ok(!pers.data.personal.some((p) => p.usuario === dev), "no se lista");
    const tVen = (await call("POST", "/auth/staff/login", { body: { usuario: dev, password: PASS, rol: "ventanilla" }, ip: "10.9.8.2" })).data.token;
    assert.equal((await call("GET", "/recargas/hoy", { token: tVen })).status, 200);
    assert.equal((await call("GET", "/solicitudes", { token: tVen })).status, 403, "como ventanilla no ve lo de Desarrollo Social");
  });

  it("un jefe normal no puede desactivarla ni restablecer su contraseña", async () => {
    const dev = db.prepare(`SELECT id FROM usuarios WHERE es_developer = 1`).get();
    assert.equal((await call("POST", `/personal/${dev.id}/reset-password`, { token: S.ds || S.recau })).status, 404);
  });

  it("al cambiar su contraseña sigue en la misma área", async () => {
    const dev = db.prepare(`SELECT usuario FROM usuarios WHERE es_developer = 1`).get().usuario;
    const t = (await call("POST", "/auth/staff/login", { body: { usuario: dev, password: PASS, rol: "admin_transportistas" }, ip: "10.9.8.3" })).data.token;
    const r = await call("POST", "/auth/cambiar-password", { token: t, body: { actual: PASS, nueva: "Dev-Clave-Nueva-2026" }, ip: "10.9.8.3" });
    assert.equal(r.status, 200, r.text);
    assert.equal((await call("GET", "/auth/yo", { token: r.data.token })).data.rol, "admin_transportistas");
  });
});
