/**
 * Pruebas de integración del API de Beca de Transporte.
 *
 *   cd server && npm test
 *
 * Levanta el servidor real en un puerto libre con una base de datos TEMPORAL (no toca la tuya),
 * y recorre el flujo completo: solicitud → aprobación → recarga → QR → validación en camión,
 * más permisos por rol, bajas, recuperación de contraseña y casos límite.
 *
 * Cada bloque usa una IP distinta (cabecera X-Forwarded-For) para que los límites de peticiones
 * de un bloque no afecten a los demás.
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

// ---------- entorno aislado (antes de cargar la app) ----------
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "beca-test-"));
const DB_FILE = path.join(TMP, "test.db");
process.env.NODE_ENV = "test";
process.env.DB_PATH = DB_FILE;
process.env.JWT_SECRET = "secreto-de-pruebas-1234567890";
process.env.QR_SECRET = "qr-secreto-de-pruebas-1234567890";
process.env.BOOTSTRAP_PASSWORD = "Piloto-Prueba-2026";
delete process.env.RESEND_API_KEY;
delete process.env.SMTP_HOST;
delete process.env.REDIS_URL;

const SERVER_DIR = path.join(__dirname, "..");
const app = require("../src/app");
const db = require("../src/db");
const { asegurarBootstrap } = require("../src/bootstrap");
const { generarPassword } = require("../src/passwords");

let server;
let BASE;
const PASS = process.env.BOOTSTRAP_PASSWORD;

// Captura de la consola (para leer enlaces de correos simulados)
const consolaCapturada = [];
const logOriginal = console.log;
const warnOriginal = console.warn;
console.log = (...a) => { consolaCapturada.push(a.join(" ")); };
console.warn = (...a) => { consolaCapturada.push(a.join(" ")); };

async function call(method, ruta, { body, token, ip = "10.0.0.1", headers = {} } = {}) {
  const h = { "x-forwarded-for": ip, ...headers };
  if (body !== undefined) h["Content-Type"] = "application/json";
  if (token) h.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${ruta}`, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* CSV u otro */ }
  return { status: res.status, data, text, headers: res.headers };
}

/** Fija el saldo (por ruta) de un alumno directamente en la BD, para preparar casos. */
function fijarSaldo(matricula, viajes) {
  const a = db.prepare("SELECT id FROM alumnos WHERE matricula = ?").get(matricula);
  db.prepare("UPDATE alumno_rutas SET viajes_restantes = ? WHERE alumno_id = ?").run(viajes, a.id);
  db.prepare("UPDATE alumnos SET viajes_restantes = (SELECT SUM(viajes_restantes) FROM alumno_rutas WHERE alumno_id = ?) WHERE id = ?").run(a.id, a.id);
}

async function loginStaff(usuario, rol, password = PASS, ip = "10.0.1.1") {
  const r = await call("POST", "/auth/staff/login", { body: { usuario, password, rol }, ip });
  assert.equal(r.status, 200, `login ${usuario}: ${r.text}`);
  return r.data.token;
}

const PDF_B64 = "data:application/pdf;base64," + Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF").toString("base64");
function solicitudValida(over = {}) {
  return {
    nombre: "Ana", apellidos: "López Prueba", celular: "4651112233", correo: "ana.prueba@example.com",
    escuela: "Universidad Tecnológica de Calvillo", carrera: "Informática", grado: "3er semestre",
    matricula: "utc20240001", direccion: "Calle Falsa 123", coloniaLocalidad: "Centro",
    trayectos: ["De Calvillo Centro a UTC"],
    fotoBase64: "data:image/png;base64,iVBORw0KGgo=",
    estudioSocioeconomico: { vivienda: { tipo: "propia", techoLamina: "no", paredes: "1", piso: "1" }, familiares: [], ingresos: {}, egresos: {} },
    documentos: ["acta_nacimiento", "curp", "identificacion", "constancia_estudios", "comprobante_domicilio"].map((tipo) => ({ tipo, nombreArchivo: `${tipo}.pdf`, dataBase64: PDF_B64 })),
    ...over,
  };
}

// estado compartido entre bloques
const S = {};

before(async () => {
  asegurarBootstrap();
  await new Promise((ok) => { server = app.listen(0, "127.0.0.1", ok); });
  BASE = `http://127.0.0.1:${server.address().port}/api`;
  // De fábrica solo existen los 3 jefes. Cajero y chofer se dan de alta como en la vida real.
  S.ds = await loginStaff("jefe.desarrollo", "desarrollo_social");
  S.recau = await loginStaff("andres", "recaudacion");
  S.transp = await loginStaff("jefe.transportistas", "admin_transportistas");
  const caja = await call("POST", "/personal", { token: S.recau, ip: "10.0.1.2", body: { nombre: "Cajero de Pruebas", usuario: "caja.prueba" } });
  assert.equal(caja.status, 201, caja.text);
  S.vent = await loginStaff("caja.prueba", "ventanilla", caja.data.passwordTemporal, "10.0.1.3");
  const chofer = await call("POST", "/personal", { token: S.transp, ip: "10.0.1.4", body: { nombre: "Chofer de Pruebas", usuario: "chofer.prueba" } });
  assert.equal(chofer.status, 201, chofer.text);
  S.chofer = await loginStaff("chofer.prueba", "camionero", chofer.data.passwordTemporal, "10.0.1.5");
  const rutas = (await call("GET", "/rutas")).data;
  S.ruta1 = rutas[0];
  S.ruta2 = rutas[1];
});

after(() => {
  console.log = logOriginal;
  console.warn = warnOriginal;
  server?.close();
  try { db.close(); } catch { /* ya cerrada */ }
  fs.rmSync(TMP, { recursive: true, force: true });
});

// =====================================================================
describe("1. Arranque y base de datos (lo que podía borrar datos reales)", () => {
  it("de fábrica: 19 rutas y SOLO 3 jefes (Andrés, transportistas y Desarrollo Social); sin duplicar si se repite", () => {
    const antes = db.prepare("SELECT usuario, rol, es_jefe FROM usuarios WHERE es_jefe = 1 AND es_developer = 0 ORDER BY usuario").all();
    assert.deepEqual(antes.map((u) => [u.usuario, u.rol]), [
      ["andres", "recaudacion"], ["jefe.desarrollo", "desarrollo_social"], ["jefe.transportistas", "admin_transportistas"],
    ]);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM rutas").get().n, 19);
    asegurarBootstrap();
    assert.equal(db.prepare("SELECT COUNT(*) n FROM usuarios WHERE es_jefe = 1 AND es_developer = 0").get().n, 3);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM usuarios WHERE es_developer = 1").get().n, 1, "una sola cuenta de desarrollo");
    assert.equal(db.prepare("SELECT COUNT(*) n FROM rutas").get().n, 19);
  });

  it("no existen cuentas de ventanilla ni de chofer hasta que sus jefes las crean", () => {
    // (en este momento ya se crearon caja.prueba y chofer.prueba en el before: solo esas)
    const otros = db.prepare("SELECT usuario FROM usuarios WHERE rol IN ('ventanilla','camionero') ORDER BY usuario").all().map((u) => u.usuario);
    assert.deepEqual(otros, ["caja.prueba", "chofer.prueba"]);
  });

  it("seed.js NO borra la base cuando NODE_ENV=production", () => {
    const antes = db.prepare("SELECT COUNT(*) n FROM usuarios").get().n;
    const r = spawnSync(process.execPath, ["src/seed.js"], {
      cwd: SERVER_DIR, encoding: "utf8",
      env: { ...process.env, NODE_ENV: "production", JWT_SECRET: "x".repeat(20), DB_PATH: DB_FILE },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /se omite la semilla/i);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM usuarios").get().n, antes);
  });

  it("producción sin JWT_SECRET no arranca (en vez de fallar en cada login)", () => {
    const r = spawnSync(process.execPath, ["-e", "require('./src/config')"], {
      cwd: SERVER_DIR, encoding: "utf8",
      env: { PATH: process.env.PATH, NODE_ENV: "production" },
    });
    assert.notEqual(r.status, 0);
  });

  it("GET /api/health responde", async () => {
    const r = await call("GET", "/health");
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
  });

  it("las contraseñas generadas son de 10+ caracteres y distintas", () => {
    const set = new Set(Array.from({ length: 200 }, () => generarPassword()));
    assert.equal(set.size, 200);
    for (const p of set) assert.match(p, /^[A-Za-z2-9]{10}$/);
  });
});

// =====================================================================
describe("2. Logins y fuerza bruta", () => {
  it("credenciales incorrectas → 401, sin revelar si el usuario existe", async () => {
    const a = await call("POST", "/auth/staff/login", { body: { usuario: "jefe.desarrollo", password: "mala", rol: "desarrollo_social" }, ip: "10.0.2.1" });
    const b = await call("POST", "/auth/staff/login", { body: { usuario: "no.existe", password: "mala", rol: "desarrollo_social" }, ip: "10.0.2.1" });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.equal(a.data.error, b.data.error);
  });

  it("una cuenta de personal no entra con el rol equivocado ni por el login de alumnos", async () => {
    const rolMal = await call("POST", "/auth/staff/login", { body: { usuario: "jefe.transportistas", password: PASS, rol: "camionero" }, ip: "10.0.2.2" });
    assert.equal(rolMal.status, 401);
    const porAlumno = await call("POST", "/auth/alumno/login", { body: { usuario: "jefe.transportistas", password: PASS }, ip: "10.0.2.2" });
    assert.equal(porAlumno.status, 401);
  });

  it("faltan datos → 400", async () => {
    const r = await call("POST", "/auth/staff/login", { body: { usuario: "x" }, ip: "10.0.2.3" });
    assert.equal(r.status, 400);
  });

  it("tras 10 intentos fallidos la cuenta se bloquea (429), incluso con la contraseña correcta", async () => {
    let ultimo;
    for (let i = 0; i < 11; i++) {
      ultimo = await call("POST", "/auth/staff/login", { body: { usuario: "andres", password: "incorrecta" + i, rol: "recaudacion" }, ip: "10.0.2.4" });
    }
    assert.equal(ultimo.status, 429);
    const buena = await call("POST", "/auth/staff/login", { body: { usuario: "andres", password: PASS, rol: "recaudacion" }, ip: "10.0.2.4" });
    assert.equal(buena.status, 429);
  });

  it("sin token / token falso → 401", async () => {
    assert.equal((await call("GET", "/personal", { ip: "10.0.2.5" })).status, 401);
    assert.equal((await call("GET", "/personal", { token: "abc.def.ghi", ip: "10.0.2.5" })).status, 401);
  });
});

// =====================================================================
describe("3. Permisos por rol (nadie entra al área de otro)", () => {
  const matriz = [
    // [método, ruta, rol que SÍ puede, rolesQueNoDeben]
    ["GET", "/solicitudes", "ds", ["vent", "chofer", "recau", "transp"]],
    ["GET", "/alumnos", "ds", ["vent", "chofer", "transp"]],
    ["GET", "/recargas/hoy", "vent", ["ds", "chofer", "recau", "transp"]],
    ["POST", "/validaciones", "chofer", ["ds", "vent", "recau", "transp"]],
    ["GET", "/contabilidad/resumen", "recau", ["vent", "chofer"]],
    ["GET", "/reportes/chofer", "chofer", ["ds", "vent", "recau"]],
    ["GET", "/bugs", "ds", ["vent", "chofer", "transp"]],
  ];
  for (const [metodo, ruta, ok, noDeben] of matriz) {
    it(`${metodo} ${ruta}: solo ${ok}`, async () => {
      for (const quien of noDeben) {
        const r = await call(metodo, ruta, { token: S[quien], ip: "10.0.3.1", body: metodo === "POST" ? {} : undefined });
        assert.equal(r.status, 403, `${quien} no debería entrar a ${ruta} (dio ${r.status})`);
      }
    });
  }

  it("un alumno no entra a ninguna ruta de personal", async () => {
    const sol = await call("POST", "/solicitudes", { body: solicitudValida({ matricula: "utc20245550", correo: "perm@example.com" }), ip: "10.0.3.9" });
    assert.equal(sol.status, 201);
    const ap = await call("POST", `/solicitudes/${sol.data.folio}/aprobar`, { token: S.ds, ip: "10.0.3.8", body: { rutasAsignadas: [{ rutaId: S.ruta1.id, costo_por_viaje: 15 }] } });
    assert.equal(ap.status, 200);
    const login = await call("POST", "/auth/alumno/login", { body: { usuario: "utc20245550", password: ap.data.password }, ip: "10.0.3.8" });
    const tok = login.data.token;
    for (const ruta of ["/personal", "/solicitudes", "/alumnos", "/recargas/hoy", "/contabilidad/resumen", "/reportes/chofer", "/bugs"]) {
      const r = await call("GET", ruta, { token: tok, ip: "10.0.3.8" });
      assert.equal(r.status, 403, `${ruta} dio ${r.status}`);
    }
  });
});

// =====================================================================
describe("4. Solicitud pública y aprobación por Desarrollo Social", () => {
  const IP = "10.0.4.1"; // el límite es 5 solicitudes por hora por IP (se prueba al final)

  it("el catálogo de rutas es público y trae las 19 rutas", async () => {
    const r = await call("GET", "/rutas", { ip: IP });
    assert.equal(r.status, 200);
    assert.equal(r.data.length, 19);
  });

  it("(1) una solicitud incompleta devuelve 400 con la lista de errores", async () => {
    const r = await call("POST", "/solicitudes", { body: { nombre: "Solo nombre" }, ip: IP });
    assert.equal(r.status, 400);
    assert.ok(r.data.errores.length > 3);
  });

  it("(2) una solicitud completa se guarda y devuelve folio", async () => {
    const r = await call("POST", "/solicitudes", { body: solicitudValida(), ip: IP });
    assert.equal(r.status, 201, r.text);
    assert.match(r.data.folio, /^SOL-\d{4}/);
    S.folioA = r.data.folio;
  });

  it("(3) dos alumnos con los mismos últimos 4 dígitos obtienen folios DISTINTOS (antes fallaba con error 500)", async () => {
    const b = await call("POST", "/solicitudes", { body: solicitudValida({ matricula: "cbtis22220001", correo: "b@example.com" }), ip: IP });
    assert.equal(b.status, 201, b.text);
    const c = await call("POST", "/solicitudes", { body: solicitudValida({ matricula: "prepa23330001", correo: "c@example.com" }), ip: IP });
    assert.equal(c.status, 201, c.text);
    assert.equal(new Set([S.folioA, b.data.folio, c.data.folio]).size, 3);
    S.folioB = b.data.folio;
    S.folioC = c.data.folio;
  });

  it("(5) anti-spam: la sexta solicitud de la MISMA matrícula se bloquea, pero otros alumnos de la misma red (escuela) sí pueden", async () => {
    const d = await call("POST", "/solicitudes", { body: solicitudValida({ matricula: "utc20240009", correo: "d@example.com" }), ip: IP });
    assert.equal(d.status, 201);
    const e = await call("POST", "/solicitudes", { body: solicitudValida({ matricula: "utc20240010", correo: "e@example.com" }), ip: IP });
    assert.equal(e.status, 201, "antes el 6.º estudiante de la misma red quedaba bloqueado una hora");
    const IP2 = "10.0.4.77";
    for (let i = 0; i < 5; i++) {
      const r = await call("POST", "/solicitudes", { body: solicitudValida({ matricula: "spam00001", correo: `s${i}@example.com` }), ip: IP2 });
      assert.equal(r.status, 201, r.text);
    }
    const sexta = await call("POST", "/solicitudes", { body: solicitudValida({ matricula: "spam00001", correo: "s9@example.com" }), ip: IP2 });
    assert.equal(sexta.status, 429);
  });

  it("solo Desarrollo Social ve las solicitudes y los documentos", async () => {
    const lista = await call("GET", "/solicitudes?estado=pendiente", { token: S.ds, ip: "10.0.4.2" });
    assert.equal(lista.status, 200);
    assert.ok(lista.data.length >= 4);
    const det = await call("GET", `/solicitudes/${S.folioA}`, { token: S.ds, ip: "10.0.4.2" });
    assert.equal(det.data.documentos.length, 5);
    const sinPermiso = await call("GET", `/solicitudes/${S.folioA}`, { ip: "10.0.4.2" });
    assert.equal(sinPermiso.status, 401);
  });

  it("aprobar exige 1 o 2 rutas y un precio mayor a 0", async () => {
    const sinRutas = await call("POST", `/solicitudes/${S.folioA}/aprobar`, { token: S.ds, ip: "10.0.4.2", body: { rutasAsignadas: [] } });
    assert.equal(sinRutas.status, 400);
    const sinPrecio = await call("POST", `/solicitudes/${S.folioA}/aprobar`, { token: S.ds, ip: "10.0.4.2", body: { rutasAsignadas: [{ rutaId: S.ruta2.id }] } });
    assert.equal(sinPrecio.status, 400, "una ruta sin precio no se debe poder aprobar");
    const tresRutas = await call("POST", `/solicitudes/${S.folioA}/aprobar`, { token: S.ds, ip: "10.0.4.2", body: { rutasAsignadas: [1, 2, 3].map((id) => ({ rutaId: id, costo_por_viaje: 15 })) } });
    assert.equal(tresRutas.status, 400);
  });

  it("aprobar crea la cuenta; sin proveedor de correo dice correoEnviado=false (antes decía que sí se envió)", async () => {
    const r = await call("POST", `/solicitudes/${S.folioA}/aprobar`, { token: S.ds, ip: "10.0.4.2", body: { rutasAsignadas: [{ rutaId: S.ruta1.id, costo_por_viaje: 15 }] } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.data.usuario, "utc20240001");
    assert.ok(r.data.password.length >= 10);
    assert.equal(r.data.correoEnviado, false);
    S.alumnoA = { usuario: r.data.usuario, password: r.data.password, matricula: "utc20240001" };
  });

  it("dos personas con el MISMO correo (hermanos): da un mensaje claro y no un 'Error interno'", async () => {
    const r = await call("POST", "/alumnos", { token: S.ds, ip: "10.0.4.2", body: {
      nombre: "Hermano", apellidos: "López", telefono: "4650000009", correo: "ana.prueba@example.com",
      escuela: "X", carrera: "X", grado: "1", matricula: "utc20240999", rutaIds: [S.ruta1.id],
    } });
    assert.equal(r.status, 409);
    assert.match(r.data.error, /correo/i);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM usuarios WHERE usuario='utc20240999'").get().n, 0, "no debe quedar una cuenta a medias");
  });

  it("no se puede aprobar dos veces la misma solicitud", async () => {
    const r = await call("POST", `/solicitudes/${S.folioA}/aprobar`, { token: S.ds, ip: "10.0.4.2", body: { rutasAsignadas: [{ rutaId: S.ruta1.id, costo_por_viaje: 15 }] } });
    assert.equal(r.status, 400);
  });

  it("corregir y rechazar registran el motivo", async () => {
    const sinMotivo = await call("POST", `/solicitudes/${S.folioB}/corregir`, { token: S.ds, ip: "10.0.4.2", body: {} });
    assert.equal(sinMotivo.status, 400);
    const ok = await call("POST", `/solicitudes/${S.folioB}/corregir`, { token: S.ds, ip: "10.0.4.2", body: { motivo: "La CURP está borrosa" } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.correoEnviado, false);
    const rech = await call("POST", `/solicitudes/${S.folioC}/rechazar`, { token: S.ds, ip: "10.0.4.2", body: { motivo: "No cumple requisitos" } });
    assert.equal(rech.status, 200);
  });
});

// =====================================================================
describe("5. Alumno: login, pase y datos", () => {
  const IP = "10.0.5.1";
  before(async () => {
    const r = await call("POST", "/auth/alumno/login", { body: { usuario: S.alumnoA.usuario, password: S.alumnoA.password }, ip: IP });
    assert.equal(r.status, 200, r.text);
    S.alumTok = r.data.token;
  });

  it("el usuario del alumno no distingue mayúsculas", async () => {
    const r = await call("POST", "/auth/alumno/login", { body: { usuario: "UTC20240001", password: S.alumnoA.password }, ip: IP });
    assert.equal(r.status, 200);
  });

  it("/alumno/me muestra saldo 0 al inicio", async () => {
    const r = await call("GET", "/alumno/me", { token: S.alumTok, ip: IP });
    assert.equal(r.status, 200);
    assert.equal(r.data.viajesRestantes, 0);
    assert.equal(r.data.sinSaldo, true);
  });

  it("sin saldo no se puede generar el pase descargable", async () => {
    const r = await call("GET", "/alumno/qr-token?descargable=1", { token: S.alumTok, ip: IP });
    assert.equal(r.status, 403);
  });

  it("un token de alumno no sirve para validar viajes", async () => {
    const r = await call("POST", "/validaciones", { token: S.alumTok, ip: IP, body: { matricula: "utc20240001", rutaId: S.ruta1.id } });
    assert.equal(r.status, 403);
  });
});

// =====================================================================
describe("6. Ventanilla: recargas, límites y devoluciones (dinero)", () => {
  const IP = "10.0.6.1";
  const M = () => S.alumnoA.matricula;

  it("buscar por nombre o matrícula", async () => {
    const r = await call("GET", "/recargas/buscar?q=utc2024", { token: S.vent, ip: IP });
    assert.equal(r.status, 200);
    assert.ok(r.data.some((a) => a.matricula === M()));
  });

  it("boleto $15 → el estudiante paga el 40% = $6 por viaje", async () => {
    const r = await call("POST", "/recargas", { token: S.vent, ip: IP, body: { matricula: M(), viajes: 5 } });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.data.costoPorViaje, 6);
    assert.equal(r.data.monto, 30);
    assert.equal(r.data.saldoNuevo, 5);
    assert.match(r.data.folio, /^REC-/);
  });

  it("recargar por monto: $20 → 3 viajes ($18); el sobrante no se acredita", async () => {
    const r = await call("POST", "/recargas", { token: S.vent, ip: IP, body: { matricula: M(), monto: 20 } });
    assert.equal(r.status, 201);
    assert.equal(r.data.viajes, 3);
    assert.equal(r.data.monto, 18);
    assert.equal(r.data.saldoNuevo, 8);
  });

  it("rechaza montos menores a un viaje, cero, negativos y texto", async () => {
    for (const body of [{ monto: 3 }, { viajes: 0 }, { viajes: -4 }, { monto: -50 }, { viajes: "abc" }, {}]) {
      const r = await call("POST", "/recargas", { token: S.vent, ip: IP, body: { matricula: M(), ...body } });
      assert.equal(r.status, 400, JSON.stringify(body));
    }
  });

  it("límite de $500 por recarga", async () => {
    const r = await call("POST", "/recargas", { token: S.vent, ip: IP, body: { matricula: M(), viajes: 200 } });
    assert.equal(r.status, 400);
    assert.equal(r.data.limite, 500);
  });

  it("una ruta SIN precio no permite recargar (antes cobraba $1 por viaje por error)", async () => {
    const alta = await call("POST", "/alumnos", { token: S.ds, ip: IP, body: {
      nombre: "Sin", apellidos: "Precio", telefono: "4650000002", correo: "sinprecio@example.com",
      escuela: "X", carrera: "X", grado: "1", matricula: "utc20240777", rutaIds: [S.ruta2.id],
    } });
    // Desde diciembre: el alta manual ya no acepta una ruta sin precio
    assert.equal(alta.status, 400, alta.text);
    assert.match(alta.data.error, /precio/i);
    // Y si una ruta se queda sin precio después, la recarga sigue frenándose
    const alta2 = await call("POST", "/alumnos", { token: S.ds, ip: IP, body: {
      nombre: "Sin", apellidos: "Precio", telefono: "4650000002", correo: "sinprecio@example.com",
      escuela: "X", carrera: "X", grado: "1", matricula: "utc20240777", rutaIds: [S.ruta1.id],
    } });
    assert.equal(alta2.status, 201, alta2.text);
    const precio = db.prepare("SELECT costo_por_viaje c FROM rutas WHERE id = ?").get(S.ruta1.id).c;
    db.prepare("UPDATE rutas SET costo_por_viaje = 0 WHERE id = ?").run(S.ruta1.id);
    const r = await call("POST", "/recargas", { token: S.vent, ip: IP, body: { matricula: "utc20240777", viajes: 2 } });
    db.prepare("UPDATE rutas SET costo_por_viaje = ? WHERE id = ?").run(precio, S.ruta1.id);
    assert.equal(r.status, 409);
    assert.match(r.data.error, /precio/i);
  });

  it("matrícula inexistente → 404", async () => {
    const r = await call("POST", "/recargas", { token: S.vent, ip: IP, body: { matricula: "noexiste", viajes: 1 } });
    assert.equal(r.status, 404);
  });

  it("devolución: resta viajes y no deja saldo negativo", async () => {
    const grande = await call("POST", "/recargas/devolucion", { token: S.vent, ip: IP, body: { matricula: M(), monto: 600, motivo: "x" } });
    assert.equal(grande.status, 400);
    const ok = await call("POST", "/recargas/devolucion", { token: S.vent, ip: IP, body: { matricula: M(), monto: 12, motivo: "Error de captura" } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.viajesDevueltos, 2);
    assert.equal(ok.data.saldoNuevo, 6);
  });

  it("el saldo que ve el alumno coincide con la ventanilla", async () => {
    const r = await call("GET", "/alumno/me", { token: S.alumTok, ip: IP });
    assert.equal(r.data.viajesRestantes, 6);
  });

  it("el reporte de recargas y los cortes salen en CSV", async () => {
    const hoy = new Date().toISOString().slice(0, 10);
    const rep = await call("GET", `/recargas/reporte?desde=${hoy}&hasta=${hoy}`, { token: S.recau, ip: IP });
    assert.equal(rep.status, 200);
    assert.match(rep.headers.get("content-type"), /text\/csv/);
    assert.match(rep.text, /TOTAL/);
    const cortes = await call("GET", `/recargas/cortes?desde=${hoy}&hasta=${hoy}`, { token: S.vent, ip: IP });
    assert.equal(cortes.status, 200);
  });
});

// =====================================================================
describe("7. Camión: validación de pases (el corazón del piloto)", () => {
  const IP = "10.0.7.1";
  const hace = (min) => new Date(Date.now() - min * 60000).toISOString();
  const pase = async () => (await call("GET", "/alumno/qr-token", { token: S.alumTok, ip: IP })).data;
  const validar = (body) => call("POST", "/validaciones", { token: S.chofer, ip: IP, body: { rutaId: S.ruta1.id, ...body } });

  it("el manifiesto de la ruta trae al alumno con su saldo", async () => {
    const r = await call("GET", `/rutas/${S.ruta1.id}/manifiesto`, { token: S.chofer, ip: IP });
    assert.equal(r.status, 200);
    const a = r.data.alumnos.find((x) => x.matricula === "utc20240001");
    assert.equal(a.viajesRestantes, 6);
  });

  it("un QR inventado o sin firma NO se acepta", async () => {
    const falso = Buffer.from(JSON.stringify({ matricula: "utc20240001", tipo: "pase-transporte" })).toString("base64");
    const r = await validar({ qrToken: `aaa.${falso}.bbb` });
    assert.equal(r.status, 400);
  });

  it("pase válido: descuenta 1 viaje", async () => {
    const p = await pase();
    const r = await validar({ qrToken: p.token });
    assert.equal(r.status, 200);
    assert.equal(r.data.resultado, "valido");
    assert.equal(r.data.alumno.viajesRestantes, 5);
    S.paseUsado = p;
  });

  it("el MISMO pase otra vez → pase-usado (no cobra de nuevo)", async () => {
    const r = await validar({ qrToken: S.paseUsado.token });
    assert.equal(r.data.resultado, "pase-usado");
    const me = await call("GET", "/alumno/me", { token: S.alumTok, ip: IP });
    assert.equal(me.data.viajesRestantes, 5);
  });

  it("la app del alumno se entera de que su pase ya se usó", async () => {
    const r = await call("GET", `/alumno/pase-estado/${S.paseUsado.jti}`, { token: S.alumTok, ip: IP });
    assert.equal(r.data.usado, true);
  });

  it("un pase NUEVO dentro de 30 min → cooldown (y no se descuenta; antes respondía 'pase usado')", async () => {
    const p = await pase();
    const r = await validar({ qrToken: p.token });
    assert.equal(r.data.resultado, "cooldown");
    assert.match(r.data.mensaje, /30 minutos/);
    const me = await call("GET", "/alumno/me", { token: S.alumTok, ip: IP });
    assert.equal(me.data.viajesRestantes, 5);
    S.paseCooldown = p;
  });

  it("el pase que dio cooldown sigue sirviendo después (no se quemó)", async () => {
    // simulamos que pasó 1 hora: el viaje válido se vuelve más viejo
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-60 minutes') WHERE resultado='valido'").run();
    const r = await validar({ qrToken: S.paseCooldown.token });
    assert.equal(r.data.resultado, "valido");
    assert.equal(r.data.alumno.viajesRestantes, 4);
  });

  it("ruta equivocada → ruta-incorrecta", async () => {
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-90 minutes')").run();
    const p = await pase();
    const r = await call("POST", "/validaciones", { token: S.chofer, ip: IP, body: { qrToken: p.token, rutaId: S.ruta2.id } });
    assert.equal(r.data.resultado, "ruta-incorrecta");
  });

  it("ruta inexistente → 404 (antes: respuesta engañosa)", async () => {
    const r = await validar({ matricula: "utc20240001", rutaId: 99999 });
    assert.equal(r.status, 404);
  });

  it("la matrícula manual funciona en minúsculas y mayúsculas", async () => {
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-90 minutes')").run();
    const r = await validar({ matricula: "utc20240001" });
    assert.equal(r.data.resultado, "valido");
    assert.equal(r.data.viaManual, true);
  });

  it("DOS escaneos al mismo tiempo con el mismo pase → solo uno cobra (carrera)", async () => {
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-90 minutes')").run();
    const antes = (await call("GET", "/alumno/me", { token: S.alumTok, ip: IP })).data.viajesRestantes;
    const p = await pase();
    const [a, b] = await Promise.all([validar({ qrToken: p.token }), validar({ qrToken: p.token })]);
    const resultados = [a.data.resultado, b.data.resultado].sort();
    assert.deepEqual(resultados, ["pase-usado", "valido"]);
    const despues = (await call("GET", "/alumno/me", { token: S.alumTok, ip: IP })).data.viajesRestantes;
    assert.equal(despues, antes - 1);
  });

  it("OFFLINE: dos viajes de ida y vuelta (hace 3 h y hace 1 h) enviados juntos se cobran los DOS (antes el 2.º salía 'cooldown')", async () => {
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-300 minutes')").run();
    const antes = (await call("GET", "/alumno/me", { token: S.alumTok, ip: IP })).data.viajesRestantes;
    const p1 = await pase();
    const p2 = await pase();
    const r1 = await validar({ qrToken: p1.token, escaneadoEn: hace(180), resultadoLocal: "valido" });
    const r2 = await validar({ qrToken: p2.token, escaneadoEn: hace(60), resultadoLocal: "valido" });
    assert.equal(r1.data.resultado, "valido");
    assert.equal(r2.data.resultado, "valido");
    const despues = (await call("GET", "/alumno/me", { token: S.alumTok, ip: IP })).data.viajesRestantes;
    assert.equal(despues, antes - 2);
    // y el viaje queda registrado con la hora real del escaneo, no la de la sincronización
    const ultimo = db.prepare("SELECT creado_en FROM viajes_consumidos WHERE resultado='valido' ORDER BY id DESC LIMIT 1").get();
    const minutos = (Date.now() - Date.parse(ultimo.creado_en.replace(" ", "T") + "Z")) / 60000;
    assert.ok(minutos > 50 && minutos < 70, `se registró con ${Math.round(minutos)} min de antigüedad`);
  });

  it("OFFLINE: dos escaneos del mismo alumno con 10 min de diferencia → el 2.º es cooldown", async () => {
    await call("POST", "/recargas", { token: S.vent, ip: IP, body: { matricula: "utc20240001", viajes: 5 } }); // ya se había gastado el saldo
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-600 minutes')").run();
    const p1 = await pase();
    const p2 = await pase();
    const r1 = await validar({ qrToken: p1.token, escaneadoEn: hace(30) });
    const r2 = await validar({ qrToken: p2.token, escaneadoEn: hace(20) });
    assert.equal(r1.data.resultado, "valido");
    assert.equal(r2.data.resultado, "cooldown");
  });

  it("OFFLINE: una hora en el futuro (reloj del teléfono mal) se ignora", async () => {
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-600 minutes')").run();
    const p = await pase();
    const r = await validar({ qrToken: p.token, escaneadoEn: new Date(Date.now() + 5 * 3600000).toISOString() });
    assert.equal(r.status, 200);
    const ultimo = db.prepare("SELECT creado_en FROM viajes_consumidos WHERE resultado='valido' ORDER BY id DESC LIMIT 1").get();
    const minutos = Math.abs(Date.now() - Date.parse(ultimo.creado_en.replace(" ", "T") + "Z")) / 60000;
    assert.ok(minutos < 2);
  });

  it("sin saldo → sin-saldo", async () => {
    fijarSaldo("utc20240001", 0);
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-900 minutes')").run();
    const p = await pase();
    const r = await validar({ qrToken: p.token });
    assert.equal(r.data.resultado, "sin-saldo");
  });

  it("el resumen del chofer cuenta sus escaneos del día", async () => {
    fijarSaldo("utc20240001", 3);
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-1000 minutes')").run();
    assert.equal((await validar({ matricula: "utc20240001" })).data.resultado, "valido");
    const r = await call("GET", "/validaciones/resumen", { token: S.chofer, ip: IP });
    assert.equal(r.status, 200);
    assert.ok(r.data.totalEscaneos >= 1);
    assert.ok(r.data.validos >= 1);
  });

  it("el QR de la credencial física NO sirve para viajar", async () => {
    const c = (await call("GET", "/alumno/credencial-qr", { token: S.alumTok, ip: IP })).data;
    const r = await validar({ qrToken: c.token });
    assert.equal(r.status, 400);
  });
});

// =====================================================================
describe("8. Bajas y revocaciones (efecto inmediato)", () => {
  const IP = "10.0.8.1";
  before(async () => {
    const alta = await call("POST", "/alumnos", { token: S.ds, ip: IP, body: {
      nombre: "Beto", apellidos: "Baja Prueba", telefono: "4650000000", correo: "beto@example.com",
      escuela: "CBTIS 191", carrera: "Prepa", grado: "2o", matricula: "CBTIS20240077", rutaIds: [S.ruta1.id],
    } });
    assert.equal(alta.status, 201, alta.text);
    assert.equal(alta.data.correoEnviado, false);
    S.beto = { usuario: alta.data.usuario, password: alta.data.password, matricula: "cbtis20240077" };
    await call("POST", "/recargas", { token: S.vent, ip: IP, body: { matricula: S.beto.matricula, viajes: 4 } });
    const l = await call("POST", "/auth/alumno/login", { body: { usuario: S.beto.usuario, password: S.beto.password }, ip: IP });
    S.betoTok = l.data.token;
  });

  it("el alta manual guarda la matrícula en minúsculas (antes quedaba en mayúsculas y no se encontraba)", async () => {
    const a = db.prepare("SELECT matricula FROM alumnos WHERE usuario_id = (SELECT id FROM usuarios WHERE usuario='cbtis20240077')").get();
    assert.equal(a.matricula, "cbtis20240077");
    const v = await call("POST", "/validaciones", { token: S.chofer, ip: IP, body: { matricula: "cbtis20240077", rutaId: S.ruta1.id } });
    assert.equal(v.data.resultado, "valido");
  });

  it("revocar el QR invalida el pase ya emitido; el alumno obtiene uno nuevo que sí sirve", async () => {
    db.prepare("UPDATE viajes_consumidos SET creado_en = datetime('now','-90 minutes')").run();
    const viejo = (await call("GET", "/alumno/qr-token", { token: S.betoTok, ip: IP })).data;
    const rev = await call("POST", `/alumnos/${S.beto.matricula}/revocar-qr`, { token: S.ds, ip: IP });
    assert.equal(rev.status, 200);
    const r = await call("POST", "/validaciones", { token: S.chofer, ip: IP, body: { qrToken: viejo.token, rutaId: S.ruta1.id } });
    assert.equal(r.data.resultado, "revocado");
    const nuevo = (await call("GET", "/alumno/qr-token", { token: S.betoTok, ip: IP })).data;
    const ok = await call("POST", "/validaciones", { token: S.chofer, ip: IP, body: { qrToken: nuevo.token, rutaId: S.ruta1.id } });
    assert.equal(ok.data.resultado, "valido");
  });

  it("dar de baja: el token del alumno deja de servir AL INSTANTE y no puede viajar ni recargar", async () => {
    const baja = await call("POST", `/alumnos/${S.beto.matricula}/baja`, { token: S.ds, ip: IP });
    assert.equal(baja.status, 200);
    assert.equal((await call("GET", "/alumno/me", { token: S.betoTok, ip: IP })).status, 401);
    assert.equal((await call("POST", "/auth/alumno/login", { body: { usuario: S.beto.usuario, password: S.beto.password }, ip: IP })).status, 401);
    const v = await call("POST", "/validaciones", { token: S.chofer, ip: IP, body: { matricula: S.beto.matricula, rutaId: S.ruta1.id } });
    assert.equal(v.data.resultado, "revocado");
    const rec = await call("POST", "/recargas", { token: S.vent, ip: IP, body: { matricula: S.beto.matricula, viajes: 1 } });
    assert.equal(rec.status, 403);
  });

  it("reenviar acceso: genera contraseña nueva, la anterior deja de servir; solo Desarrollo Social", async () => {
    assert.equal((await call("POST", `/alumnos/${S.beto.matricula}/reenviar-acceso`, { token: S.recau, ip: IP })).status, 403);
    const baja = await call("POST", `/alumnos/${S.beto.matricula}/reenviar-acceso`, { token: S.ds, ip: IP });
    assert.equal(baja.status, 409);                                          // sigue dado de baja
    await call("POST", `/alumnos/${S.beto.matricula}/reactivar`, { token: S.ds, ip: IP });
    const r = await call("POST", `/alumnos/${S.beto.matricula}/reenviar-acceso`, { token: S.ds, ip: IP });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.data.correoEnviado, false);                               // en pruebas no hay proveedor de correo
    assert.ok(r.data.password.length >= 10);
    assert.equal((await call("POST", "/auth/alumno/login", { body: { usuario: S.beto.usuario, password: S.beto.password }, ip: IP })).status, 401);
    assert.equal((await call("POST", "/auth/alumno/login", { body: { usuario: S.beto.usuario, password: r.data.password }, ip: IP })).status, 200);
    S.beto.password = r.data.password;
    await call("POST", `/alumnos/${S.beto.matricula}/baja`, { token: S.ds, ip: IP });   // deja el estado como lo espera el siguiente test
  });

  it("reactivar devuelve el acceso", async () => {
    const r = await call("POST", `/alumnos/${S.beto.matricula}/reactivar`, { token: S.ds, ip: IP });
    assert.equal(r.status, 200);
    const l = await call("POST", "/auth/alumno/login", { body: { usuario: S.beto.usuario, password: S.beto.password }, ip: IP });
    assert.equal(l.status, 200);
  });
});

// =====================================================================
describe("9. Altas de personal: cada jefe da de alta a los suyos", () => {
  const IP = "10.0.9.1";
  const crear = (token, nombre, usuario, ip = IP) => call("POST", "/personal", { token, ip, body: { nombre, usuario } });

  it("Andrés (Recaudación) da de alta a cajeros de ventanilla de cobros", async () => {
    const r = await crear(S.recau, "Cajera Prueba Dos", "caja.01");
    assert.equal(r.status, 201, r.text);
    assert.equal(r.data.rol, "ventanilla");
    assert.ok(r.data.passwordTemporal.length >= 10);
    S.caja = { usuario: "caja.01", password: r.data.passwordTemporal, id: r.data.id };
    assert.equal(db.prepare("SELECT rol, es_jefe FROM usuarios WHERE usuario='caja.01'").get().rol, "ventanilla");
    assert.equal(db.prepare("SELECT es_jefe FROM usuarios WHERE usuario='caja.01'").get().es_jefe, 0);
  });

  it("el jefe de transportistas da de alta a choferes (camioneros)", async () => {
    const r = await crear(S.transp, "Chofer Prueba Dos", "chofer.01");
    assert.equal(r.status, 201, r.text);
    assert.equal(r.data.rol, "camionero");
    S.chofer1 = { usuario: "chofer.01", password: r.data.passwordTemporal, id: r.data.id };
  });

  it("el jefe de Desarrollo Social da de alta a quienes aprueban solicitudes, y ellos sí pueden aprobar", async () => {
    const r = await crear(S.ds, "Analista de Desarrollo Social", "analista.ds");
    assert.equal(r.status, 201, r.text);
    assert.equal(r.data.rol, "desarrollo_social");
    const tok = await loginStaff("analista.ds", "desarrollo_social", r.data.passwordTemporal, IP);
    assert.equal((await call("GET", "/solicitudes?estado=pendiente", { token: tok, ip: IP })).status, 200);
    assert.equal((await call("GET", "/tarifas", { token: tok, ip: IP })).status, 200);
    S.analista = tok;
  });

  it("nadie más puede dar de alta: cajeros, choferes y analistas reciben 403", async () => {
    for (const [quien, token] of [["cajero", S.vent], ["chofer", S.chofer], ["analista DS", S.analista]]) {
      const r = await crear(token, "Intruso Prueba", "intruso." + quien.slice(0, 3));
      assert.equal(r.status, 403, `${quien} no debería poder dar de alta (dio ${r.status})`);
    }
    assert.equal(db.prepare("SELECT COUNT(*) n FROM usuarios WHERE usuario LIKE 'intruso.%'").get().n, 0);
  });

  it("cada jefe solo crea SU tipo de cuenta, sin importar lo que mande (no se puede escalar a otro rol)", async () => {
    const r = await call("POST", "/personal", { token: S.recau, ip: IP, body: { nombre: "Quiere Ser Jefa", usuario: "escala.01", rol: "desarrollo_social", es_jefe: true } });
    assert.equal(r.status, 201);
    const fila = db.prepare("SELECT rol, es_jefe FROM usuarios WHERE usuario='escala.01'").get();
    assert.equal(fila.rol, "ventanilla");
    assert.equal(fila.es_jefe, 0);
  });

  it("los estudiantes NO se dan de alta desde Recaudación ni ventanilla: solo Desarrollo Social", async () => {
    const body = { nombre: "Est", apellidos: "Prueba", telefono: "4650000003", correo: "alta.ds@example.com", escuela: "X", carrera: "X", grado: "1", matricula: "utc20240888", rutaIds: [S.ruta1.id] };
    assert.equal((await call("POST", "/alumnos", { token: S.recau, ip: IP, body })).status, 403);
    assert.equal((await call("POST", "/alumnos", { token: S.vent, ip: IP, body })).status, 403);
    assert.equal((await call("POST", "/alumnos", { token: S.ds, ip: IP, body })).status, 201);
  });

  it("usuario duplicado → 409; usuario con caracteres raros → 400", async () => {
    assert.equal((await crear(S.recau, "Cajera Prueba", "caja.01")).status, 409);
    assert.equal((await crear(S.recau, "Cajera Prueba", "caja 01;--")).status, 400);
  });

  it("cada jefe ve solo a su gente", async () => {
    const lista = (await call("GET", "/personal", { token: S.recau, ip: IP })).data;
    assert.equal(lista.soyJefe, true);
    assert.equal(lista.gestiona.rol, "ventanilla");
    assert.ok(lista.personal.every((p) => db.prepare("SELECT rol FROM usuarios WHERE id=?").get(p.id).rol === "ventanilla"));
    const choferes = (await call("GET", "/personal", { token: S.transp, ip: IP })).data;
    assert.ok(choferes.personal.some((p) => p.usuario === "chofer.01"));
    assert.ok(!choferes.personal.some((p) => p.usuario === "caja.01"));
    const cajero = (await call("GET", "/personal", { token: S.vent, ip: IP })).data;
    assert.equal(cajero.soyJefe, false);
    assert.deepEqual(cajero.personal, []);
  });

  it("Andrés no puede tocar a los choferes ni el jefe de transportistas a los cajeros", async () => {
    assert.equal((await call("POST", `/personal/${S.chofer1.id}/reset-password`, { token: S.recau, ip: IP })).status, 404);
    assert.equal((await call("PATCH", `/personal/${S.caja.id}/activo`, { token: S.transp, ip: IP, body: { activo: false } })).status, 404);
  });

  it("desactivar a un cajero le corta la sesión AL INSTANTE", async () => {
    const tok = await loginStaff("caja.01", "ventanilla", S.caja.password, IP);
    assert.equal((await call("GET", "/recargas/hoy", { token: tok, ip: IP })).status, 200);
    assert.equal((await call("PATCH", `/personal/${S.caja.id}/activo`, { token: S.recau, ip: IP, body: { activo: false } })).status, 200);
    assert.equal((await call("GET", "/recargas/hoy", { token: tok, ip: IP })).status, 401);
    assert.equal((await call("POST", "/auth/staff/login", { body: { usuario: "caja.01", password: S.caja.password, rol: "ventanilla" }, ip: IP })).status, 401);
  });

  it("un jefe no se desactiva ni se restablece a sí mismo desde Personal", async () => {
    const yo = db.prepare("SELECT id FROM usuarios WHERE usuario='jefe.desarrollo'").get().id;
    assert.equal((await call("PATCH", `/personal/${yo}/activo`, { token: S.ds, ip: IP, body: { activo: false } })).status, 400);
    assert.equal((await call("POST", `/personal/${yo}/reset-password`, { token: S.ds, ip: IP })).status, 400);
  });

  it("restablecer la contraseña de un cajero: la anterior deja de servir y la nueva sí", async () => {
    await call("PATCH", `/personal/${S.caja.id}/activo`, { token: S.recau, ip: IP, body: { activo: true } });
    const r = await call("POST", `/personal/${S.caja.id}/reset-password`, { token: S.recau, ip: IP });
    assert.equal(r.status, 200);
    assert.equal((await call("POST", "/auth/staff/login", { body: { usuario: "caja.01", password: S.caja.password, rol: "ventanilla" }, ip: IP })).status, 401);
    assert.equal((await call("POST", "/auth/staff/login", { body: { usuario: "caja.01", password: r.data.passwordTemporal, rol: "ventanilla" }, ip: IP })).status, 200);
    S.caja.password = r.data.passwordTemporal;
  });
});

// =====================================================================
describe("9b. Cada quien cambia su contraseña temporal (Mi cuenta)", () => {
  const IP = "10.0.9.9";
  it("exige la contraseña actual, 10+ caracteres y una distinta", async () => {
    const tok = await loginStaff("caja.01", "ventanilla", S.caja.password, IP);
    const cambiar = (actual, nueva) => call("POST", "/auth/cambiar-password", { token: tok, ip: IP, body: { actual, nueva } });
    assert.equal((await cambiar("incorrecta", "NuevaClave-2026")).status, 401);
    assert.equal((await cambiar(S.caja.password, "corta")).status, 400);
    assert.equal((await cambiar(S.caja.password, S.caja.password)).status, 400);
    assert.equal((await call("POST", "/auth/cambiar-password", { ip: IP, body: { actual: "a", nueva: "NuevaClave-2026" } })).status, 401);
    assert.equal((await cambiar(S.caja.password, "NuevaClave-2026")).status, 200);
    assert.equal((await call("POST", "/auth/staff/login", { body: { usuario: "caja.01", password: S.caja.password, rol: "ventanilla" }, ip: IP })).status, 401);
    assert.equal((await call("POST", "/auth/staff/login", { body: { usuario: "caja.01", password: "NuevaClave-2026", rol: "ventanilla" }, ip: IP })).status, 200);
  });

  it("un jefe también puede cambiar la suya (la de fábrica se cambia al primer ingreso)", async () => {
    const tok = await loginStaff("andres", "recaudacion", PASS, "10.0.9.10");
    const r = await call("POST", "/auth/cambiar-password", { token: tok, ip: "10.0.9.10", body: { actual: PASS, nueva: "ClaveDeAndres-2026" } });
    assert.equal(r.status, 200, r.text);
    assert.equal((await call("POST", "/auth/staff/login", { body: { usuario: "andres", password: "ClaveDeAndres-2026", rol: "recaudacion" }, ip: "10.0.9.10" })).status, 200);
    // se restablece para no afectar a los demás bloques
    const tok2 = await loginStaff("andres", "recaudacion", "ClaveDeAndres-2026", "10.0.9.11");
    await call("POST", "/auth/cambiar-password", { token: tok2, ip: "10.0.9.11", body: { actual: "ClaveDeAndres-2026", nueva: PASS } });
    // cambiar la contraseña cierra las sesiones abiertas: la de los bloques anteriores ya no sirve
    assert.equal((await call("GET", "/auth/yo", { token: S.recau, ip: "10.0.9.12" })).status, 401);
    S.recau = await loginStaff("andres", "recaudacion", PASS, "10.0.9.12");
  });
});

// =====================================================================
describe("10. Recuperar contraseña", () => {
  const IP = "10.0.10.1";
  const enlace = () => {
    const linea = [...consolaCapturada].reverse().find((l) => /restablecer\?token=/.test(l));
    return linea && linea.match(/token=([a-f0-9]+)/)?.[1];
  };

  it("responde igual exista o no el usuario (no revela cuentas)", async () => {
    const a = await call("POST", "/auth/recuperar", { body: { usuario: "utc20240001" }, ip: IP });
    const b = await call("POST", "/auth/recuperar", { body: { usuario: "fantasma" }, ip: IP });
    assert.equal(a.status, 200);
    assert.deepEqual(a.data, b.data);
  });

  it("el enlace cambia la contraseña UNA vez; la anterior ya no sirve", async () => {
    await call("POST", "/auth/recuperar", { body: { usuario: "utc20240001" }, ip: IP });
    const token = enlace();
    assert.ok(token, "no se generó el enlace");
    const corta = await call("POST", "/auth/restablecer", { body: { token, password: "corta" }, ip: IP });
    assert.equal(corta.status, 400);
    const ok = await call("POST", "/auth/restablecer", { body: { token, password: "NuevaClave-2026" }, ip: IP });
    assert.equal(ok.status, 200);
    const reuso = await call("POST", "/auth/restablecer", { body: { token, password: "OtraClave-2026" }, ip: IP });
    assert.equal(reuso.status, 400);
    assert.equal((await call("POST", "/auth/alumno/login", { body: { usuario: "utc20240001", password: S.alumnoA.password }, ip: IP })).status, 401);
    assert.equal((await call("POST", "/auth/alumno/login", { body: { usuario: "utc20240001", password: "NuevaClave-2026" }, ip: IP })).status, 200);
  });

  it("un token inventado no sirve", async () => {
    const r = await call("POST", "/auth/restablecer", { body: { token: "a".repeat(64), password: "NuevaClave-2026" }, ip: IP });
    assert.equal(r.status, 400);
  });

  it("límite de intentos de recuperación por IP (anti-abuso de correos)", async () => {
    let ultimo;
    for (let i = 0; i < 10; i++) ultimo = await call("POST", "/auth/recuperar", { body: { usuario: "x" + i }, ip: "10.0.10.99" });
    assert.equal(ultimo.status, 429);
  });
});

// =====================================================================
describe("11. Exportaciones y datos sensibles", () => {
  const IP = "10.0.11.1";

  it("un nombre que empieza con = o + no se ejecuta como fórmula al abrir el CSV en Excel", async () => {
    const alta = await call("POST", "/alumnos", { token: S.ds, ip: IP, body: {
      nombre: '=HYPERLINK("http://malo.example","clic")', apellidos: "+cmd|' /C calc'!A0", telefono: "4650000001",
      correo: "mal@example.com", escuela: "X", carrera: "X", grado: "1", matricula: "utc20240666", rutaIds: [S.ruta1.id],
    } });
    assert.equal(alta.status, 201);
    const csv = await call("GET", "/alumnos/exportar", { token: S.ds, ip: IP });
    assert.equal(csv.status, 200);
    assert.ok(!/(^|,)=HYPERLINK/m.test(csv.text), "la fórmula quedó al inicio de una celda");
    assert.match(csv.text, /'=HYPERLINK/);
    assert.ok(!/(^|,)\+cmd/m.test(csv.text));
  });

  it("los CSV de contabilidad y viajes responden", async () => {
    const hoy = new Date().toISOString().slice(0, 10);
    for (const r of ["/contabilidad/resumen", "/contabilidad/recargas.csv", "/contabilidad/viajes.csv"]) {
      const x = await call("GET", `${r}?desde=${hoy}&hasta=${hoy}`, { token: S.recau, ip: IP });
      assert.equal(x.status, 200, r);
    }
  });

  it("un JSON mal formado responde 400, no 500", async () => {
    const res = await fetch(`${BASE}/auth/staff/login`, { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.11.8" }, body: "{esto no es json" });
    assert.equal(res.status, 400);
  });

  it("la respuesta de login nunca incluye el hash de contraseña", async () => {
    const r = await call("POST", "/auth/staff/login", { body: { usuario: "jefe.transportistas", password: PASS, rol: "admin_transportistas" }, ip: IP });
    assert.ok(!/password_hash|\$2[aby]\$/.test(r.text));
  });

  it("un cuerpo JSON gigante se rechaza (no tumba el servidor)", async () => {
    const r = await call("POST", "/solicitudes", { body: { relleno: "x".repeat(13 * 1024 * 1024) }, ip: "10.0.11.7" });
    assert.equal(r.status, 413);
    assert.equal((await call("GET", "/health")).status, 200);
  });

  it("reporte de bugs: cualquiera puede reportar, solo personal autorizado los lee", async () => {
    const r = await call("POST", "/bugs", { body: { titulo: "Prueba automática", descripcion: "Descripción de prueba automática del reporte", pagina: "/prueba" }, ip: IP });
    assert.ok([200, 201].includes(r.status), r.text);
    assert.equal((await call("GET", "/bugs", { ip: IP })).status, 401);
    assert.equal((await call("GET", "/bugs", { token: S.ds, ip: IP })).status, 200);
  });
});

// =====================================================================
describe("12. Tarifas de los camiones y visto bueno de Desarrollo Social", () => {
  const IP = "10.0.12.1";
  const nuevaSolicitud = async (ip, matricula, correo, trayectos) => {
    const r = await call("POST", "/solicitudes", { ip, body: solicitudValida({ matricula, correo, trayectos }) });
    assert.equal(r.status, 201, r.text);
    return r.data.folio;
  };
  const aprobar = (folio, rutasAsignadas) => call("POST", `/solicitudes/${folio}/aprobar`, { token: S.ds, ip: IP, body: { rutasAsignadas } });

  it("las tarifas solo las ve Desarrollo Social (y Recaudación)", async () => {
    assert.equal((await call("GET", "/tarifas", { token: S.ds, ip: IP })).status, 200);
    assert.equal((await call("GET", "/tarifas", { token: S.recau, ip: IP })).status, 200);
    assert.equal((await call("GET", "/tarifas", { token: S.vent, ip: IP })).status, 403);
    assert.equal((await call("GET", "/tarifas", { token: S.chofer, ip: IP })).status, 403);
    assert.equal((await call("GET", "/tarifas", { ip: IP })).status, 401);
  });

  it("las dos tablas traen 13 comunidades y matrices cuadradas", async () => {
    const { data } = await call("GET", "/tarifas", { token: S.ds, ip: IP });
    assert.equal(data.tablas.length, 2);
    for (const t of data.tablas) {
      assert.equal(t.comunidades.length, 13);
      assert.equal(t.matriz.length, 13);
      assert.ok(t.matriz.every((f) => f.length === 13));
    }
  });

  it("tarifas de ejemplo leídas de las hojas (origen = fila, destino = columna)", async () => {
    const b = async (o, d) => (await call("GET", `/tarifas/buscar?origen=${encodeURIComponent(o)}&destino=${encodeURIComponent(d)}`, { token: S.ds, ip: IP })).data;
    const sanTadeo = (await b("Calvillo", "San Tadeo"))[0];
    assert.equal(sanTadeo.tarifa, 18);
    const prim = (await b("calvillo", "primavera"))[0];          // sin importar mayúsculas
    assert.equal(prim.tarifa, 19);
    assert.equal(prim.tarifaInversa, 21);                        // la hoja no es simétrica
    assert.equal((await b("Temazcal", "Piedras Chinas"))[0].tarifa, null);   // "=" en la hoja
    const presa = await b("Calvillo", "Presa");                  // sale en las dos tablas
    assert.deepEqual(presa.map((x) => x.tarifa).sort(), [25, 27]);
    assert.deepEqual(await b("Calvillo", "Calvillo"), []);
    assert.deepEqual(await b("Calvillo", "Marte"), []);
  });

  it("si el estudiante pidió UNA ruta, solo se le puede asignar una", async () => {
    const folio = await nuevaSolicitud("10.0.12.2", "utc20241201", "uno@example.com", ["De Calvillo a San Tadeo"]);
    const dos = await aprobar(folio, [
      { nombre: "CALVILLO → SAN TADEO", costo_por_viaje: 18 },
      { nombre: "SAN TADEO → PRIMAVERA", costo_por_viaje: 13 },
    ]);
    assert.equal(dos.status, 400);
    assert.match(dos.data.error, /una sola ruta/i);
    S.folioUna = folio;
  });

  it("el precio es obligatorio en cada ruta: no se hereda el que tuviera la ruta (visto bueno)", async () => {
    // ruta1 ya tiene $15 de pruebas anteriores; aun así hay que confirmarlo
    const sin = await aprobar(S.folioUna, [{ rutaId: S.ruta1.id }]);
    assert.equal(sin.status, 400);
    assert.match(sin.data.error, /visto bueno/i);
    const nuevaSin = await aprobar(S.folioUna, [{ nombre: "RUTA SIN PRECIO" }]);
    assert.equal(nuevaSin.status, 400);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM rutas WHERE nombre='RUTA SIN PRECIO'").get().n, 0);
  });

  it("al aprobar queda registrado qué precio autorizó Desarrollo Social y cuál era la tarifa sugerida", async () => {
    const r = await aprobar(S.folioUna, [{ nombre: "CALVILLO → SAN TADEO", costo_por_viaje: 20, tarifa_sugerida: 18 }]);
    assert.equal(r.status, 200, r.text);
    const rutaId = db.prepare("SELECT id FROM rutas WHERE nombre='CALVILLO → SAN TADEO'").get().id;
    const aud = db.prepare("SELECT * FROM solicitud_precios_aprobados WHERE ruta_id = ?").get(rutaId);
    assert.equal(aud.costo_aprobado, 20);
    assert.equal(aud.tarifa_sugerida, 18);
    assert.equal(aud.costo_anterior, null);          // ruta nueva
    assert.ok(aud.aprobado_por > 0);
    assert.equal(db.prepare("SELECT costo_por_viaje c FROM rutas WHERE id = ?").get(rutaId).c, 20);
  });

  it("si el estudiante pidió DOS rutas (A→B y B→C) se le pueden asignar las dos, en orden", async () => {
    const folio = await nuevaSolicitud("10.0.12.3", "utc20241202", "dos@example.com", ["De Calvillo a San Tadeo", "De San Tadeo a Primavera"]);
    const r = await aprobar(folio, [
      { nombre: "CALVILLO → SAN TADEO", costo_por_viaje: 18, tarifa_sugerida: 18 },
      { nombre: "SAN TADEO → PRIMAVERA", costo_por_viaje: 13, tarifa_sugerida: 13 },
    ]);
    assert.equal(r.status, 200, r.text);
    const rutas = db.prepare(`
      SELECT ar.orden, ru.nombre, ru.costo_por_viaje FROM alumno_rutas ar
      JOIN rutas ru ON ru.id = ar.ruta_id JOIN alumnos a ON a.id = ar.alumno_id
      WHERE a.matricula = 'utc20241202' ORDER BY ar.orden`).all();
    assert.deepEqual(rutas.map((x) => [x.orden, x.nombre, x.costo_por_viaje]), [[1, "CALVILLO → SAN TADEO", 18], [2, "SAN TADEO → PRIMAVERA", 13]]);
    // el precio confirmado ahora (18) cambió el de la ruta; quedó anotado el anterior (20)
    const cambio = db.prepare("SELECT costo_anterior FROM solicitud_precios_aprobados spa JOIN rutas r ON r.id = spa.ruta_id WHERE r.nombre='CALVILLO → SAN TADEO' ORDER BY spa.id DESC LIMIT 1").get();
    assert.equal(cambio.costo_anterior, 20);
  });

  it("con dos trayectos también se puede asignar una sola ruta, pero no la misma dos veces ni tres", async () => {
    const folio = await nuevaSolicitud("10.0.12.4", "utc20241203", "dos-b@example.com", ["De Calvillo a San Tadeo", "De San Tadeo a Primavera"]);
    const repetida = await aprobar(folio, [
      { rutaId: S.ruta1.id, costo_por_viaje: 15 },
      { rutaId: S.ruta1.id, costo_por_viaje: 15 },
    ]);
    assert.equal(repetida.status, 400);
    const tres = await aprobar(folio, [1, 2, 3].map((n) => ({ nombre: `R${n}`, costo_por_viaje: 15 })));
    assert.equal(tres.status, 400);
    assert.equal((await aprobar(folio, [{ rutaId: S.ruta1.id, costo_por_viaje: 15 }])).status, 200);
  });

  it("si la aprobación falla (correo repetido) NO queda una ruta nueva ni un precio a medias", async () => {
    const folio = await nuevaSolicitud("10.0.12.5", "utc20241204", "dos@example.com", ["Algún lugar"]);   // correo ya usado
    const r = await aprobar(folio, [{ nombre: "RUTA FANTASMA", costo_por_viaje: 99 }]);
    assert.equal(r.status, 409);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM rutas WHERE nombre='RUTA FANTASMA'").get().n, 0);
  });
});

// =====================================================================
describe("13. Tutorial obligatorio para cada rol en el primer inicio de sesión", () => {
  const IP = "10.0.13.1";
  it("todas las cuentas nuevas (choferes, cajeros, Desarrollo Social, Recaudación, transportistas) tienen el tutorial pendiente", async () => {
    const ch = await call("GET", "/auth/yo", { token: S.chofer, ip: IP });
    assert.equal(ch.status, 200);
    assert.equal(ch.data.rol, "camionero");
    for (const tok of [S.chofer, S.vent, S.ds, S.recau, S.transp]) {
      assert.equal((await call("GET", "/auth/yo", { token: tok, ip: IP })).data.tutorialPendiente, true);
    }
  });
  it("sin sesión no se puede marcar", async () => {
    assert.equal((await call("POST", "/auth/tutorial-visto", { ip: IP })).status, 401);
  });
  it("al terminarlo ya no se vuelve a pedir, y repetirlo no cambia la fecha", async () => {
    for (const [tok, usuario] of [[S.chofer, "chofer.prueba"], [S.vent, "caja.prueba"], [S.ds, "jefe.desarrollo"], [S.recau, "andres"], [S.transp, "jefe.transportistas"]]) {
      assert.equal((await call("POST", "/auth/tutorial-visto", { token: tok, ip: IP })).status, 200);
      const antes = db.prepare("SELECT tutorial_visto_en f FROM usuarios WHERE usuario = ?").get(usuario)?.f;
      assert.ok(antes, `${usuario} sin fecha`);
      assert.equal((await call("GET", "/auth/yo", { token: tok, ip: IP })).data.tutorialPendiente, false);
      await call("POST", "/auth/tutorial-visto", { token: tok, ip: IP });
      assert.equal(db.prepare("SELECT tutorial_visto_en f FROM usuarios WHERE usuario = ?").get(usuario).f, antes);
    }
  });
});
