# Prueba de navegador de las rutas ocultas (opcional). Requiere: pip install playwright && playwright install chromium
# 1) Compila con VITE_STAFF_PATH=equipo-prueba-k3x9 y corre: npx vite preview --port 4173
# 2) Levanta el backend con una BD vacía y BOOTSTRAP_PASSWORD=Piloto-Prueba-2026 en /tmp/e2e.db (DB_PATH)
# 3) python3 tests/rutas-ocultas.e2e.py
import sqlite3, json
from playwright.sync_api import sync_playwright
B="http://localhost:4173"; SEC="equipo-prueba-k3x9"
res=[]
def chk(nombre, ok, extra=""):
    res.append(ok); print(("✔" if ok else "✖"), nombre, extra)
def es404(pg):
    t=pg.inner_text("body"); return ("No encontr" in t) or ("404" in t)
with sync_playwright() as p:
    b=p.chromium.launch()
    CONSENT = "localStorage.setItem('consent-legal-v1', JSON.stringify({ref:'e2e',documentos:[{documento:'terminos',version:'1.0'},{documento:'privacidad',version:'1.0'}],fechaHora:new Date().toISOString(),medio:'e2e'}))"
    ctx=b.new_context(viewport={"width":1280,"height":900}); ctx.add_init_script(CONSENT); pg=ctx.new_page()
    errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))

    # 1) logins viejos ya no existen
    for r in ["/admin/login","/desarrollo/login","/recaudacion/login","/contabilidad/login","/transportistas/login","/recarga/login","/camionero/login"]:
        pg.goto(B+r); pg.wait_for_timeout(400)
        chk(f"{r} → 404", es404(pg) and "Contraseña" not in pg.inner_text("body"))
    # 2) pantallas del personal sin sesión: se ven como 404 y NO redirigen a un login
    for r in ["/recarga","/camionero","/admin","/admin/alumnos","/recaudacion","/personal","/transportistas","/contabilidad"]:
        pg.goto(B+r); pg.wait_for_timeout(400)
        chk(f"{r} sin sesión → 404 sin pistas", es404(pg) and pg.url==B+r)
    # 3) /acceso ya no lista logins
    pg.goto(B+"/acceso"); pg.wait_for_timeout(400)
    chk("/acceso → login de estudiantes", pg.url.endswith("/alumno/login"), pg.url)
    # 4) la página principal y su menú no exponen nada del personal
    pg.goto(B+"/"); pg.wait_for_timeout(1200)
    pg.click("button[aria-label='Menú de accesos']"); pg.wait_for_timeout(400)
    hrefs=pg.eval_on_selector_all("a","els=>els.map(e=>e.getAttribute('href'))")
    html=pg.content().lower()
    malos=[h for h in hrefs if h and any(x in h for x in ["recarga","camionero","admin","recaudacion","transportistas","contabilidad","desarrollo",SEC,"/personal"])]
    chk("home + menú sin enlaces al personal", not malos, str(malos))
    chk("el menú muestra Cómo aplicar / Solicitar / Mi pase / Ayuda", all(x in hrefs for x in ["/como-aplicar","/solicitud","/alumno/login","/ayuda"]), str(sorted(set(h for h in hrefs if h))))
    chk("el HTML público no contiene la ruta secreta", SEC not in html)
    # 5) páginas públicas abren
    for r,txt in [("/como-aplicar","Cómo aplicar"),("/ayuda","Preguntas"),("/alumno/login","Beneficiario"),("/solicitud",""),("/recuperar","")]:
        pg.goto(B+r); pg.wait_for_timeout(500)
        chk(f"{r} abre", (txt in pg.inner_text("body")) and not es404(pg))
    # 6) ruta secreta: hub y logins
    pg.goto(B+"/"+SEC); pg.wait_for_timeout(600)
    t=pg.inner_text("body")
    chk("ruta secreta → lista de accesos del personal", "personal municipal" in t.lower() and "Ventanilla" in t and "Chofer" in t)
    hubs=pg.eval_on_selector_all("a","els=>els.map(e=>e.getAttribute('href'))")
    chk("los 5 logins cuelgan de la ruta secreta", sum(1 for h in hubs if h and h.startswith("/"+SEC+"/"))==5, str([h for h in hubs if h and SEC in h]))
    chk("el hub pide no indexar (noindex)", pg.eval_on_selector("meta[name=robots]","e=>e.content")=="noindex, nofollow")
    for slug,txt in [("ventanilla","Ventanilla"),("chofer","Chofer"),("desarrollo-social","Desarrollo"),("recaudacion","Recaudaci"),("transportistas","ransportistas")]:
        pg.goto(B+f"/{SEC}/{slug}"); pg.wait_for_timeout(400)
        chk(f"/{SEC}/{slug} muestra su login", txt in pg.inner_text("body") and pg.locator("input[type=password]").count()==1)

    # 7) login real de ventanilla por la ruta secreta → entra a /recarga
    pg.goto(B+f"/{SEC}/ventanilla"); pg.wait_for_timeout(500)
    pg.locator("input").nth(0).fill("ventanilla.jefe"); pg.locator("input[type=password]").fill("Piloto-Prueba-2026")
    pg.locator("form button[type=submit]").first.click(); pg.wait_for_timeout(1800)
    chk("login de ventanilla entra a /recarga", pg.url.endswith("/recarga"), pg.url)
    chk("se guardó el login del dispositivo", pg.evaluate("localStorage.getItem('staff_login_path')")==f"/{SEC}/ventanilla")
    # 8) rol equivocado: ventanilla intenta /admin → 404
    pg.goto(B+"/admin"); pg.wait_for_timeout(500)
    chk("ventanilla en /admin → 404 (no entra al área de Desarrollo Social)", es404(pg))
    # 9) la cuenta se desactiva en la BD: la sesión se cierra sola y vuelve a SU login
    pg.goto(B+"/recarga"); pg.wait_for_timeout(1200)
    con=sqlite3.connect("/tmp/e2e.db"); con.execute("UPDATE usuarios SET activo=0 WHERE usuario='ventanilla.jefe'"); con.commit(); con.close()
    pg.reload(); pg.wait_for_timeout(2500)
    chk("cuenta desactivada → sesión cerrada y regresa a su login", pg.url.endswith(f"/{SEC}/ventanilla") and pg.evaluate("localStorage.getItem('staff_token')") is None, pg.url)
    con=sqlite3.connect("/tmp/e2e.db"); con.execute("UPDATE usuarios SET activo=1 WHERE usuario='ventanilla.jefe'"); con.commit(); con.close()
    # 10) dispositivo sin historial del personal: /recarga con token falso → 404 (no revela login)
    ctx2=b.new_context(); ctx2.add_init_script(CONSENT); p2=ctx2.new_page(); p2.goto(B+"/recarga"); p2.wait_for_timeout(500)
    chk("desconocido en /recarga → 404 sin redirección", es404(p2) and p2.url==B+"/recarga")
    print("errores JS de página:", errs[:3])
    b.close()
print(f"\n{sum(res)}/{len(res)} comprobaciones OK")
