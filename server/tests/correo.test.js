/**
 * El correo de aprobación, de punta a punta, contra un servidor SMTP local (no sale nada a internet).
 *   Solicitud pública → Desarrollo Social aprueba → llega UN correo al estudiante con su usuario y
 *   contraseña → con esos datos el estudiante inicia sesión.
 *
 * Esto prueba TODO el camino del sistema. Lo único que no puede probar es tu cuenta real de Gmail/Resend:
 * eso se comprueba una vez en Railway (ver PRUEBAS_PILOTO.md, sección 2).
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { SMTPServer } = require("smtp-server");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "beca-correo-"));
const buzon = []; // correos recibidos por el SMTP de prueba
let smtp;

before(async () => {
  smtp = new SMTPServer({
    authOptional: true, secure: false, disabledCommands: ["STARTTLS"],
    onAuth(_a, _s, cb) { cb(null, { user: 1 }); },
    onData(stream, _s, cb) { let b = ""; stream.on("data", (d) => (b += d)); stream.on("end", () => { buzon.push(b); cb(); }); },
  });
  await new Promise((ok) => smtp.listen(0, "127.0.0.1", ok));

  process.env.NODE_ENV = "test";
  process.env.DB_PATH = path.join(TMP, "correo.db");
  process.env.JWT_SECRET = "secreto-correo-1234567890";
  process.env.QR_SECRET = "qr-correo-1234567890";
  process.env.BOOTSTRAP_PASSWORD = "Piloto-Prueba-2026";
  process.env.APP_URL = "https://beca-prueba.example.com";
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String(smtp.server.address().port);
  process.env.SMTP_USER = "beca@municipio.test";
  process.env.SMTP_PASS = "x";
  process.env.SMTP_FROM = "Beca de Transporte Calvillo <beca@municipio.test>";
  delete process.env.RESEND_API_KEY;
});

let server, BASE;
after(() => { server?.close(); smtp?.close(); try { require("../src/db").close(); } catch { /* ok */ } fs.rmSync(TMP, { recursive: true, force: true }); });

const call = async (method, ruta, { body, token } = {}) => {
  const res = await fetch(`${BASE}${ruta}`, { method, headers: { "Content-Type": "application/json", "x-forwarded-for": "10.7.7.7", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let data = null; try { data = JSON.parse(t); } catch { /* no json */ }
  return { status: res.status, data, text: t };
};
const PDF = "data:application/pdf;base64," + Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF").toString("base64");
const solicitud = (over) => ({
  nombre: "María", apellidos: "Pérez <b>Prueba</b>", celular: "4651112233", correo: "maria.perez@example.com",
  escuela: "UTC", carrera: "Info", grado: "3", matricula: "utc20250101", direccion: "Calle 1", coloniaLocalidad: "Centro",
  trayectos: ["De Calvillo a San Tadeo"], fotoBase64: "data:image/png;base64,iVBORw0KGgo=",
  estudioSocioeconomico: { vivienda: { tipo: "propia", techoLamina: "no", paredes: "1", piso: "1" }, familiares: [], ingresos: {}, egresos: {} },
  documentos: ["acta_nacimiento", "curp", "identificacion", "constancia_estudios", "comprobante_domicilio"].map((tipo) => ({ tipo, nombreArchivo: `${tipo}.pdf`, dataBase64: PDF })),
  ...over,
});
const esperarCorreo = async (n, ms = 3000) => { const t0 = Date.now(); while (buzon.length < n && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 50)); };
// decodifica quoted-printable / base64 del cuerpo MIME para poder leerlo
const leer = (raw) => {
  let txt = raw;
  if (/Content-Transfer-Encoding: quoted-printable/i.test(raw)) txt = txt.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return Buffer.from(txt, "latin1").toString("utf8");
};

describe("Correo de aprobación (SMTP local)", () => {
  let ds, folio;
  before(async () => {
    const { asegurarBootstrap } = require("../src/bootstrap");
    asegurarBootstrap();
    const app = require("../src/app");
    await new Promise((ok) => { server = app.listen(0, "127.0.0.1", ok); });
    BASE = `http://127.0.0.1:${server.address().port}/api`;
    const l = await call("POST", "/auth/staff/login", { body: { usuario: "jefe.desarrollo", password: process.env.BOOTSTRAP_PASSWORD, rol: "desarrollo_social" } });
    ds = l.data.token;
  });

  it("al ENVIAR la solicitud, el estudiante recibe su folio por correo", async () => {
    const r = await call("POST", "/solicitudes", { body: solicitud() });
    assert.equal(r.status, 201, r.text);
    folio = r.data.folio;
    await esperarCorreo(1);
    assert.equal(buzon.length, 1);
    const cuerpo = leer(buzon[0]);
    assert.match(buzon[0], /To: .*maria\.perez@example\.com/i);
    assert.ok(cuerpo.includes(folio));
  });

  it("al APROBAR llega un correo al estudiante con su usuario y contraseña, y esos datos SÍ sirven para entrar", async () => {
    const r = await call("POST", `/solicitudes/${folio}/aprobar`, { token: ds, body: { rutasAsignadas: [{ nombre: "CALVILLO → SAN TADEO", costo_por_viaje: 18 }] } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.data.correoEnviado, true, "el servidor debe reportar el correo como enviado");
    await esperarCorreo(2);
    assert.equal(buzon.length, 2);

    const raw = buzon[1];
    const cuerpo = leer(raw);
    assert.match(raw, /To: .*maria\.perez@example\.com/i);
    assert.match(raw, /From: .*beca@municipio\.test/i);
    assert.match(raw, /Subject: .*(aprobada|acceso)/i);
    assert.ok(cuerpo.includes(r.data.usuario), "el correo trae el usuario");
    assert.ok(cuerpo.includes(r.data.password), "el correo trae la contraseña temporal");
    assert.ok(cuerpo.includes("https://beca-prueba.example.com/alumno/login"), "el correo trae el enlace de acceso");
    assert.match(raw, /Content-Type: text\/plain/i);                      // también va en texto plano
    assert.ok(!cuerpo.includes("<b>Prueba</b>"), "el nombre capturado por el estudiante no debe meter HTML en el correo");

    // lo que el estudiante lee en el correo es lo que usa para entrar
    const login = await call("POST", "/auth/alumno/login", { body: { usuario: r.data.usuario, password: r.data.password } });
    assert.equal(login.status, 200, login.text);
    assert.ok(login.data.token, "el login devuelve la sesión");
  });

  it("pedir corrección también manda correo con el motivo (escapado)", async () => {
    const s = await call("POST", "/solicitudes", { body: solicitud({ matricula: "utc20250102", correo: "otro@example.com", nombre: "Luis" }) });
    const r = await call("POST", `/solicitudes/${s.data.folio}/corregir`, { token: ds, body: { motivo: "Sube la CURP <script>alert(1)</script> legible" } });
    assert.equal(r.status, 200);
    assert.equal(r.data.correoEnviado, true);
    await esperarCorreo(4);
    const cuerpo = leer(buzon[buzon.length - 1]);
    assert.ok(cuerpo.includes("Sube la CURP"));
    assert.ok(!cuerpo.includes("<script>"));
  });

  it("reenviar acceso manda un correo NUEVO con contraseña nueva", async () => {
    const antes = buzon.length;
    const r = await call("POST", "/alumnos/utc20250101/reenviar-acceso", { token: ds });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.data.correoEnviado, true);
    await esperarCorreo(antes + 1);
    const cuerpo = leer(buzon[buzon.length - 1]);
    assert.ok(cuerpo.includes(r.data.password));
    assert.equal((await call("POST", "/auth/alumno/login", { body: { usuario: "utc20250101", password: r.data.password } })).status, 200);
  });

  it("si el servidor de correo está caído, la aprobación NO se pierde: se avisa y se muestran las credenciales", async () => {
    const s = await call("POST", "/solicitudes", { body: solicitud({ matricula: "utc20250103", correo: "caido@example.com" }) });
    await new Promise((ok) => smtp.close(ok));                         // se cae el SMTP
    const r = await call("POST", `/solicitudes/${s.data.folio}/aprobar`, { token: ds, body: { rutasAsignadas: [{ nombre: "CALVILLO → SAN TADEO", costo_por_viaje: 18 }] } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.data.correoEnviado, false);
    assert.ok(r.data.password.length >= 10);                           // Desarrollo Social puede dárselas en persona
    assert.equal((await call("POST", "/auth/alumno/login", { body: { usuario: r.data.usuario, password: r.data.password } })).status, 200);
  });
});
