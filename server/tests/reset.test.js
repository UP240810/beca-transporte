/** Reinicio "de fábrica": borra todo, deja las 3 cuentas de jefe y el catálogo, y no se repite solo en cada deploy. */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const bcrypt = require("bcryptjs");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "beca-reset-"));
process.env.NODE_ENV = "test";
process.env.DB_PATH = path.join(TMP, "reset.db");
process.env.JWT_SECRET = "secreto-reset-1234567890";
process.env.BOOTSTRAP_PASSWORD = "Piloto-Prueba-2026";
delete process.env.RESET_FABRICA;

const db = require("../src/db");
const { asegurarBootstrap } = require("../src/bootstrap");
const { resetearAFabrica, resetSiSolicitado } = require("../src/reset");
const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
const log = console.log; const warn = console.warn;

function ensuciar() {
  const h = bcrypt.hashSync("x", 4);
  const u = db.prepare(`INSERT INTO usuarios (usuario, password_hash, rol, nombre, es_jefe) VALUES (?, ?, ?, ?, 0)`);
  u.run("caja.vieja", h, "ventanilla", "Caja Vieja");
  const uid = u.run("utc20240001", h, "alumno", "Alumna Vieja").lastInsertRowid;
  db.prepare(`INSERT INTO alumnos (usuario_id, nombre, apellidos, telefono, correo, escuela, carrera, grado, matricula, viajes_restantes) VALUES (?, 'A', 'B', '1', 'a@b.com', 'X', 'X', '1', 'utc20240001', 5)`).run(uid);
}

before(() => { console.log = () => {}; console.warn = () => {}; asegurarBootstrap(); });
after(() => { console.log = log; console.warn = warn; try { db.close(); } catch { /* ok */ } fs.rmSync(TMP, { recursive: true, force: true }); });

describe("Reinicio de fábrica", () => {
  it("borra alumnos, personal y datos; deja SOLO los 3 jefes, la cuenta de desarrollo y las 19 rutas, y guarda una copia previa", async () => {
    ensuciar();
    db.prepare(`UPDATE rutas SET costo_por_viaje = 18 WHERE id = 1`).run();
    assert.ok(n("usuarios") > 3 && n("alumnos") === 1);

    const { respaldo } = await resetearAFabrica();
    assert.ok(respaldo && fs.existsSync(respaldo), "no se creó la copia de seguridad");
    assert.equal(n("alumnos"), 0);
    assert.equal(n("recargas"), 0);
    assert.equal(n("solicitudes"), 0);
    assert.equal(n("viajes_consumidos"), 0);
    assert.equal(n("usuarios"), 4, "3 jefes + la cuenta maestra de desarrollo");
    assert.deepEqual(
      db.prepare(`SELECT usuario, rol, es_jefe, es_developer FROM usuarios ORDER BY usuario`).all().map((u) => [u.usuario, u.rol, u.es_jefe, u.es_developer]),
      [["andres", "recaudacion", 1, 0], ["developer", "desarrollo_social", 1, 1], ["jefe.desarrollo", "desarrollo_social", 1, 0], ["jefe.transportistas", "admin_transportistas", 1, 0]]
    );
    assert.equal(n("rutas"), 19);
    assert.equal(db.prepare(`SELECT COUNT(*) n FROM rutas WHERE costo_por_viaje <> 0`).get().n, 0, "los precios vuelven a 0 (Desarrollo Social los confirma)");
    // la copia previa conserva los datos viejos
    const Better = require("better-sqlite3");
    const copia = new Better(respaldo, { readonly: true });
    assert.equal(copia.prepare(`SELECT COUNT(*) n FROM alumnos`).get().n, 1);
    copia.close();
  });

  it("los jefes de fábrica entran con BOOTSTRAP_PASSWORD", () => {
    const h = db.prepare(`SELECT password_hash FROM usuarios WHERE usuario='andres'`).get().password_hash;
    assert.ok(bcrypt.compareSync("Piloto-Prueba-2026", h));
  });

  it("RESET_FABRICA se aplica UNA vez por valor: reiniciar el servidor no vuelve a borrar", async () => {
    ensuciar();
    process.env.RESET_FABRICA = "piloto-1";
    await resetSiSolicitado();                       // 1.er arranque con la variable → borra
    assert.equal(n("alumnos"), 0);
    assert.equal(n("usuarios"), 4);

    ensuciar();                                       // el piloto empieza: se crean datos reales
    await resetSiSolicitado();                       // reinicio del servidor con la variable aún puesta → NO borra
    await resetSiSolicitado();
    assert.equal(n("alumnos"), 1, "no debe borrar otra vez con el mismo valor");

    process.env.RESET_FABRICA = "piloto-2";           // un valor nuevo sí es una orden nueva
    await resetSiSolicitado();
    assert.equal(n("alumnos"), 0);
    delete process.env.RESET_FABRICA;
  });

  it("el script de terminal no borra nada sin --confirmar", () => {
    ensuciar();
    const r = spawnSync(process.execPath, ["scripts/reset-fabrica.js"], { cwd: path.join(__dirname, ".."), encoding: "utf8", env: { ...process.env } });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /No se borró nada/);
    assert.equal(n("alumnos"), 1);
  });
});
