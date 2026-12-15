# Pruebas que debes hacer tú antes del piloto

Marca cada una. Usa **celulares reales** (al menos un Android con Chrome y un iPhone si hay) y **datos de prueba**, no de alumnos reales.

## 0. Preparación (una sola vez)
- [ ] Backend en Railway con **Volumen** en `/data` y `DB_PATH=/data/beca_transporte.db`.
- [ ] Variables: `NODE_ENV=production`, `JWT_SECRET`, `QR_SECRET`, `CORS_ORIGINS`, `BOOTSTRAP_PASSWORD`, `SMTP_*`.
- [ ] En Vercel: `VITE_API_URL` y `VITE_STAFF_PATH` (ruta secreta larga). Redeploy.
- [ ] **Reinicia el backend 2 veces y confirma que los datos siguen ahí** (esto prueba el volumen y que ya no se borra la base).
- [ ] Pon `APP_URL` (tu dirección de Vercel) en Railway: es el enlace de los correos.
- [ ] **Reinicio de fábrica** (ver `server/RAILWAY.md`, sección 5): variable `RESET_FABRICA`, redeploy, y quítala. Deben quedar solo `andres`, `jefe.transportistas` y `jefe.desarrollo`.
- [ ] Cada jefe entra por la ruta secreta y **cambia su contraseña** en *Mi cuenta*; luego quita `BOOTSTRAP_PASSWORD`.
- [ ] **Andrés** (Recaudación → Personal) da de alta a los cajeros; el **jefe de transportistas** a los choferes; el **jefe de Desarrollo Social** a quienes aprueban solicitudes. Cada persona entra y cambia su contraseña temporal en *Mi cuenta*.
- [ ] Un cajero o chofer NO ve el botón *Personal* y no puede dar de alta a nadie.
- [ ] Fija el **precio de las 19 rutas** (Admin → Rutas).
- [ ] Corre `npm test` en tu compu: debe decir `pass 81`.
- [ ] Haz un respaldo (`npm run backup`) y confirma que lo puedes descargar.

## 1. Rutas ocultas (desde un celular sin sesión)
- [ ] `/recarga/login`, `/camionero/login`, `/admin/login`, `/recaudacion/login` → muestran 404.
- [ ] `/recarga`, `/camionero`, `/admin` sin sesión → 404 (no te manda a ningún login).
- [ ] `/acceso` → te lleva al login de estudiantes.
- [ ] El menú ☰ y el pie de página NO muestran nada del personal.
- [ ] Con la ruta secreta se ven los 5 logins y cada uno funciona.
- [ ] Busca tu sitio en Google/Bing: no debe aparecer ningún login del personal.

## 2. Estudiante: solicitud → correo → pase
- [ ] Llena la solicitud completa desde el celular (con 5 PDF reales de ~1 MB y foto). ¿Tarda? ¿Se queda trabado con mala señal?
- [ ] Mándala con datos inválidos (sin correo, CURP corta…): los errores se entienden.
- [ ] Envía 2 solicitudes con matrículas que terminan igual (…1045). Ambas reciben folio.
- [ ] Envía 2 solicitudes con el **mismo correo** y aprueba las dos: la 2.ª da un mensaje claro.
- [ ] **Prueba real del correo** (lo único que no se puede probar desde mi lado): configura `SMTP_*` y `APP_URL` en Railway, envía una solicitud con un correo tuyo y apruébala. Debe llegar un correo con el usuario, la contraseña temporal y el botón *Entrar a mi cuenta*; entra con esos datos. Revisa también spam.
- [ ] Si el correo NO llega: en Desarrollo Social → Alumnos → *Gestionar pase* → **Reenviar usuario y contraseña**. Si el servidor de correo falla, la pantalla muestra los datos para dárselos en persona.
- [ ] Desarrollo Social da de alta a un estudiante con *Alta manual* (Recaudación y ventanilla NO ven ese botón).
- [ ] **Pedir corrección** y **Rechazar** → llegan sus correos.
- [ ] Entra como alumno con la contraseña recibida; abre "Recuperar contraseña" y cambia la contraseña con el enlace del correo (el enlace sirve una sola vez).
- [ ] **Instala la app** (Chrome → ⋮ → Instalar aplicación; iPhone: Compartir → Añadir a pantalla de inicio) y ábrela desde el ícono.

### 2.1 Tarifas y aprobación de rutas (Desarrollo Social)
- [ ] `npm run tarifas` (en `server`) y **compara las dos tablas con las hojas originales de las cajas**; las lecturas salieron de fotos y pueden tener errores. Corrige `server/src/tarifas.json` si algo no coincide. Revisa también la lista de pares donde la tarifa cambia según el sentido.
- [ ] Solicitud con **1 trayecto**: al aprobar solo ofrece 1 ruta y no deja agregar otra.
- [ ] Solicitud con **2 trayectos** (A→B y B→C): ofrece Tramo 1 y Tramo 2; el origen del tramo 2 se llena con el destino del tramo 1.
- [ ] Elegir origen y destino: aparece la tarifa publicada y el precio se llena solo. Cambia el precio: avisa que es distinto a la tarifa.
- [ ] Un tramo con "=" en la hoja (ej. Temazcal → Piedras Chinas): avisa que no hay tarifa directa y obliga a capturar el precio.
- [ ] No deja aprobar sin precio ni sin marcar el visto bueno; al cambiar un precio hay que volver a marcarlo.
- [ ] Alumno aprobado: en ventanilla la recarga cobra el 40% del precio aprobado.
- [ ] Alumno con 2 rutas de precios distintos: revisa qué se cobra y decide la regla (ver REVISION.md).

### 2.2 Video de instalación (primera visita)
- [ ] En un celular que nunca ha abierto el sitio (o en ventana de incógnito): primero el aviso legal y **después** sale el video "Instala la app en tu celular".
- [ ] Cierra y vuelve a abrir el sitio: **no** debe salir de nuevo.
- [ ] Prueba "Activar sonido", pantalla completa y el botón "Entendido" en Android (Chrome) y en iPhone (Safari).
- [ ] Con datos móviles: el video debe arrancar en pocos segundos (pesa 1.3 MB).
- [ ] "Cómo instalar la app" (inicio) y "Ver el video…" (Cómo aplicar) lo vuelven a abrir.

### 2.3 Tutorial obligatorio del chofer
- [ ] Da de alta a un chofer de prueba e inicia sesión en un celular real: debe salir el tutorial, sin poder cerrarlo, adelantarlo ni continuar antes de que termine (1 minuto).
- [ ] Prueba con volumen alto y bajo: los textos del video deben alcanzar para entenderlo sin sonido.
- [ ] Al terminar, "Entendido, continuar" lleva a «¿Qué quieres hacer?». Cierra sesión y vuelve a entrar: ya no debe salir.
- [ ] Con datos móviles el video debe cargar en pocos segundos (2.7 MB).
- [ ] «Ver tutorial» en el inicio del chofer lo abre otra vez y ese sí se puede cerrar.

### 2.4 Tutorial obligatorio de ventanilla
- [ ] Da de alta a una persona de ventanilla de prueba (con la cuenta de Andrés) e inicia sesión en un celular real: debe salir el tutorial sin poder cerrarlo ni adelantarlo, y solo continuar al terminar.
- [ ] Al terminar entra a «Recarga de viajes». Cierra sesión y vuelve a entrar: ya no debe salir.
- [ ] «Ver tutorial» (junto a «Hoy · Busca por nombre…») lo abre otra vez y ese sí se puede cerrar.

## 3. Ventanilla (dinero)
- [ ] Buscar alumno por nombre, por matrícula y con QR.
- [ ] Recargar con un boleto de $15: cobra **$6 por viaje** (40%). Recarga 5 viajes = $30.
- [ ] Recargar por monto ($20 → 3 viajes, cobra $18).
- [ ] Intentar $3, 0, negativos y texto → rechaza. Intentar más de $500 → rechaza.
- [ ] **Doble clic rápido** en "Cobrar": ¿se acredita una sola vez? (importante).
- [ ] Devolución: confirma que descuenta viajes; revisa el **corte del día** contra el efectivo real (hoy NO resta devoluciones).
- [ ] Recargar a un alumno dado de baja → debe rechazar.

## 4. Chofer (lo más delicado)
- [ ] Con internet: escanea un pase → ✅ y baja 1 viaje. Escanea **el mismo QR** → "pase usado".
- [ ] Un pase **nuevo** del mismo alumno a los 5 min → "espera 30 minutos" (no cobra).
- [ ] Ruta equivocada, sin saldo, alumno dado de baja → mensaje correcto cada uno.
- [ ] Captura manual por matrícula (en minúsculas y mayúsculas) funciona.
- [ ] **Sin señal** (modo avión): abre el turno ya descargado, escanea 3 pases, vuelve a conectar → se sincronizan solos; el saldo de cada alumno baja lo correcto; nada queda en "fallidos".
- [ ] Ida y vuelta sin señal (dos escaneos del mismo alumno separados por varias horas) → los dos se cobran al sincronizar.
- [ ] Cierra sesión del chofer y confirma que el teléfono ya no muestra la lista de alumnos.
- [ ] Prueba con la cámara real en el camión (luz, vibración, brillo de pantalla del alumno).

## 5. Permisos y bajas
- [ ] Un cajero NO ve las pantallas de Desarrollo Social ni de Choferes (404/403).
- [ ] Un alumno NO puede abrir ninguna ruta del personal.
- [ ] **Desactiva** a un empleado con sesión abierta en otro celular: en su siguiente toque debe sacarlo.
- [ ] **Da de baja** a un alumno con la app abierta: debe cerrarse su sesión y su pase deja de validar.
- [ ] Restablece la contraseña de un empleado: la anterior ya no sirve.
- [ ] 11 contraseñas incorrectas seguidas → bloqueo temporal. (Pruébalo con una cuenta de prueba, no la tuya.)

## 6. Reportes y exportaciones
- [ ] Reporte de recargas, cortes y base de alumnos exportan; ábrelos en Excel.
- [ ] Crea un alumno de prueba llamado `=1+1` y exporta: en Excel debe verse el texto `'=1+1`, no un 2.
- [ ] Revisa que los totales de un día completo cuadren (recargas, viajes, 90% del transportista).
- [ ] **Cruza de las 18:00**: haz validaciones después de las 6 pm y mira si aparecen en el día correcto (limitación conocida de zona horaria).

## 7. Carga y resistencia
- [ ] 30 solicitudes seguidas desde la misma red (el límite es 5 por hora por IP: ojo si varios estudiantes están en la misma Wi-Fi de la escuela; considera subirlo).
- [ ] Abre la lista de solicitudes de Desarrollo Social con 100+ registros: ¿carga en tiempo razonable?
- [ ] Reinicia el backend a mitad del día: nadie pierde datos ni sesión.
- [ ] Corta el internet del celular del chofer a media pantalla y vuelve: sin pantallas en blanco.

## Criterio para abrir el piloto
Todo lo de las secciones 0–5 en verde, `npm test` en 81/81, y una decisión por escrito sobre los pendientes 1–4 de `REVISION.md`.
