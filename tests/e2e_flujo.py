"""Prueba de punta a punta en Chrome real: bienvenida → consentimiento → todos los roles."""
import asyncio, json, re, sys, urllib.request
from playwright.async_api import async_playwright, expect

WEB = "http://127.0.0.1:5174"; API = "http://127.0.0.1:4100/api"; STAFF = "equipo-calvillo-prueba"; PASS = "Piloto-Prueba-2026"
SHOTS = "/home/claude/e2e/shots"
errores = []
def api(method, path, body=None, token=None, ip="10.50.0.1"):
    h = {"Content-Type": "application/json", "x-forwarded-for": ip}
    if token: h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(API + path, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"null")

PDF = "data:application/pdf;base64,JVBERi0xLjQKJSVFT0Y="
def solicitud(mat, correo, trayectos, nombre="Luz", apellidos="Hernández Ruiz"):
    return {"nombre": nombre, "apellidos": apellidos, "celular": "4651110000", "correo": correo, "escuela": "Universidad Tecnológica de Calvillo",
            "carrera": "TI", "grado": "3", "matricula": mat, "direccion": "Calle Hidalgo 12", "coloniaLocalidad": "El Rodeo", "trayectos": trayectos,
            "fotoBase64": "data:image/png;base64,iVBORw0KGgo=",
            "estudioSocioeconomico": {"vivienda": {"tipo": "propia", "techoLamina": "no", "paredes": "1", "piso": "1"}, "familiares": [], "ingresos": {}, "egresos": {}},
            "documentos": [{"tipo": t, "nombreArchivo": t + ".pdf", "dataBase64": PDF} for t in ["acta_nacimiento", "curp", "identificacion", "constancia_estudios", "comprobante_domicilio"]]}

def vigilar(page, nombre):
    page.on("console", lambda m: errores.append(f"[{nombre}] {m.type}: {m.text}") if m.type == "error" and "favicon" not in m.text else None)
    page.on("pageerror", lambda e: errores.append(f"[{nombre}] pageerror: {e}"))

async def aceptar_terminos(page):
    dlg = page.locator("[aria-labelledby=consent-title]")
    try:
        await dlg.wait_for(timeout=2500)
    except Exception:
        return
    cbs = dlg.locator("input[type=checkbox]")
    for i in range(await cbs.count()): await cbs.nth(i).check()
    await dlg.get_by_role("button", name="Continuar").click()

async def ver_tutorial(page, nombre):
    """Tutorial obligatorio: no tiene botón de cerrar; se ve completo y se continúa."""
    await page.get_by_role("button", name=re.compile("Comenzar")).click()
    assert await page.get_by_label("Cerrar el tutorial").count() == 0, "el tutorial obligatorio no debe poder cerrarse"
    await page.wait_for_function("() => [...document.querySelectorAll('video')].some(v => !v.paused && v.currentTime > 1.5)", timeout=20000)
    v = page.locator("video[src*='tutorial-'], video[src*='bienvenida']").first
    dur = await v.evaluate("v => v.duration")
    if dur > 10:  # video real: no se puede adelantar ni acelerar
        await v.evaluate("v => { v.currentTime = v.duration - 1; }"); await page.wait_for_timeout(400)
        assert await v.evaluate("v => v.currentTime") < 10, "el video obligatorio no debe poder adelantarse"
        await v.evaluate("v => { v.playbackRate = 8; }"); await page.wait_for_timeout(300)
        assert await v.evaluate("v => v.playbackRate") == 1, "el video obligatorio no debe poder acelerarse"
    print(f"   · {nombre}: {dur:.0f} s", flush=True)
    await page.get_by_role("button", name=re.compile("Entendido, continuar")).click(timeout=int(dur * 1000) + 20000)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
        # ---------- 1. Primera visita: bienvenida obligatoria → términos ----------
        cel = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await cel.new_page(); vigilar(pg, "publico")
        await pg.goto(WEB + "/", wait_until="networkidle")
        await expect(pg.get_by_text("Bienvenido a Pase Calvillo")).to_be_visible()
        assert await pg.get_by_text("Antes de continuar").count() == 0, "los términos van DESPUÉS del video"
        await pg.screenshot(path=f"{SHOTS}/01_bienvenida.png")
        await ver_tutorial(pg, "bienvenida")
        await expect(pg.get_by_text("Antes de continuar")).to_be_visible()
        await pg.screenshot(path=f"{SHOTS}/02_terminos.png")
        await pg.get_by_role("button", name="Continuar").click()
        await expect(pg.get_by_text("Debes aceptar los Términos")).to_be_visible()
        cbs = pg.locator("input[type=checkbox]")
        for i in range(3): await cbs.nth(i).check()
        await pg.get_by_role("button", name="Continuar").click()
        await expect(pg.get_by_text("Antes de continuar")).to_have_count(0)
        await expect(pg.get_by_role("link", name=re.compile("Inscribirme ahora"))).to_be_visible()
        await pg.screenshot(path=f"{SHOTS}/03_inicio.png")
        await pg.reload(wait_until="networkidle"); await pg.wait_for_timeout(800)
        assert await pg.get_by_text("Bienvenido a Pase Calvillo").count() == 0, "la bienvenida solo sale la primera vez"
        assert await pg.get_by_text("Antes de continuar").count() == 0
        print("1 ok · bienvenida + términos")

        # ---------- 2. Solicitudes (por API) ----------
        st, r = api("POST", "/solicitudes", solicitud("utc2026100", "luz@example.com", ["De El Rodeo a Calvillo", "De Calvillo a la UTC"]), ip="10.50.1.1"); assert st == 201, r
        st, r2 = api("POST", "/solicitudes", solicitud("utc2026200", "pedro@example.com", ["De Los Arcos a Calvillo"], "Pedro", "Salas Medina"), ip="10.50.1.2"); assert st == 201, r2

        # ---------- 3. Desarrollo Social aprueba (UI) con DOS rutas ----------
        pc = await b.new_context(viewport={"width": 1366, "height": 860})
        ds = await pc.new_page(); vigilar(ds, "desarrollo")
        await ds.goto(f"{WEB}/{STAFF}/desarrollo-social", wait_until="networkidle")
        await aceptar_terminos(ds)
        await ds.locator("input").first.fill("jefe.desarrollo"); await ds.locator("input[type=password]").fill(PASS)
        await ds.get_by_role("button", name=re.compile("Entrar|Iniciar")).click()
        await expect(ds.get_by_text("Tutorial para Desarrollo Social")).to_be_visible()
        await ds.screenshot(path=f"{SHOTS}/10_tutorial_ds.png")
        await ver_tutorial(ds, "ds")
        # aviso de correo (no hay proveedor en pruebas) y periodo
        await expect(ds.get_by_text("Los correos a estudiantes NO se están enviando")).to_be_visible()
        await ds.get_by_text("Inscripciones: abiertas").click()
        await ds.screenshot(path=f"{SHOTS}/11_ds_lista.png")
        await ds.get_by_text("Luz Hernández Ruiz").first.click()
        await ds.get_by_role("button", name="Aprobar").click()
        cat = api("GET", "/rutas")[1]
        ids = {x["codigo"]: x["id"] for x in cat}
        for i, ruta in enumerate(["R006", "R014"]):
            pass
            await ds.get_by_role("button", name="Del catálogo").nth(i).click()
            sel = ds.locator("select").filter(has=ds.locator("option", has_text="ARBOLEDAS → CALVILLO")).nth(i)
            await sel.select_option(value=str(ids[ruta]))
            precio = ds.get_by_placeholder("Obligatorio").nth(i)
            await precio.fill("20" if i == 0 else "15")
        await ds.wait_for_timeout(400)
        await ds.locator("input[type=checkbox]").last.check()
        await expect(ds.get_by_role("button", name=re.compile("Confirmar aprobación"))).to_be_enabled()
        await ds.screenshot(path=f"{SHOTS}/12_ds_aprobar.png", full_page=True)
        await ds.get_by_role("button", name=re.compile("Confirmar aprobación")).click()
        await expect(ds.get_by_text("Solicitud aprobada")).to_be_visible()
        await expect(ds.get_by_text("no se pudo enviar")).to_be_visible()
        pass_luz = (await ds.get_by_text("Contraseña temporal").locator("xpath=following-sibling::div[1]").inner_text()).strip()
        await ds.screenshot(path=f"{SHOTS}/13_ds_aprobada.png")
        st, r = api("POST", "/auth/staff/login", {"usuario": "jefe.desarrollo", "password": PASS, "rol": "desarrollo_social"}, ip="10.50.2.1"); tok_ds = r["token"]
        st, r = api("POST", f"/solicitudes/{r2['folio']}/aprobar", {"rutasAsignadas": [{"rutaId": next(x["id"] for x in api('GET','/rutas')[1] if x["codigo"]=="R014"), "costo_por_viaje": 15}]}, tok_ds); pass_pedro = r["password"]
        print("3 ok · DS aprobó con dos rutas; contraseña mostrada en pantalla")

        # ---------- 4. Ventanilla (UI) ----------
        st, r = api("POST", "/auth/staff/login", {"usuario": "andres", "password": PASS, "rol": "recaudacion"}, ip="10.50.2.2"); tok_and = r["token"]
        st, caja = api("POST", "/personal", {"nombre": "María Cobros", "usuario": "maria.cobros"}, tok_and)
        vt = await pc.new_page(); vigilar(vt, "ventanilla")
        await vt.goto(f"{WEB}/{STAFF}/ventanilla", wait_until="networkidle")
        await aceptar_terminos(vt)
        await vt.locator("input").first.fill("maria.cobros"); await vt.locator("input[type=password]").fill(caja["passwordTemporal"])
        await vt.get_by_role("button", name=re.compile("Entrar|Iniciar")).click()
        await ver_tutorial(vt, "ventanilla")
        await vt.get_by_placeholder(re.compile("nombre|matrícula", re.I)).first.fill("Luz")
        await vt.locator("button", has_text="Luz Hernández Ruiz").first.click()
        await expect(vt.get_by_text("DOS RUTAS (TRASBORDO)")).to_be_visible()
        await expect(vt.get_by_text("Un viaje completo (sus dos camiones) cuesta")).to_be_visible()
        await vt.screenshot(path=f"{SHOTS}/20_ventanilla_dos_rutas.png")
        await vt.get_by_role("button", name="10", exact=True).click()
        await expect(vt.get_by_role("button", name=re.compile(r"Confirmar recarga · \$140"))).to_be_visible()
        vt.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        await vt.evaluate("window.print = () => {}")
        await vt.get_by_role("button", name=re.compile("Confirmar recarga")).click()
        await expect(vt.get_by_text("Recarga exitosa")).to_be_visible()
        await vt.screenshot(path=f"{SHOTS}/21_ventanilla_ticket.png")
        await vt.get_by_role("button", name="Nueva recarga").click()
        # una ruta: por pesos
        await vt.get_by_placeholder(re.compile("nombre|matrícula", re.I)).first.fill("utc2026200")
        await vt.locator("button", has_text="Pedro Salas Medina").first.click()
        await vt.get_by_role("button", name="Por pesos ($)").click()
        await vt.locator("input[type=number]").fill("50")
        await expect(vt.get_by_text(re.compile(r"Se acreditarán 8 viajes \(\$48\) · cambio: \$2"))).to_be_visible()
        await vt.get_by_role("button", name=re.compile("Confirmar recarga")).click()
        await expect(vt.get_by_text("Recarga exitosa")).to_be_visible()
        await vt.get_by_role("button", name="Nueva recarga").click()
        # devolución con motivo
        await vt.get_by_placeholder(re.compile("nombre|matrícula", re.I)).first.fill("utc2026200")
        await vt.locator("button", has_text="Pedro Salas Medina").first.click()
        await vt.get_by_role("button", name=re.compile("Registrar una devolución")).click()
        await vt.get_by_placeholder(re.compile("Motivo")).fill("Error de captura")
        await vt.screenshot(path=f"{SHOTS}/22_ventanilla_devolucion.png")
        await vt.get_by_role("button", name="Devolver").click()
        await vt.wait_for_timeout(800)
        await expect(vt.get_by_text("ya restadas devoluciones")).to_be_visible()
        print("4 ok · ventanilla: dos rutas $140, por pesos con cambio, devolución con motivo")

        # ---------- 5. Estudiante (celular) ----------
        al = await cel.new_page(); vigilar(al, "estudiante")
        await al.goto(WEB + "/alumno/login", wait_until="networkidle")
        await aceptar_terminos(al)
        await al.locator("input").first.fill("utc2026100"); await al.locator("input[type=password]").fill(pass_luz)
        await al.get_by_role("button", name=re.compile("Entrar|Iniciar")).click()
        await expect(al.get_by_text("Tu pase de transporte")).to_be_visible()
        await al.screenshot(path=f"{SHOTS}/30_tutorial_estudiante.png")
        await ver_tutorial(al, "estudiante")
        await expect(al.get_by_text("10 viajes completos")).to_be_visible()
        await al.screenshot(path=f"{SHOTS}/31_estudiante.png", full_page=True)
        print("5 ok · estudiante ve saldo por ruta")

        # ---------- 6. Chofer (celular) ----------
        st, r = api("POST", "/auth/staff/login", {"usuario": "jefe.transportistas", "password": PASS, "rol": "admin_transportistas"}, ip="10.50.2.3"); tok_tr = r["token"]
        st, ch = api("POST", "/personal", {"nombre": "José Ramírez", "usuario": "jose.chofer"}, tok_tr)
        cf = await cel.new_page(); vigilar(cf, "chofer")
        await cf.goto(f"{WEB}/{STAFF}/chofer", wait_until="networkidle")
        await aceptar_terminos(cf)
        await cf.locator("input").first.fill("jose.chofer"); await cf.locator("input[type=password]").fill(ch["passwordTemporal"])
        await cf.get_by_role("button", name=re.compile("Entrar|Iniciar")).click()
        await ver_tutorial(cf, "chofer")
        await cf.screenshot(path=f"{SHOTS}/40_chofer_inicio.png")
        cf.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        async def empezar(ruta):
            await cf.get_by_role("button", name=re.compile("Empezar ruta nueva")).click()
            await cf.get_by_role("button", name=re.compile(re.escape(ruta))).first.click()
            await cf.get_by_role("button", name=re.compile("Comenzar a validar pases")).click()
            await cf.get_by_role("button", name=re.compile("Manual")).click()
        async def validar(mat, esperado):
            await cf.get_by_placeholder("UP240810").fill(mat)
            await cf.get_by_role("button", name="Validar", exact=True).click()
            await expect(cf.get_by_text(esperado).first).to_be_visible()
        async def terminar():
            await cf.get_by_role("button", name=re.compile("Siguiente|Escanear siguiente")).first.click()
            await cf.get_by_role("button", name="Terminar ruta").click()
            await cf.get_by_role("button", name="Sí, terminar").click()
            await cf.wait_for_timeout(600)
            await cf.get_by_role("button", name=re.compile("Volver|Inicio|Listo")).first.click()
        await empezar("EL RODEO → CALVILLO")
        await validar("utc2026100", "APROBADO")
        await cf.screenshot(path=f"{SHOTS}/41_chofer_aprobado.png")
        await terminar()
        # trasbordo: la segunda ruta lo acepta de inmediato (antes salía "ESPERA 30 MIN")
        await empezar("LOS ARCOS → CALVILLO")
        await validar("utc2026100", "APROBADO")
        await cf.get_by_role("button", name=re.compile("Siguiente|Escanear siguiente")).first.click()
        # sin señal: se valida con el manifiesto y se sincroniza al volver la señal
        await cel.set_offline(True)
        await cf.wait_for_timeout(500)
        await cf.get_by_role("button", name=re.compile("Manual")).click()
        await validar("utc2026200", "APROBADO")
        await expect(cf.get_by_text("Validado offline")).to_be_visible()
        await cf.screenshot(path=f"{SHOTS}/42_chofer_offline.png")
        antes = api("GET", "/recargas/alumno/utc2026200", token=api("POST", "/auth/staff/login", {"usuario": "maria.cobros", "password": caja["passwordTemporal"], "rol": "ventanilla"}, ip="10.50.3.1")[1]["token"])[1]["rutas"][0]["viajes"]
        await cel.set_offline(False)
        await cf.wait_for_timeout(4000)
        tokv = api("POST", "/auth/staff/login", {"usuario": "maria.cobros", "password": caja["passwordTemporal"], "rol": "ventanilla"}, ip="10.50.3.2")[1]["token"]
        despues = api("GET", "/recargas/alumno/utc2026200", token=tokv)[1]["rutas"][0]["viajes"]
        assert despues == antes - 1, f"la validación offline no se sincronizó: {antes} → {despues}"
        luz = api("GET", "/recargas/alumno/utc2026100", token=tokv)[1]
        assert [r["viajes"] for r in luz["rutas"]] == [9, 9], luz["rutas"]
        print("6 ok · chofer: ruta 1, trasbordo a ruta 2 sin espera, validación sin señal sincronizada")

        # ---------- 7. Recaudación y transportistas cargan ----------
        for usuario, rol, slug, texto in [("andres", "recaudacion", "recaudacion", "Recarg"), ("jefe.transportistas", "admin_transportistas", "transportistas", "Viajes")]:
            pp = await pc.new_page(); vigilar(pp, rol)
            await pp.goto(f"{WEB}/{STAFF}/{slug}", wait_until="networkidle")
            await aceptar_terminos(pp)
            await pp.locator("input").first.fill(usuario); await pp.locator("input[type=password]").fill(PASS)
            await pp.get_by_role("button", name=re.compile("Entrar|Iniciar")).click()
            await ver_tutorial(pp, rol)
            await pp.wait_for_timeout(600)
            await pp.screenshot(path=f"{SHOTS}/50_{rol}.png")
        print("7 ok · Recaudación y transportistas")

        await b.close()
    print("\nERRORES DE CONSOLA:", "\n".join(errores) if errores else "ninguno")

try:
    asyncio.run(main())
except Exception:
    print("ERRORES DE CONSOLA HASTA EL FALLO:", errores)
    raise
