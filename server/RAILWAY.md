# Despliegue en Railway (backend)

## 1. Servicio
1. Root Directory: `/server`
2. Start Command: `node src/index.js` (ya está en `railway.toml`, `nixpacks.toml` y `Dockerfile`).
   **No uses `seed.js` al arrancar**: borra TODAS las tablas. Está bloqueado en producción, pero no lo pongas.
3. Node 20.x o superior. No uses `npm install` en el Start Command.

## 2. Volumen (OBLIGATORIO: sin esto la base se borra en cada deploy)
La base es un archivo SQLite. El disco de Railway es temporal, así que:
1. En el servicio → **Volumes → New Volume**, monta en `/data`.
2. Variable `DB_PATH=/data/beca_transporte.db`.

## 3. Variables
| Variable | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `JWT_SECRET` | texto largo y aleatorio (32+ caracteres). Sin él el servidor NO arranca. |
| `QR_SECRET` | otro texto largo y distinto |
| `CORS_ORIGINS` | `https://tu-app.vercel.app` (varios separados por coma) |
| `DB_PATH` | `/data/beca_transporte.db` |
| `APP_URL` | la dirección pública de tu sitio en Vercel, SIN diagonal final (`https://tu-app.vercel.app`). Es el enlace "Entrar a mi cuenta" de los correos a estudiantes. |
| `BOOTSTRAP_PASSWORD` | solo para el PRIMER arranque (10+ caracteres): contraseña inicial de las 3 cuentas de jefe. Cada jefe la cambia al entrar (Mi cuenta) y luego se quita. |
| `DEV_PASSWORD` (y opcional `DEV_USUARIO`) | contraseña (12+ caracteres) de la **cuenta maestra de desarrollo** (usuario `developer` por defecto). Entra por el login de cualquier área del personal y actúa como jefe de esa área; no aparece en «Personal». Se crea sola después de un reset de fábrica, o en cualquier arranque si defines esta variable y aún no existe. |
| `BREVO_API_KEY` `BREVO_FROM` | **correo a estudiantes** (obligatorio para que les llegue usuario y contraseña). Railway bloquea SMTP en los planes Free/Trial/Hobby, así que Gmail/SMTP no sale desde aquí: usa Brevo (API HTTPS). `BREVO_FROM` debe ser un remitente **verificado** en Brevo. Ver `.env.example`. |
| `REDIS_URL` | opcional; sin Redis el límite de intentos vive en memoria y se reinicia con cada deploy |

## 4. Cuentas de fábrica y quién da de alta a quién
Con la base vacía, `bootstrap` carga las 19 rutas y crea **solo 3 cuentas**:

| Usuario | Quién es | Da de alta a |
|---|---|---|
| `andres` | Andrés, Jefe de Recaudación | cajeros de la **ventanilla de cobros** |
| `jefe.transportistas` | Jefe de Transportistas | **choferes** |
| `jefe.desarrollo` | Jefe de Desarrollo Social | el personal de Desarrollo Social que **aprueba solicitudes** |

Los **estudiantes** los da de alta Desarrollo Social: al aprobar su solicitud, o con "Alta manual".
Si no pusiste `BOOTSTRAP_PASSWORD`, las contraseñas temporales salen UNA vez en los logs.
Cada jefe entra por la ruta secreta, cambia su contraseña en **Mi cuenta** y da de alta a su equipo en **Personal**.

## 5. Dejar todo "de fábrica" para las pruebas con personas
Borra TODOS los datos (alumnos, solicitudes, recargas, viajes, personal, reportes), regresa las rutas a precio 0 y recrea las 3 cuentas. Antes guarda una copia en `/data/backups/`.
1. En Railway agrega la variable `RESET_FABRICA` con cualquier texto único (ej. `piloto-2026-11-20`).
2. Redeploy. En los logs verás `[reset] ... Listo` y las contraseñas de los 3 jefes (o las de `BOOTSTRAP_PASSWORD`).
3. **Quita la variable `RESET_FABRICA`.** (Aunque la dejes, no vuelve a borrar con el mismo valor; un valor nuevo sí es una orden nueva.)
En tu compu: `cd server && npm run reset-fabrica` (muestra qué se borraría) y `npm run reset-fabrica -- --confirmar` (borra).

**Hazlo ANTES de empezar el piloto, nunca durante.** Si en la base actual de Railway quedaron las cuentas demo del `seed` anterior (contraseña `calvillo2026`), este reinicio también las elimina.

## 6. Respaldos
- `npm run backup` (dentro de `/server`) genera una copia consistente de la base.
- Descarga una copia antes de cada cambio grande y al terminar cada semana del piloto.

Prueba: `https://TU-DOMINIO.up.railway.app/api/health` y `/api/rutas`.
