# Revisión de código antes del piloto

Se revisó todo el backend (`server/src`) y el frontend (`src`), se compiló, se corrió el linter y se
escribió un tester automático (`server/tests/api.test.js`, **81 pruebas**). Lo que aparece como
**CORREGIDO** ya está arreglado en este zip y tiene prueba. Lo **PENDIENTE** son decisiones o mejoras
que conviene resolver (o aceptar a propósito) antes de abrir el piloto.

## 🔴 Críticos (CORREGIDOS)

| # | Problema | Dónde | Qué pasaba |
|---|---|---|---|
| 1 | **El arranque borraba la base de datos** | `railway.toml`, `nixpacks.toml`, `Dockerfile` → `seed.js` | El comando de arranque era `node src/seed.js && node src/index.js`. `seed.js` hace DELETE de todas las tablas y crea cuentas demo con la contraseña `calvillo2026`. En cada reinicio o deploy se perdían alumnos, recargas y solicitudes. Ahora arranca solo `index.js`; `seed.js` se niega a correr con `NODE_ENV=production`; el nuevo `bootstrap.js` solo carga rutas y jefes si la base está vacía. |
| 2 | **La base vivía en un disco temporal** | `server/RAILWAY.md` | Sin Volumen, Railway borra el archivo SQLite en cada deploy. Hay que montar un Volumen y poner `DB_PATH` (guía actualizada). |
| 3 | **Personal dado de baja seguía con acceso hasta 12 h** | `middleware/auth.js` | El token se validaba solo por firma. Ahora cada petición revisa en la BD que la cuenta siga activa y toma el rol de ahí. Una baja de alumno o empleado corta la sesión al instante. |
| 4 | **Logins del personal públicos** | `App.jsx`, `Acceso.jsx`, `GovShell.jsx`, `Landing.jsx` | Cualquiera podía abrir `/recarga/login`, `/camionero/login`, etc., y `/acceso` los listaba. Ahora cuelgan de una ruta secreta (`VITE_STAFF_PATH`). Ver sección de rutas abajo. |

## 🟠 Altos (CORREGIDOS)

| # | Problema | Dónde |
|---|---|---|
| 5 | **Cooldown de 30 min respondía "pase usado"**: el esquema de la BD no admite el resultado `cooldown`, el INSERT fallaba y se mostraba el mensaje equivocado (y no se registraba). | `routes/validaciones.js` |
| 6 | **Viajes sin señal mal cobrados**: al sincronizar, el cooldown se medía contra la hora de sincronización, no la del escaneo. Un alumno con ida y vuelta (7:00 y 13:00) sincronizado junto tenía el 2.º viaje como "cooldown" (viajó sin cobrarse). Además los reportes lo contaban en el día de la sincronización. Ahora se usa la hora real del escaneo. | `routes/validaciones.js` |
| 7 | **El sistema decía "correo enviado" sin enviarlo** (sin `RESEND_API_KEY`), y Resend en modo prueba solo entrega a la cuenta dueña. Se agregó SMTP y el mensaje ahora es honesto. | `email.js` y rutas |
| 8 | **Folios duplicados → error 500 al enviar la solicitud**: el folio usa los últimos 4 dígitos de la matrícula (con cientos de alumnos habrá choques) y el año estaba fijo en 2026. | `routes/solicitudes.js` |
| 9 | **Hermanos con el mismo correo**: `alumnos.correo` es UNIQUE; al aprobar la 2.ª solicitud salía "Error interno" sin crear nada. Ahora da un mensaje claro (409). | `conflictos.js` |
| 10 | **Se podía aprobar una ruta sin precio** → recargas de $1 por viaje mientras la ficha muestra otro monto. Ahora aprobar exige precio > 0 y recargar en una ruta sin precio se frena con aviso. | `solicitudes.js`, `recargas.js` |
| 11 | **Contraseñas temporales con `Math.random()`** (no criptográfico, 8 caracteres). Ahora `crypto.randomInt`, 10 caracteres. | `passwords.js` |
| 12 | **Inyección de fórmulas en CSV**: un nombre como `=HYPERLINK(...)` capturado en el formulario público se ejecutaba al abrir el CSV exportado en Excel. | `csv.js` y 3 rutas |
| 13 | **JWT_SECRET vacío en producción** solo imprimía un aviso y luego todos los logins fallaban con error 500. Ahora el servidor no arranca sin él. | `config.js` |

## 🟡 Medios y bajos (CORREGIDOS)
- Sesión vencida: el frontend seguía mostrando pantallas con errores. Ahora una respuesta 401 cierra la sesión (`api.js` + contextos).
- Matrícula del alta manual quedaba en mayúsculas y no se encontraba al escribirla en minúsculas (`routes/alumnos.js`).
- Ruta de turno inexistente respondía "pase usado" por una violación de llave foránea; ahora 404.
- Cuerpo demasiado grande o JSON mal formado respondían 500; ahora 413 / 400 (`app.js`).
- Llaves RSA (`server/keys/*.pem`) estaban en el repositorio y **no se usan** (los QR se firman con `QR_SECRET`). Se eliminaron y se agregaron al `.gitignore`.

## 🆕 Cuentas de fábrica y altas por jefe de área
- **De fábrica solo 3 cuentas:** `andres` (Recaudación), `jefe.transportistas` y `jefe.desarrollo`. Ya no se crean cuentas de ventanilla ni de chofer de ejemplo.
- **Quién da de alta a quién (lo exige el servidor):** Andrés → cajeros de ventanilla; jefe de transportistas → choferes; jefe de Desarrollo Social → personal que aprueba solicitudes; Desarrollo Social → estudiantes (aprobando o *Alta manual*, que Recaudación ya no puede usar). Nadie más puede dar de alta, y nadie puede crear una cuenta de otro rol aunque lo mande en la petición.
- **Mi cuenta:** cada persona cambia su contraseña temporal (`POST /api/auth/cambiar-password`).
- **Reiniciar de fábrica:** variable `RESET_FABRICA` (una sola vez por valor, con copia previa) o `npm run reset-fabrica`.
- **Correo de aprobación verificado de punta a punta** con un SMTP local (`tests/correo.test.js`): solicitud → aprobación → un correo al estudiante con usuario, contraseña y enlace → con esos datos entra. También: el nombre capturado por el estudiante ya no puede meter HTML en el correo oficial, el correo trae versión en texto plano y botón de acceso, y la solicitud recibida ya no dice que revisa "Recaudación". Si el correo falla, la aprobación no se pierde: se muestran las credenciales, y existe **Reenviar usuario y contraseña** (contraseña nueva por correo).
- Nota: lo que NO puede probarse desde aquí es tu cuenta real de Gmail/Resend; se prueba una vez en Railway.

## 🆕 Tarifas y aprobación de rutas (Desarrollo Social)
- **Tarifas de las cajas como base:** `server/src/tarifas.json` trae las 2 tablas fotografiadas (13 comunidades cada una; fila = origen, columna = destino; `null` = la hoja trae "="). En la pantalla de aprobar, Desarrollo Social elige tabla, origen y destino y el precio se sugiere solo. Son **sugerencias**.
- **Visto bueno al precio:** el precio de cada ruta es obligatorio y explícito (ya no se hereda el de la ruta ni se pone $15 por omisión). La pantalla muestra un resumen ("el estudiante paga $X por viaje, 40%") y no deja aprobar sin marcar el visto bueno; cualquier cambio de ruta o precio lo desmarca. Cada aprobación queda registrada en `solicitud_precios_aprobados` (precio aprobado, precio anterior de la ruta, tarifa sugerida, quién).
- **1 o 2 rutas según lo que pidió el estudiante:** si pidió 1 trayecto solo se le puede asignar 1; si pidió 2 (de A a B y de B a C) se pueden asignar los dos tramos (o solo uno). El servidor lo exige, no solo la pantalla. El origen del tramo 2 se llena con el destino del tramo 1.
- La aprobación ahora es atómica: si falla (por ejemplo, correo repetido) no queda una ruta nueva ni un precio cambiado a medias.
- `npm run tarifas` (en `server`) imprime las tablas para compararlas con las hojas.

## ⚠️ PENDIENTES (decide antes del piloto)

### Decisión nueva: estudiantes con DOS rutas
La ventanilla cobra todos los viajes del estudiante al precio de su **primera** ruta (`recargas.js`: `ORDER BY orden LIMIT 1`), y el saldo es un solo contador de viajes. Si el tramo 1 cuesta $18 (paga $7) y el tramo 2 cuesta $13 (debería pagar $5), cada viaje del tramo 2 se descuenta igual del mismo saldo pagado a $7, pero al transportista se le calcula su 90% con el precio del tramo que se validó. *Opciones:* cobrar siempre al precio del tramo más caro; saldo separado por tramo; o fijar un precio único para el "viaje completo" de quien tiene trasbordo.

### Además: el precio vive en la ruta, no en el estudiante
Si Desarrollo Social aprueba a alguien con otro precio para una ruta que ya existe, **cambia para todos sus estudiantes** (queda anotado el precio anterior). Con las tarifas de las cajas esto es raro porque el precio lo define el par origen→destino, pero si quieres precios por estudiante hay que mover el precio a `alumno_rutas`.

### Alta prioridad
1. **Modo sin señal del chofer = confianza.** Sin internet el teléfono acepta el QR **sin verificar la firma**, la vigencia ni que sea de un solo uso (`Camionero.jsx → leerMatriculaSinVerificar`). Al sincronizar, el servidor rechaza los falsos (nunca se cobran, pero ya viajaron). Un pase falso, un pantallazo o un QR reusado pasan offline. *Opciones:* aceptar el riesgo para el piloto y revisar la cola de "fallidos" cada día; o limitar el uso sin señal a tramos conocidos; o firmar los pases con clave pública para verificar offline.
2. **Modo manual por matrícula.** El chofer puede cobrar un viaje escribiendo una matrícula, sin QR, y en la BD no queda marcado como manual. Cualquiera que sepa una matrícula podría gastar viajes si el chofer lo permite. *Sugerencia:* guardar una columna `via_manual` y revisarla en los reportes.
3. **Zona horaria.** SQLite usa hora UTC; México es UTC-6. Todo lo que dice "hoy" o "este mes" (`date('now')`, `date(creado_en)`, resumen del chofer, cortes, reportes) cambia de día a las **18:00 hora local**. Las recargas en ventanilla (9–15 h) no se ven afectadas; los viajes de la tarde-noche sí. ~22 consultas. *Solución:* `date(creado_en,'-6 hours')` o una función SQL central.
4. **Devoluciones sin control.** Cualquier cajero puede devolver cualquier monto hasta el saldo del alumno, sin autorización, y **los cortes no restan las devoluciones** (el efectivo no cuadra). *Sugerencia:* que solo el jefe pueda, y restar devoluciones en `cortes`/`reporte`.

### Media
5. `GET /api/solicitudes` trae la **foto en base64 de todas las solicitudes** en una sola respuesta: con cientos será lenta. Paginar o excluir la foto del listado.
6. Al aprobar, el precio de la ruta **cambia para todos los alumnos de esa ruta** y para los reportes (ahora queda registrado el precio anterior y quién lo cambió).
7. Tokens en `localStorage` y vigencia de 12 h; cambiar o restablecer una contraseña **no cierra las sesiones abiertas** de esa cuenta.
8. Sin cabeceras de seguridad (`helmet`) en el API.
9. `GET/POST /api/alumnos/:id/credencial` lo puede llamar cualquier alumno con el id de otro (impacto bajo: solo estado de credencial).
10. El límite de intentos vive en memoria (se reinicia con cada deploy) salvo que configures `REDIS_URL`.
11. El manifiesto de la ruta (nombres y matrículas) queda guardado en el teléfono del chofer.
12. La BD es un solo archivo SQLite en un solo servidor: hacer respaldos (`npm run backup`) a diario durante el piloto.
13. Cosmético: el historial de recargas del alumno no muestra el folio (la consulta no lo selecciona).

## Rutas del personal (cómo funciona ahora)
- Público: `/`, `/solicitud`, `/como-aplicar`, `/ayuda`, `/alumno/login`, `/recuperar`, avisos legales.
- Personal: `/<VITE_STAFF_PATH>` (lista) y `/<VITE_STAFF_PATH>/ventanilla | chofer | desarrollo-social | recaudacion | transportistas`.
- Los logins viejos (`/recarga/login`, `/camionero/login`, `/admin/login`…) ya no existen (404).
- Las pantallas del personal (`/recarga`, `/admin`, …) sin sesión se ven como **404** y no redirigen a ningún login.
- Un dispositivo donde ya entró personal recuerda su login para cuando venza la sesión.
- **Es discreción, no seguridad:** la ruta secreta viaja dentro del JavaScript del sitio, así que alguien con ganas puede encontrarla. La seguridad real es la contraseña + el límite de intentos + los permisos por rol en el servidor (todo eso está probado en el tester). Por eso conviene además contraseñas largas y cambiar la ruta si se filtra.
- `VITE_STAFF_PATH` es **obligatoria** al compilar para producción (10+ letras/números/guiones); si falta, `npm run build` se detiene con un mensaje.

## Cómo correr los tests
```
cd server
npm ci
npm test          # 81 pruebas, ~4 s, usa una BD temporal; no toca tus datos
```
