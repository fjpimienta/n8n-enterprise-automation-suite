# Guía de operación del sitio del hotel

Cómo publicar, comprobar y mantener <https://sanjose.hosting3m.com>. Cada bloque indica dónde se corre:

- **[laptop]**: terminal de tu computadora, con `gh` conectado a GitHub.
- **[servidor]**: terminal del servidor, como root. Los comandos `systemctl` y `journalctl` de esta guía no sirven en la laptop.

## Referencia rápida

| Necesito... | Ve a |
|---|---|
| Publicar un cambio | [Sección 1](#1-publicar-un-cambio) |
| Saber si ya se publicó | [Sección 2](#2-comprobar-la-publicación) |
| Regresar a la versión anterior | [Sección 3](#3-regresar-a-la-versión-anterior) |
| Cambiar tarifa, teléfono, textos o fotos | [Sección 4](#4-cambiar-el-contenido) |
| Atender una solicitud de reserva | [Sección 5](#5-atender-las-solicitudes-web) |
| Atender una falla | [Sección 6](#6-fallas-frecuentes) |

## 1. Publicar un cambio

**El merge a `main` publica solo.** Una tarea del servidor revisa `main` cada 5 minutos, respalda el sitio, lo compila y restaura
el respaldo si queda incompleto. El sitio puede quedar fuera de línea cerca de un minuto: publica a una hora tranquila.

Los cambios que solo tocan documentación (`.md`, `docs/`) o pruebas (`.spec.ts`) no vuelven a compilar el sitio.

**1. Integra el PR a `develop` [laptop].** Cambia `N` por el número del PR:

```bash
REPO=fjpimienta/n8n-enterprise-automation-suite
gh pr checks N -R $REPO --watch --required && gh pr merge N -R $REPO --merge
```

**2. Revisa qué más se va a publicar [laptop].** Un release lleva todo `develop`, incluidas las otras apps:

```bash
git fetch origin && git diff --stat origin/main origin/develop
```

Si aparecen archivos fuera de `hotel-website`, confirma que estén listos. Si dependen de la base de datos o de n8n, **no sigas**
hasta completar su runbook. Un cambio en archivos compartidos (`angular.json`, `package.json`, librerías) recompila también Hotel
ERP y Agro ERP.

**3. Crea el release [laptop]:**

```bash
gh pr create -R $REPO --base main --head develop --title "release(hotel-website): <what>" --body "Release of #N."
```

Si GitHub avisa que la rama no está al día, primero integra un PR de sincronización `main` → `develop`. Los comandos están en la
[guía de releases, sección 3.0](../../hosting3m-site/docs/deploy/README.md).

**4. Publica [laptop].** Espera un minuto para que arranquen los checks. **Este merge llega a producción:**

```bash
gh pr checks develop -R $REPO --watch --required && gh pr merge develop -R $REPO --merge
```

Si `gh` pregunta si quieres borrar la rama `develop`, responde **No**.

**5.** Espera unos 10 minutos y [comprueba la publicación](#2-comprobar-la-publicación).

### Memoria del build

El sitio se compila en el servidor, que tiene 3.8 GB de RAM compartidos con n8n y la base de datos. El build usa unos **1.7 GB**.
Mídelo antes de integrar cualquier dependencia nueva, porque un build demasiado grande tira todos los sitios.

**[laptop]** con Linux, desde `hosting3m-workspace/`. Si falta el comando, instala el paquete `time`:

```bash
/usr/bin/time -v npx ng build hotel-website --configuration production 2>&1 | grep "Maximum resident"
```

El valor sale en kB y corresponde al proceso más grande, así que úsalo para comparar `develop` contra tu rama. Si sube de forma
clara, no publiques.

Antes de publicar un cambio de dependencias, revisa la memoria libre con `free -m` **[servidor]**: la columna `available` debe
tener al menos 1800.

## 2. Comprobar la publicación

**¿Ya está la versión nueva? [laptop]** Busca un texto que solo exista en ella:

```bash
curl -s "https://sanjose.hosting3m.com/?v=$(date +%s)" | grep -c "Consultar Disponibilidad"
```

`1` o más significa que ya está. Si después de 15 minutos sigue en `0`, revisa la [sección 6](#6-fallas-frecuentes).

**Revisión en el celular**, después de cada publicación:

- [ ] La portada, las fotos y los íconos se ven.
- [ ] «¿A qué hora llegas?» cambia la luz del mural y la nota del horario.
- [ ] «¿Cuántos vienen?» cambia la habitación y el precio.
- [ ] «Cómo llegar» abre el hotel en Google Maps.
- [ ] «Consultar Disponibilidad» muestra las habitaciones libres. No envíes la solicitud: guardaría una reserva real.
- [ ] «Preguntar por WhatsApp» abre el chat del hotel con el mensaje escrito.
- [ ] El enlace del teléfono marca al hotel.
- [ ] El chat no aparece: está oculto hasta que se sustituya ([pendiente 1](../README.md#pendientes)).

**Calidad**, después de cambios de diseño, fotos o dependencias, en
[PageSpeed Insights](https://pagespeed.web.dev/analysis?url=https%3A%2F%2Fsanjose.hosting3m.com&form_factor=mobile):

| Métrica móvil | Meta | Última medición |
|---|---|---|
| LCP | Menos de 1.2 s | 0.8 s en producción (2026-12-24) |
| Rendimiento | — | 96 en producción (2026-12-24) |
| Accesibilidad | 100 | 100 en producción (2026-12-24) |
| SEO | 100 | 100 en local (2026-12-24); falta medir producción |
| CLS | 0.1 o menos | 0.113 en producción (2026-12-24), pendiente |

El LCP que se compara con la meta está en el cuadro **Métricas**, no en el desglose de tiempos.

**Vista previa al compartir:** si WhatsApp o Facebook muestran la foto o el texto anterior, vuelve a extraer la página en el
[depurador de Facebook](https://developers.facebook.com/tools/debug/). El aviso de `fb:app_id` no impide compartir.

## 3. Regresar a la versión anterior

1. **Pausa la publicación automática [servidor]**, para que no vuelva a publicar la versión con falla:

   ```bash
   systemctl disable --now hosting3m-panel-deploy.timer
   ```

2. **Restaura el respaldo** con los comandos de [ROLLBACK.md](../../../../docs/ops/panel_autodeploy/ROLLBACK.md), usando el
   dominio `sanjose.hosting3m.com`. Restaurar no compila, así que también funciona con poca memoria.
3. **Comprueba el sitio** con la [sección 2](#2-comprobar-la-publicación).
4. **Revierte el cambio** con un PR a `develop` y un release a `main`.
5. **Reactiva la publicación [servidor]**, solo cuando `main` ya tenga la corrección:

   ```bash
   systemctl enable --now hosting3m-panel-deploy.timer
   ```

## 4. Cambiar el contenido

Todo el contenido está en el código: cada cambio requiere PR y release. Las rutas son relativas a `projects/hotel-website/`.

| Dato | Dónde se cambia |
|---|---|
| Apagar la reserva en línea | `bookingEnabled = false` en `src/app/app.ts` |
| Tarifa por tipo ($500, $600, $700 y $900, impuestos incluidos) | [Dos lugares, en orden](#cambiar-una-tarifa) |
| Tarifa base «desde $500 MXN» | `src/index.html` (`description`, `og:description` y `priceRange`) |
| Total de 18 habitaciones | `services` en `src/app/app.ts` y `src/index.html` (dos descripciones) |
| Teléfono y WhatsApp | `PHONE` en `src/app/app.ts`, `src/app/app.html` (enlaces `tel:` y textos), `src/index.html` (`telephone`) y `src/app/app.spec.ts` |
| Mensaje inicial de WhatsApp | `askForRoomUrl` en `src/app/app.ts` |
| Enlace de Google Maps | `directionsUrl` en `src/app/app.ts` y `hasMap` en `src/index.html` |
| Horarios, estacionamiento, factura y demás servicios | `services` en `src/app/app.ts`; los horarios, en `src/app/app.html`, `CHECKIN_HOUR` en `src/app/app.ts` y `src/index.html` |
| Nombre, logo y color del chat (oculto) | `src/app/app.config.ts` |
| Cargo por persona extra ($100, `EXTRA_PERSON`) y personas incluidas por tipo (`baseGuests`) | `src/app/app.ts`, el nodo `Upsert Guest & Book` de n8n **y** `src/availability_reply.js` del agente telefónico |
| Fotos | `public/images/`; tamaños en [ARCHITECTURE.md, sección 6](../ARCHITECTURE.md#fotos) |

Antes de publicar un dato nuevo, confirma que cumple las [reglas de contenido](REGLAS-DE-NEGOCIO.md#4-qué-se-puede-publicar). Teléfono, horarios, servicios y total
de habitaciones también están en el [agente telefónico](REGLAS-DE-NEGOCIO.md#5-datos-que-se-repiten-en-otras-partes).

Para no dejar un dato viejo, busca el valor anterior antes de abrir el PR. Por ejemplo, desde `projects/hotel-website/`:

```bash
grep -rnF -e "52993" -e "109 2457" src
```

**Al cambiar una foto,** genera de nuevo todas sus versiones con las mismas medidas y un peso parecido, y dale al archivo un
**nombre nuevo**: con el mismo nombre, el navegador o Cloudflare podrían seguir mostrando la anterior. Actualiza ese nombre en
`src/app/app.html` (página) o `src/index.html` (compartir).

Si el contenido cambia de forma importante, actualiza `lastmod` en `public/sitemap.xml`.

### Cambiar una tarifa

La tarifa está en dos lugares y Hotel ERP **no tiene pantalla para cambiarla**: solo la muestra.

1. **Base de datos:** `hotel_rooms.price_night`, en **todas** las habitaciones del tipo. Pide un runbook con respaldo, verificación y rollback; no lo hagas
   con SQL suelto.
2. **Sitio:** `ROOM_TYPES` en `src/app/app.ts` y, si cambia la más barata o la más cara, `src/index.html`. Publica justo después del paso 1: entre uno y
   otro, la página y la reserva muestran precios distintos.
3. **Comprueba [laptop].** Solo lectura: consulta la disponibilidad de mañana, que no guarda nada.

   ```bash
   curl -s -X POST https://n8n.hosting3m.com/webhook/public/availability -H 'Content-Type: application/json' \
     -d "{\"checkin\":\"$(date -d tomorrow +%F)\",\"checkout\":\"$(date -d '2 days' +%F)\"}" | python3 -m json.tool
   ```

   `price` debe ser igual a la tarifa de la página. Un tipo sin habitaciones libres no aparece: prueba con otra fecha.

## 5. Atender las solicitudes web

Una solicitud **no aparta la habitación y no se cancela sola** ([reglas](REGLAS-DE-NEGOCIO.md#3-reserva-en-línea)).

1. El hotel recibe un correo «Reserva web #folio». Revisa también el correo no deseado.
2. En Hotel ERP, el **Panel** avisa cuántas siguen sin atender. Al tocar el aviso se abren en **Reservas**.
3. Contacta al huésped por WhatsApp desde la reserva. Si el aviso dice que su correo no salió, mándale los datos de pago.
4. Antes de aceptar un pago, revisa que la habitación siga libre: otra persona pudo pedirla.
5. Registra el pago con **Abonar**: eso la aparta. Si no se concreta, cancélala.

Los pasos en pantalla están en la [guía de Hotel ERP](../../hotel-erp/docs/GUIA-OPERACION.md).

**Revisar el estado general [servidor].** Solo lectura; imprime conteos, sin datos de huéspedes:

```bash
docker exec -i n8n-enterprise-db sh -c 'psql -X -U "$POSTGRES_USER" -d hosting3m_db' <<'SQL'
BEGIN TRANSACTION READ ONLY;
SELECT status, count(*) AS solicitudes,
       count(*) FILTER (WHERE COALESCE(total_amount, 0) = 0) AS sin_importe,
       max(created_at)::date AS ultima
FROM hotel_bookings WHERE id_company = 1 AND notes LIKE 'Web Lead:%'
GROUP BY status ORDER BY status;
SELECT type, count(*) AS habitaciones, min(price_night) AS tarifa_min, max(price_night) AS tarifa_max
FROM hotel_rooms WHERE id_company = 1 GROUP BY type ORDER BY tarifa_min;
ROLLBACK;
SQL
```

- `sin_importe` debe ser 0 en las solicitudes posteriores al 2026-12-26; las anteriores se guardaban sin total.
- `tarifa_min` y `tarifa_max` deben ser iguales en cada tipo y coincidir con las [tarifas del sitio](REGLAS-DE-NEGOCIO.md#2-tarifas).

## 6. Fallas frecuentes

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| `curl` da `0` a los pocos minutos | La tarea aún no corre o sigue compilando | Espera hasta 15 minutos y repite |
| Sigue en `0` después de 15 minutos | La publicación falló o está pausada | Revisa el registro (abajo) |
| «No pudimos consultar la disponibilidad» en todas las fechas | n8n no responde, o el workflow de reservas quedó sin publicar | Corre la consulta de [Cambiar una tarifa](#cambiar-una-tarifa), paso 3. Si no responde o da 404, abre `v4/Public Booking Engine (B2C)` en n8n y revisa que esté publicado. Mientras, WhatsApp sigue funcionando |
| Llegan solicitudes pero no el aviso por correo | El buzón del hotel rebota o cambió | Revisa la ejecución en n8n y `notify_email` en `Site Config`; las solicitudes están en Hotel ERP |
| La página muestra textos anteriores | Caché del navegador | Recarga con Ctrl+Shift+R |
| Todos los sitios responden 522 o el servidor no contesta | Servidor sin memoria o sin red | [Servidor sin memoria](#servidor-sin-memoria) |
| `Unit hosting3m-panel-deploy.service not found` | Corriste el comando en la laptop | Córrelo en el servidor |
| `Could not resolve host: github.com` en el registro | El servidor no pudo consultar GitHub | Se reintenta solo en 5 minutos |
| `No commits between main and develop` | El release ya estaba integrado | Nada: no queda nada por publicar |
| Error de Tailwind o PostCSS en el build | Cambio en `.postcssrc.json` o `src/styles.css` | Compáralos con [ARCHITECTURE.md, sección 6](../ARCHITECTURE.md#tailwind) |
| Los botones salen sin color | Se quitó `static` de `@theme` en `src/styles.css` | Regrésalo |

### Leer el registro **[servidor]**

Solo lectura:

```bash
systemctl is-enabled hosting3m-panel-deploy.timer
journalctl -u hosting3m-panel-deploy.service -n 15 --no-pager -o cat | cut -c1-150
free -m
```

- `published <commit>`: se publicó.
- `no changes for hotel-website`: el release no tenía cambios que publicar en este sitio.
- `FAILED; not attempted again until main changes`: el build falló y no se repetirá con el mismo commit. Lo normal es publicar una
  corrección. Para reintentar el mismo commit, sigue la
  [guía de la publicación automática](../../../../docs/ops/panel_autodeploy/README.md).
- `disabled` en el primer comando: la publicación automática está pausada.

### Servidor sin memoria

Pasó el 2026-12-24 ([registro](changes/2026-12-24_mejoras-del-sitio.md#incidente-servidor-sin-memoria)).

1. Entra por SSH. Si no responde, usa la consola web del proveedor del servidor.
2. **Primero pausa la publicación**, para que no lance otro build:

   ```bash
   systemctl disable --now hosting3m-panel-deploy.timer
   ```

3. Revisa el estado:

   ```bash
   uptime; free -m
   docker ps -a --format '{{.Names}} {{.Status}}'
   ```

4. Si la memoria ya se liberó y los contenedores dicen `Up`, no reinicies. Si el servidor no responde, reinícialo desde el panel
   del proveedor con la opción **normal**; la forzada puede cortar a la base de datos a media escritura.
5. Después de un reinicio, n8n puede dar 502 durante unos minutos mientras arranca.
6. Comprueba los sitios **[laptop]**:

   ```bash
   for d in sanjose hotelerp agroerp n8n; do echo "$d $(curl -sm 15 -o /dev/null -w '%{http_code}' https://$d.hosting3m.com)"; done
   ```

7. **No reactives la publicación mientras `main` tenga el build pesado.** Publica antes la corrección.

## 7. Seguridad

- El repositorio es público: no escribas secretos, datos de huéspedes, datos bancarios ni rutas o usuarios del servidor.
- Antes de pegar registros de n8n en un chat o PR, revisa que no traigan tokens ni contraseñas.
- No pruebes contra producción: usa los valores ficticios de la [instalación local](../README.md#instalación-local).
