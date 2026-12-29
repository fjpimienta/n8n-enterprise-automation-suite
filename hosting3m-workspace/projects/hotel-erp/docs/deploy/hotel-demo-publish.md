# Publicación de la demo del Hotel ERP (artefacto git para el panel de hosting)

> **Nada de esto depende de la base de datos ni de n8n.** Sin migraciones, workflows, cambios del gateway ni variables
> de entorno. La demo es un sitio estático con datos sintéticos y sin backend. Marcadores usados abajo: `<DEMO_HOST>`
> (el subdominio de la demo) y `<DEMO_DOCROOT>` (su raíz de documentos en el panel).

> **Situación actual (2026-12-29):** el subdominio de la demo se eliminó del panel el 2026-12-19
> ([registro](../../../hosting3m-site/docs/deploy/README.md)). CI sigue construyendo la rama `deploy/demo` en cada release, pero ningún sitio la muestra. Para
> publicarla otra vez, sigue la sección 2. Lo que sigue describe la publicación del 2026-11-28. TODO(verify): si el dueño quiere volver a tener la demo en línea.

Estado al 2026-11-28: **publicada** ( reportado y revisado por el dueño; el subdominio no se nombra aquí). El workflow,
los scripts de empaquetado y los archivos de reglas están en el repositorio (PR #1181 y #1183); la primera ejecución
exitosa llegó con el release #1184, y el panel sirve la demo descargando a mano la rama `deploy/demo`. Cada afirmación
está marcada como *verificada* (leída, ejecutada u observada) o *no verificada*.

## 1. Cómo funciona

```
push a main (rutas: hotel-erp, librerías compartidas, tools/demo-artifact, manifiestos del workspace; se excluyen los
Markdown y las carpetas docs/ y database/ del hotel-erp para que un release solo de documentación no lo vuelva a correr:
comportamiento buscado, no verificado hasta un push a main)
  -> .github/workflows/hotel-demo-artifact.yml
       job build (contents: read):    pruebas de herramientas -> npm ci -> ng build hotel-erp --configuration demo -> package-demo.sh -> upload
       job publish (contents: write): verifica SHA256SUMS -> commit huérfano -> force-push a la rama deploy/demo
  -> el dueño descarga deploy/demo a mano en el panel (Git, modo manual) dentro de <DEMO_DOCROOT>
```

- Mismo modelo de disparo que el artefacto de `hosting3m-site`: solo pushes a `main`, nunca pull requests, forks ni
  disparo manual; solo el token por defecto; acciones fijadas por SHA. La única rama que puede escribir es
  `deploy/demo` (lista permitida en el paso de publicación).
- La configuración `demo` cambia el archivo de entorno y la variante de interfaz next: un interceptor de datos falsos
  responde cada petición. *Verificado* (lectura de `angular.json`, `environment.demo.ts`, `ui-variant.next.ts`;
  compilación y sesión en navegador, sección 5).
- **Marca de la demo (producto "Hotel ERP", hotel ficticio "Hotel Aurora", ciudad "Ciudad Demo").** Una sola fuente,
  `projects/hotel-erp/src/app/brand/brand.demo.ts`, que leen a través de `BRAND` los menús, el login, los títulos, el
  chat y los encabezados de PDF; la compilación de producción lee `brand.ts`. Las instrucciones de pago del PDF salen de
  la clave `paymentInstructions` del archivo de entorno ([`environment.md`](environment.md)); el de la demo lleva la
  línea neutral. El mismo mecanismo de `fileReplacements` cambia la línea de cierre de la librería de PDF
  (`pdf-closing-message.ts`). La demo tiene además su propio `index.html` (`src/index.demo.html`) y su carpeta de
  recursos, `projects/hotel-erp/public-demo/` (manifest, favicon, iconos, logo y logotipo SVG); la carpeta `public/` de
  producción se copia sin sus imágenes ni su manifest. Para cambiar el nombre o los colores de la demo, edita solo esos
  archivos. *Verificado* (compilaciones demo y producción comparadas; producción conserva su identidad).
- `tools/demo-artifact/package-demo.sh` trabaja sobre una **copia** de la compilación: no modifica la compilación de
  producción ni el código.

Qué hace el empaquetado y por qué:

| Paso | Motivo |
|---|---|
| Borra todos los `*.map` y los comentarios `sourceMappingURL` | La configuración `demo` genera source maps (unos 5 MB) que incluyen el código fuente. `angular.json` no se cambia a propósito. |
| Reemplaza `sw.js` por un interruptor de apagado | El `sw.js` real guarda en caché `.js/.css/.png/.woff2` primero, y los archivos de la demo no llevan hash (`outputHashing: none`): los visitantes se quedarían con una demo vieja para siempre. El interruptor solo borra cachés y se desregistra; nunca navega ni recarga la página (la app registra `/sw.js` en cada carga, así que recargar provocaría un ciclo). |
| Agrega `robots.txt`, una meta etiqueta robots y `.htaccess` | noindex, encabezados de seguridad y respaldo para la app de una sola página |
| Corre `leak-check.sh` | Detiene el job si el artefacto contiene un host fuera de la lista permitida, una ruta de webhook, un nombre de n8n, un JWT/bearer/clave, una dirección IPv4, un correo que no sea marcador o cualquier source map o archivo de entorno; **un término de identidad del hotel real** (`leak-denied-terms.txt`, sin distinguir mayúsculas, en todo archivo de texto, incluidos SVG, y en todo nombre de archivo y carpeta); o un identificador **por su forma**: una palabra con forma de RFC, un número de 18 dígitos, un número de 10 a 16 dígitos aislado en el texto (las constantes de terceros están en `leak-allowed-numbers.txt`) o una etiqueta bancaria seguida de un número largo. Un hallazgo por forma imprime archivo, línea y longitud, nunca el valor. |
| Escribe `BUILD_INFO` y `SHA256SUMS` | Mismo formato que el artefacto del sitio (`config=demo`) |

Archivos: `hosting3m-workspace/tools/demo-artifact/` (`package-demo.sh`, `leak-check.sh`, `leak-allowed-hosts.txt`,
`leak-allowed-emails.sha256`, `leak-denied-terms.txt`, `leak-allowed-numbers.txt`, `sw-kill-switch.js`, `htaccess`,
`nginx.conf.snippet`, `robots.txt`) y la prueba `tests/deploy/test_deploy_demo.sh`.

## 2. Configuración inicial por el dueño (panel, a mano)

1. Crea el subdominio `<DEMO_HOST>` con **su propia raíz de documentos** `<DEMO_DOCROOT>` (la app usa
   `<base href="/">` y rutas absolutas; no puede vivir en una subcarpeta).
2. En el panel: **Git > Add remote repository**. URL: la **URL HTTPS pública** de este repositorio. **No hacen falta
   credenciales.**
   - **Deja VACÍOS los campos de usuario y contraseña HTTP del repositorio.** El navegador puede rellenarlos con el
     login del panel; no lo apliques. Si alguna vez se guardó ahí el login del panel, cambia esa contraseña.
3. Rama: `deploy/demo`. **Modo de despliegue: Manual.** **Acciones adicionales de despliegue: ninguna.**
4. Dos rutas distintas (este es el paso que falló la primera vez):
   - **Ruta del repositorio** (donde el panel guarda su clon): **fuera** de la raíz de documentos.
   - **Ruta del servidor / de despliegue** (donde se publican los archivos): **`<DEMO_DOCROOT>`**, el `httpdocs` del
     subdominio. **No** dejes aquí la carpeta del repositorio: el sitio quedaría vacío (ver Solución de problemas).
5. Confirma que no hay opción de despliegue automático activada. La **URL del webhook del repositorio dispara un
   despliegue**: nunca la pegues en un chat, ticket o archivo, ni compartas una captura que la muestre.
6. **No** reutilices la entrada de repositorio ni la raíz de documentos del sitio de producción.

Como el panel escribe directo en la raíz de documentos (no hay script de copia propiedad de root, como en el sitio),
puede dejar metadatos de git junto al sitio: los archivos de reglas niegan archivos ocultos y `.git`, y la sección 4 lo
comprueba. *Verificado* (dueño, release #1186): el panel acepta una rama huérfana reescrita (sin avance rápido): "Pull
now" trajo el commit nuevo y "Deploy now" lo publicó. Si una versión futura del panel lo rechaza o deja archivos
viejos, vacía la carpeta, crea otra vez la entrada del repositorio y vuelve a descargar. *No verificado:* si hace falta
la carpeta opcional que deja el repositorio git (el dueño la renombró y un nuevo despliegue siguió funcionando).

## 3. Release

1. Merge a `main`. Abre la ejecución del workflow: los dos jobs en verde; el log imprime `BUILD_INFO`.
   `git ls-remote origin deploy/demo` muestra el commit nuevo.
2. Panel, Git, repositorio de la demo: pulsa **Pull now** (trae el commit nuevo al clon del panel) y luego **Deploy
   now** (copia los archivos a `<DEMO_DOCROOT>`). En modo manual son dos botones y se necesitan los dos, en ese orden.
3. Compara `/BUILD_INFO` con `main` y corre las verificaciones de la sección 4.

Si falla la revisión de fugas, la ejecución se detiene antes de subir nada y `deploy/demo` conserva el release
anterior.

## 4. Verificaciones después de publicar (también deciden entre Apache y nginx)

El servidor web delante de `<DEMO_HOST>` **no está verificado** (Apache detrás de nginx, o solo nginx). Córrelas desde
una laptop (no hacen falta credenciales):

```sh
curl -sI https://<DEMO_HOST>/                         # 200; x-robots-tag, content-security-policy, x-frame-options: DENY, cache-control: no-cache
curl -sI https://<DEMO_HOST>/dashboard/reservas       # 200 (respaldo de app de una página, no 404)
curl -sI https://<DEMO_HOST>/main.js.map              # hoy: 200 con content-type text/html (la página de respaldo), nunca un map (pendiente conocido: debería ser 404)
curl -sI https://<DEMO_HOST>/.git/config              # 403 (404 también está bien; nunca 200)
curl -sI https://<DEMO_HOST>/.htaccess                # 403 (404 también está bien; nunca 200)
curl -sI https://<DEMO_HOST>/assets/                  # 403 o 404, nunca un listado
curl -sI https://<DEMO_HOST>/assets/images/icon-192x192.png | grep -i cache-control   # public, max-age=86400
curl -s  https://<DEMO_HOST>/BUILD_INFO               # source_commit y config=demo del release esperado
curl -s  https://<DEMO_HOST>/robots.txt               # el artefacto trae Disallow: /, pero un CDN puede servir el suyo: no dependas de este archivo (ver sección 8)
```

- **Todo lo anterior sale como se espera:** Apache lee el `.htaccess`; listo. *Verificado* en la demo publicada
  (sección 5): el origen es Apache y aplica el `.htaccess` del repositorio.
- **El enlace profundo da 404, faltan los encabezados o se sirve `/.htaccess`:** el `.htaccess` no se aplica (solo
  nginx, o `AllowOverride` apagado). Pega `nginx.conf.snippet` en *Additional nginx directives* del subdominio y repite
  las verificaciones. No uses los dos a la vez con encabezados en conflicto.
- En un navegador: carga el login; entra con cualquier usuario y contraseña (el simulador acepta todo; los usuarios
  `editor`/`viewer` cambian el rol); `/dashboard/limpieza` y `/dashboard/mantenimiento` cargan después de una recarga
  forzada; la consola no muestra violaciones de Content-Security-Policy; y DevTools > Application no muestra service
  worker ni caché para el origen.
- Para comparar la raíz de documentos con el manifiesto (shell del servidor):
  `cd <DEMO_DOCROOT> && sha256sum -c --quiet SHA256SUMS` (la carpeta `.git` del panel no está listada; es normal que
  exista).

## 5. Qué se verificó (en local y en la demo publicada, 2026-11-28)

*Verificado* con un servidor estático local que aplica los encabezados leídos del `.htaccess` del repositorio y un
Chromium sin interfaz:
- Un visitante con la demo vieja (`sw.js` real registrado, caché `hotel-pwa-v2` con 4 entradas) carga el artefacto
  nuevo: **1 navegación de página y 1 petición de documento** en 8 s, sin ciclo; después, 0 registros y 0 cachés. Una
  segunda carga: otra vez 1 navegación y 1 petición.
- Con `sw.js` respondiendo 404 (sin service worker) la app inicia sesión y funciona.
- Ninguna violación de Content-Security-Policy ni excepción en la consola en ninguna corrida.
- La revisión de fugas pasa con la demo real empaquetada y falla con la compilación sin empaquetar (que aún tiene
  source maps) y con cada caso negativo de la prueba.

*No verificado en local* (para Apache lo sustituyen las verificaciones publicadas de abajo): sintaxis y módulos de
Apache, el fragmento de nginx (nunca se usó: el origen resultó ser Apache) y el comportamiento detrás de un CDN.

### Verificado en la demo publicada (2026-11-28)

**CI.** La primera ejecución del workflow en `main` (release #1182) **falló en la compilación** y no publicó nada: el
alias `@env/environment` apunta a `environment.ts`, que está en `.gitignore` (lo genera el despliegue), y un checkout
limpio no lo tenía. El PR #1183 lo crea a partir del marcador `environment.demo.ts` del repositorio (la compilación
demo lo reemplaza con ese mismo archivo). La segunda ejecución (release #1184) pasó en unos 45 s y creó la rama
huérfana `deploy/demo` (un commit del bot de Actions con su dirección no-reply, 25 archivos). *Lección:* la
verificación local no podía detectarlo porque la máquina de desarrollo tenía `environment.ts`; el fallo se reprodujo
después en un worktree limpio sin él. Todo paso de compilación nuevo que dependa de un archivo ignorado por git se
comprueba en un worktree limpio.

**Artefacto descargado de GitHub (verificado):** sumas válidas; `source_commit` de `BUILD_INFO` igual a `main`; 0
source maps; 0 `sourceMappingURL`; sin carpetas ocultas; sin rutas con forma de webhook, direcciones IPv4 ni hosts del
servidor. La única coincidencia de palabras clave en `main.js` es el correo de marcador que genera la propia app
(`no-email-<timestamp>@<dominio de la empresa>`, dentro de una plantilla de texto): código inofensivo.

**Sitio publicado, desde fuera (verificado):** el origen es Apache y aplica el `.htaccess` del repositorio:
`X-Robots-Tag: noindex, nofollow, noarchive`, `X-Frame-Options: DENY`, la CSP y `Cache-Control: no-cache` presentes;
`/.htaccess` y `/.git/config` responden 403; una ruta profunda responde 200 (respaldo de app de una página);
`/BUILD_INFO` coincide con `main`; `sw.js` es el interruptor de apagado. El dueño reporta (revisión manual) que la demo
funciona, que recargar dentro de la app funciona y que los usuarios admin y editor funcionan.

**Ciclo de release (verificado, dueño, release #1186):** la ejecución sobrescribió `deploy/demo` con un commit huérfano
nuevo (cambió el hash); el panel lo aceptó ("Pull now" lo trajo, "Deploy now" lo publicó); el `BUILD_INFO` servido
coincidió con `main` y los encabezados y códigos siguieron como se esperaba.

**Hallazgos:**
- El respaldo responde 200 con `index.html` para **cualquier** ruta que no existe: `/main.js.map` devuelve la página
  HTML (`text/html`), no un map. El artefacto no trae maps (verificado). Pendiente: que las rutas inexistentes con
  extensión de archivo respondan 404.
- Delante del subdominio hay un CDN con la opción de "robots.txt administrado" para toda la zona. Se vio sirviendo su
  propio `robots.txt` mientras el origen aún estaba vacío. **No está verificado** si después del despliegue combina o
  reemplaza el `robots.txt` del artefacto. Por eso la protección contra indexación descansa en el encabezado
  `X-Robots-Tag` y la meta etiqueta, no en `robots.txt`.
- La CSP conserva `'unsafe-inline'` en `script-src` y `style-src` (lo necesita la compilación actual); considerar
  nonces más adelante.

**No verificado:** si un despliegue deja en la raíz archivos de un artefacto anterior (los nombres de chunks pueden
cambiar entre compilaciones): probablemente inofensivo pero sin revisar; revisión sugerida: comparar el listado de la
raíz con `SHA256SUMS`. Tampoco: el interruptor frente a un navegador con un service worker VIEJO de este origen (no
existía ninguno; solo la simulación local de la sección 5), Safari/iOS y un teléfono real, lectores de pantalla, el
comportamiento del `.htaccess` tras actualizaciones del servidor, y si hace falta la carpeta opcional que deja el
repositorio git.

## Solución de problemas

| Síntoma | Causa | Solución |
|---|---|---|
| Tras el primer despliegue el sitio responde 403 con una página genérica, y `/index.html`, `/main.js` y `/BUILD_INFO` dan 404; `<DEMO_DOCROOT>` está vacío | La **ruta del servidor (de despliegue)** del panel se quedó en la carpeta del repositorio, y los archivos fueron ahí en vez de a la raíz de documentos | Pon la ruta del servidor en `<DEMO_DOCROOT>` y vuelve a descargar (sección 2, paso 4). La ruta del repositorio queda fuera de la raíz. |
| El workflow falla en la compilación porque falta el módulo del alias de entorno | `environment.ts` está en `.gitignore` y no existe en un checkout limpio | Ya lo resuelve el paso del workflow que lo crea a partir del marcador. Para cualquier paso nuevo que necesite un archivo ignorado, reproduce la ejecución en un worktree limpio antes del merge. |
| La ejecución está en verde pero el sitio sigue mostrando la versión vieja | No se hizo el pull y/o el deploy (dos botones en modo manual) | Pulsa **Pull now**, luego **Deploy now**, y compara `/BUILD_INFO` con `main`. |
| Un escáner de secretos marca un PR que toca `tests/deploy/test_deploy_demo.sh` | Un caso negativo tenía un texto literal con forma de token | Los casos que parecen secretos se arman al ejecutar (`printf` de dos mitades). Todo caso nuevo de ese tipo sigue el mismo patrón. |
| Los campos de credenciales del repositorio están llenos | El navegador rellenó el login del panel | Vacía los dos campos (un repositorio público no los necesita); si alguna vez se aplicaron, cambia esa contraseña. |

## 6. Rollback

`deploy/demo` se reescribe en cada publicación: **no tiene historial**. Para volver a un release anterior:
1. Busca el commit de `main` del release que quieres (el `BUILD_INFO` del sitio muestra `source_commit`).
2. Compila ese commit en local: `git switch --detach <commit>`,
   `cd hosting3m-workspace && npm ci && npx ng build hotel-erp --configuration demo` y luego
   `bash tools/demo-artifact/package-demo.sh dist/hotel-erp/browser <carpeta-vacía> <commit> rollback`.
3. Reemplaza a mano el contenido de `<DEMO_DOCROOT>` con esa carpeta (el panel solo descarga) y corre las
   verificaciones de la sección 4.
4. O revierte el cambio en `main` con un pull request normal; el workflow publica el resultado.

Cada ejecución del workflow guarda además el artefacto empaquetado como artefacto de compilación durante 7 días
(se descarga desde la página de la ejecución).

## 7. Incrustar la demo (X-Frame-Options)

La demo envía `X-Frame-Options: DENY` y `frame-ancestors 'none'`: ninguna página puede incrustarla. Para incrustarla
desde una página propia, cambia las dos cosas en el archivo de reglas que se use: `.htaccess` (`X-Frame-Options
"SAMEORIGIN"` o quitarlo, y en la CSP cambiar `frame-ancestors 'none'` por `frame-ancestors <ALLOWED_ORIGIN>`) o el
fragmento de nginx (los mismos dos cambios, en cada `location`). Es un commit revisado, no una edición en el servidor.

## 8. Dependencias y pendientes

- **La demo depende de tres hojas de estilo de terceros servidas desde CDN públicos** (`@tabler/core@1.8.5`,
  `font-awesome 6.0.0`, `@tabler/icons-webfont@3.31.0`, desde `index.demo.html`). Las versiones están fijas desde el
  2026-12-21; agregar hashes de integridad (o servirlas desde el artefacto) está **pendiente**. La CSP permite exactamente
  esos dos hosts de CDN.
- **La protección contra indexación no descansa en `robots.txt`**: un CDN delante puede servir el suyo; los controles
  son el encabezado y la meta etiqueta (verificados). No está verificado si el `robots.txt` del artefacto sobrevive.
- **Respaldo de app de una página demasiado amplio:** cualquier ruta inexistente responde 200 con la página HTML,
  incluidos `.js`/`.map` que no existen. Pendiente: responder 404 a rutas inexistentes con extensión.
- **CSP:** `'unsafe-inline'` sigue en `script-src` y `style-src`; considerar nonces más adelante.
- **Pruebas del hotel-erp en CI:** `ci.yml` las corre en cada PR desde 2026-12; este workflow no las repite.
- **Hosts externos nuevos:** todo host nuevo en el código del ERP se agrega a `leak-allowed-hosts.txt`; si no, la demo no se construye (pasó con `wa.me`, #1630).
- `tests/deploy/test_deploy_demo.sh` lo corre el job "Shell checks" de `ci.yml` (no necesita compilar: unos 2 s), y
  shellcheck lo cubre junto con `package-demo.sh` y `leak-check.sh`. El workflow de la demo también corre la prueba
  antes de compilar.
- **Filtro de disparo (no verificado hasta un push a `main`):** la lista `paths` del workflow usa patrones de negación
  para que la documentación no lo dispare (ver `docs/changes/2026-11-28_hotel-demo-ci-hardening.md`). Si un release
  solo de documentación vuelve a correrlo, o un cambio de código no lo corre, corrige el filtro.
- La compilación demo genera source maps que el empaquetado descarta; apagar `sourceMap` para `demo` en `angular.json`
  ahorraría tiempo de compilación (no se cambió a propósito).
- El bundle contiene el texto `no-email-<timestamp>@<dominio corporativo>` (un marcador generado). La revisión de fugas
  permite esa forma sin nombrar el dominio.
