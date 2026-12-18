# Cambios de esta versión

## Frontend
- **Recarga**: la página tronaba con `StaffLayout is not defined` (faltaba el import). Corregido en `src/pages/Recarga.jsx`.
- **Logos**: Desarrollo Social y Finanzas ahora son PNG con fondo transparente, recortados y con versión en blanco (`*-claro.png`) para ir directo sobre el header azul, sin caja blanca. Tamaño del logo en el header: 84–132 px (antes 30–44 px, ~3×).
- **Desarrollo Social → Solicitudes**: botón nuevo **Ver formulario completo** (datos del solicitante, domicilio, escolares, trayectos, familiares, ingresos/egresos, vivienda, discapacidad y documentos PDF con Ver/Descargar; se puede imprimir). El botón **Pedir corrección** ya no queda chueco (los 3 botones tienen la misma altura y se acomodan en 2 filas si no caben). Los contadores de las 4 pestañas ya cargan.
- **Recaudación y Admin transportistas**: botones e inputs alineados (`FilterBar`), logo grande sin fondo y **Exportar a Excel (.xlsx)**. Recaudación exporta recargas del periodo y movimientos de un beneficiario (hojas Recargas y Viajes).
- **Camionero**: al entrar hay 3 opciones (Empezar ruta nueva / Ver viajes anteriores / Continuar ruta en curso si quedó una abierta). Botón **Terminar ruta** → muestra el historial de esa ruta (válidos, rechazados, total 90 %, detalle) con Excel. Se arregló el error `Cannot stop, scanner is not running or paused` al cambiar a modo Manual. Funciona sin señal: la ruta se cierra al reconectar.
- `src/exportExcel.js`: generador de .xlsx propio (usa `fflate`, ya venía con jsPDF).

## Backend
- Nueva tabla `recorridos` + columna `viajes_consumidos.recorrido_id` (migración automática en `server/src/db.js`, no borra datos).
- Nuevas rutas `server/src/routes/recorridos.js`: `POST /api/recorridos`, `POST /api/recorridos/:clave/terminar`, `GET /api/recorridos`, `GET /api/recorridos/:clave`.
- `POST /api/validaciones` acepta `recorridoClave` para ligar cada escaneo a su ruta.

## Después de subirlo
1. `npm install` en la raíz (nueva dependencia `fflate`).
2. Hacer deploy del **backend** (Railway) además del frontend (Vercel): las rutas de recorridos son nuevas.


## Correo (aprobación / corrección / alta manual / recuperar contraseña)
- **Bug**: sin `RESEND_API_KEY` el servidor solo imprimía el correo en consola y la pantalla de Desarrollo Social decía "se envió un correo a…" aunque no se mandó nada. Ahora `correoEnviado` es `false` en ese caso (aprobar, corregir y alta manual), y la pantalla avisa que hay que pasarle los datos al estudiante por otro medio.
- **Resend en modo prueba**: con `EMAIL_FROM=…@resend.dev` Resend solo entrega a la cuenta dueña de Resend; a cualquier otro estudiante lo rechaza. Para enviar a todos hay que verificar un dominio propio en resend.com/domains.
- **Nuevo: SMTP** (por ejemplo Gmail con contraseña de aplicación). Si están `SMTP_HOST`, `SMTP_USER` y `SMTP_PASS`, se usa primero; si no, Resend; si no, simulado. Variables en `server/.env.example`.
- Nueva dependencia en `server/`: `nodemailer`.

### Después de subirlo
1. Pon las variables `SMTP_*` (o `RESEND_API_KEY` + `EMAIL_FROM` con dominio verificado) en **Railway** → Variables, no solo en tu `.env` local.
2. Redeploy del backend (instala `nodemailer`).
3. Revisa los logs al aprobar una solicitud: `correo SIMULADO` = falta configurar proveedor; un error de Resend/SMTP = credenciales o remitente mal.


## Revisión pre-piloto (ver REVISION.md y PRUEBAS_PILOTO.md)
- **Arranque seguro**: ya no se corre `seed.js` al iniciar (borraba toda la base). Nuevo `bootstrap.js`. Hace falta un Volumen y `DB_PATH` (ver `server/RAILWAY.md`).
- **Logins del personal ocultos** bajo `VITE_STAFF_PATH` (obligatoria al compilar). Los logins viejos dan 404 y las pantallas del personal sin sesión se ven como 404.
- Nueva página pública `/como-aplicar`; el menú público solo muestra opciones de estudiantes.
- Sesión: una cuenta desactivada pierde acceso al instante; una respuesta 401 cierra la sesión en el frontend.
- Validaciones: cooldown real, hora del escaneo para viajes sin señal, ruta inexistente → 404.
- Correos/solicitudes/recargas: folios únicos, correo duplicado con mensaje claro, precio obligatorio, CSV a prueba de fórmulas, contraseñas con `crypto`.
- Tester: `cd server && npm test` (81 pruebas). Respaldo: `npm run backup`.

## Tarifas y aprobación de rutas
- `server/src/tarifas.json` + `GET /api/tarifas`: tablas de tarifas de las cajas como sugerencia de precio.
- Aprobar: precio obligatorio y confirmado por Desarrollo Social (visto bueno), máximo de rutas = trayectos que pidió el estudiante (1 o 2: A→B y B→C), aprobación atómica y auditoría en `solicitud_precios_aprobados`.
- `npm run tarifas` imprime las tablas para verificarlas contra las hojas.

## Cuentas de fábrica, altas por jefe, Mi cuenta y correo
- Solo 3 cuentas de fábrica (`andres`, `jefe.transportistas`, `jefe.desarrollo`); cada jefe da de alta a su equipo (ver REVISION.md).
- Nuevo: `/cuenta` (cambiar contraseña), botón *Reenviar usuario y contraseña*, reinicio de fábrica (`RESET_FABRICA`, `npm run reset-fabrica`).
- Correo: plantillas con HTML escapado, botón de acceso, texto plano; prueba automática contra un SMTP local.
- Variable nueva obligatoria para los enlaces de los correos: `APP_URL` (ver `server/RAILWAY.md`).

## Video "Instala Pase Calvillo" en la primera visita
- `src/components/VideoInstalar.jsx`: se abre solo la **primera vez** en cada dispositivo (después de aceptar el aviso legal) y se recuerda en `localStorage` (`video-instalar-v1`). Cuando se muestra ya no vuelve a salir ni a descargarse.
- No sale en pantallas del personal, si la app ya está instalada (modo standalone) ni con "ahorro de datos". Empieza en silencio, con botón "Activar sonido".
- Se puede volver a ver: botón "Cómo instalar la app" en el inicio y "Ver el video de cómo instalarla" en `/como-aplicar`.
- Archivos: `public/instala-pase-calvillo.mp4` (720p, 1.3 MB; el original de 1080p pesa 19.7 MB) y `public/instala-pase-calvillo-poster.jpg`. El video no se precarga en el service worker.
- El video muestra la dirección `beca-transporte.vercel.app`. Si el dominio final es otro, hay que regenerar el video (el fuente está en `motion-fuente.zip`).

## Tutorial obligatorio por rol: choferes y ventanilla (primer inicio de sesión)
- `src/components/TutorialChofer.jsx` + `public/tutorial-chofer.mp4` (720p, 2.7 MB; 60 s). Al iniciar sesión por primera vez, el chofer ve el video completo: no tiene botón de cerrar ni controles, no se puede adelantar ni acelerar, y solo puede continuar al terminarlo.
- Se guarda en el servidor por cuenta (`usuarios.tutorial_visto_en`, `GET /api/auth/yo`, `POST /api/auth/tutorial-visto`): cambiar de teléfono o restablecer la contraseña no lo repite. Los choferes que ya existen lo verán una vez en su próximo inicio de sesión.
- Si no hay señal al abrir la app, no se bloquea el trabajo del chofer. En el inicio hay "Ver tutorial" para repasarlo (ese sí se puede cerrar).
- Es una barrera de uso, no de seguridad: el servidor solo registra que se marcó como visto.

### Ventanilla de cobros
- Mismo mecanismo para el rol `ventanilla`: `public/tutorial-ventanilla.mp4` (720p, 2.6 MB; 60 s) con su propio video. El componente ahora es `src/components/TutorialRol.jsx` (recibe el rol); el servidor decide los roles con tutorial en `ROLES_CON_TUTORIAL` (`routes/auth.js`).
- En la pantalla de recargas hay "Ver tutorial" para repasarlo (se puede cerrar).
- Para agregar otro rol: agrega su video/poster en `TUTORIALES`, su rol en `ROLES_CON_TUTORIAL` y el mismo bloque de código al inicio de su pantalla (ver `Recarga.jsx`).

---

# Versión diciembre 2026 · revisión completa antes de usuarios reales

## Correo de acceso a estudiantes (el bug principal)
- **Causa**: Railway bloquea SMTP (puertos 25/465/587/2525) en los planes Free/Trial/Hobby, y Resend con `onboarding@resend.dev` solo entrega a la cuenta dueña. Por eso, al aprobar, al estudiante no le llegaban usuario y contraseña.
- **Arreglo**: nuevo proveedor **Brevo** por API HTTPS (`BREVO_API_KEY`, `BREVO_FROM`), que sí sale desde Railway. Orden: Brevo → Resend → SMTP → simulado. Cada envío tiene tiempo límite (`EMAIL_TIMEOUT_MS`, 15 s) para que aprobar no se quede colgado.
- Desarrollo Social ve un **indicador de correo** (verde/rojo) con el detalle del último envío y un botón para mandar un **correo de prueba** (`GET /api/personal/correo-estado`, `POST /api/personal/correo-prueba`). Si el correo falla, la pantalla lo dice y deja una copia de respaldo de las credenciales.
- **Qué hacer en Railway**: crear cuenta en brevo.com, verificar el remitente, generar la API key y poner `BREVO_API_KEY` y `BREVO_FROM` en Variables. Redeploy. Luego, en Desarrollo Social → chip de correo → «Enviar correo de prueba».

## Una o dos rutas (trasbordo)
- El saldo ahora es **por ruta** (`alumno_rutas.viajes_restantes`); migración automática que pasa el saldo viejo a la primera ruta.
- Cada ruta cobra el 40% de **su** boleto. «Viaje completo» = un viaje en cada ruta.
- Ventanilla: cobrar por viajes, por pesos (calcula viajes y cambio) o por ruta; tope $500 por operación; comprobante con detalle por ruta.
- Chofer: se descuenta solo el tramo de su ruta; la espera de 30 min es por ruta, así que el **trasbordo sí pasa**.
- Estudiante: ve viajes por ruta, viajes completos y su equivalente en pesos.

## Bugs corregidos
- Fechas y horas en UTC en reportes, CSV y pantallas → ahora en hora de Calvillo (UTC−6).
- Devoluciones: no se restaban del corte y no había pantalla para registrarlas. Ahora hay formulario con motivo obligatorio, se restan en «En caja hoy», en reportes y en el CSV (subtotal neto), y aparecen en «Recargas de hoy».
- Cambiar o restablecer contraseña no cerraba las otras sesiones → ahora sí (`token_version`).
- Límite de peticiones: un estudiante con la app abierta (el pase se consulta cada 3 s) llegaba al límite en minutos y una escuela entera compartía el límite por IP → ahora el límite es por cuenta, y el de solicitudes por IP + matrícula.
- Periodo de inscripción fijo en el código (cerrado desde el 15 de sep) y mostrado un día antes → ahora se configura desde Desarrollo Social; sin fechas queda abierto; las correcciones se aceptan aunque haya cerrado.
- Chofer sin señal: la espera de 30 min bloqueaba ~6 h (hora UTC mal leída) y la validación se quedaba colgada si no había service worker.
- Alta manual permitía 3 rutas y podía dar error 500; login con datos que no son texto daba 500; correo duplicado al editar daba 500.
- La ficha del estudiante mostraba `-{descuento}` y el tope de recarga usaba un valor inexistente.
- Recaudación no tenía cómo llegar a Alumnos, Rutas ni Problemas, y «Problemas» no tenía botón para nadie. Ahora el encabezado del personal tiene menú por rol (y «Inicio» en las demás pantallas); en celular los botones bajan a otra línea.
- Rutas sin precio decían «Estudiante paga $0» → ahora «Sin precio todavía».
- Preguntas frecuentes actualizadas (quién revisa, recuperar contraseña por correo, dos rutas, sin señal).

## Videos y guías
- **Bienvenida obligatoria** (`public/bienvenida.mp4`, 68 s, con voz): la primera vez que se abre la app en las páginas públicas; no se puede adelantar, acelerar ni cerrar. Después salen términos, privacidad y cookies.
- **Guía por rol en el primer inicio de sesión** para los 6 roles (estudiante, chofer, ventanilla, Desarrollo Social, Recaudación, admin. de transportistas): `public/tutorial-*.mp4` de 38–59 s (promedio 49 s), narradas con voz. Se marca vista en el servidor por cuenta. El botón «Tutorial» del encabezado (o «Ver otra vez el tutorial» del estudiante) la vuelve a mostrar y ahí sí se puede cerrar.
- El video «Instala Pase Calvillo» ya no se abre solo (para no encimarse con la bienvenida); queda en el botón «Cómo instalar la app».
- Videos de capacitación de ~3 min por área + uno general: se entregan aparte (no van dentro de la app).

## Pruebas
- `cd server && npm test`: 135 pruebas (nuevas en `tests/dic2026.test.js`: correo Brevo, dos rutas, una ruta, zona horaria, sesiones, tutoriales, límites, periodo de inscripción).
- Prueba de punta a punta en Chrome (bienvenida → términos → aprobación con dos rutas → cobro → devolución → estudiante → chofer con trasbordo y sin señal → reportes), con los videos reales.

## Después de subirlo
1. Railway → Variables: `BREVO_API_KEY`, `BREVO_FROM` (remitente verificado). Opcional: `INSCRIPCIONES_ABRE`, `INSCRIPCIONES_CIERRA` (o configúralo desde la app).
2. Redeploy del backend (las migraciones corren solas y no borran datos) y del frontend.
3. Desarrollo Social: revisar que el chip de correo esté en verde y mandar un correo de prueba.

## Cuenta maestra de desarrollo (17 dic 2026)
- Nueva columna `usuarios.es_developer`. La cuenta (`developer` por defecto, variable `DEV_USUARIO`) entra por el login de **cualquier** área del personal (Desarrollo Social, ventanilla, Recaudación, transportistas, chofer) y actúa como jefe de esa área.
- No aparece en las listas de «Personal», así que ningún jefe puede desactivarla ni restablecer su contraseña. No ve tutoriales obligatorios (sí con el botón «Tutorial»).
- Se crea sola en el primer arranque y después de un reset de fábrica, o en cualquier arranque si se define `DEV_PASSWORD` y todavía no existe.
- Pruebas: sección H de `tests/dic2026.test.js` (139 pruebas en total).
