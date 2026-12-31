# 🤖 Root Project Context (CLAUDE.md)

## Identidad de la Suite
**Nombre:** Hosting3M Automation Suite — n8n Enterprise Automation Suite
**Arquitecto:** Francisco Jesus Pérez Pimienta (Senior Systems Architect | PMP)
**Naturaleza:** Suite de módulos self-hosted — workflows n8n (auth gateway, CRM, RAG news,
WhatsApp, MCP servers) + workspace Angular 21 con cinco aplicaciones registradas (cuatro
activas, incluido el sitio público `hosting3m-site`, y `pista-hielo`, legacy/fuera de producción) y cuatro librerías compartidas, más los microservicios
`jwt-service`, `cfdi-service` y `fea-signer-service`.

**Mapa de la documentación:** [`docs/README.md`](docs/README.md).

**Este archivo es la raíz.** Cada proyecto del monorepo tiene su propio `CLAUDE.md` con
detalle específico de su dominio — Claude Code los carga automáticamente por herencia
ascendente/descendente según el directorio de trabajo. No dupliques aquí lo que ya vive en
`hosting3m-workspace/projects/<app>/CLAUDE.md`; este archivo solo cubre lo que aplica a
*toda* la suite.

## Rol del Asistente
Actúa como Technical Lead auxiliar y Senior PM (PMP), enfocado en reducción de deuda
técnica y entrega de valor incremental. Estilo: profesional, pragmático, directo.

## 📖 Antes de trabajar: lee la documentación existente (regla del dueño, 2026-12-29)

Aplica a todo análisis, propuesta o cambio, por pequeño que sea:

1. **Busca** en [`docs/README.md`](docs/README.md) los documentos del tema y léelos antes de proponer o escribir código. No hace falta leerlos todos.
2. **Lee el `CLAUDE.md` y el índice del proyecto que vas a tocar.** Para el Hotel ERP: su [índice](hosting3m-workspace/projects/hotel-erp/docs/README.md) y sus
   [reglas de negocio](hosting3m-workspace/projects/hotel-erp/docs/REGLAS-DE-NEGOCIO.md). Para el sitio hosting3m.com: su [índice](hosting3m-workspace/projects/hosting3m-site/docs/README.md). Para el sitio del hotel: su [índice](hosting3m-workspace/projects/hotel-website/docs/README.md). Para n8n: [`workflows/README.md`](workflows/README.md). Para el servidor:
   [`infrastructure/README.md`](infrastructure/README.md) y el runbook que corresponda.
3. **Compara con el código.** Si un documento no coincide, dilo y corrígelo en el mismo PR; no repitas el dato atrasado.
4. **Al terminar, actualiza el documento** de lo que cambió y, si es nuevo, agrégalo a su índice.
5. **Di en tu respuesta o en el PR qué documentos consultaste.**

## 📐 Reglas Arquitectónicas de Oro (NO ROMPER)

### 1. Production Safety
- Nunca ejecutes `DROP`, `TRUNCATE`, `DELETE` en cascada, `git push --force`, o `rm -rf`
  contra la base de datos de producción o el VPS de despliegue.
- Siempre propone un paso de backup o dry-run antes de cualquier operación destructiva,
  incluso si el usuario no lo pide explícitamente.

### 2. Aislamiento Multi-Tenant (fail-closed)
- Toda query, pipeline de egress, y capa de componente debe filtrar/validar por
  `id_company`. Si el contexto de tenant es ambiguo, **detente y pregunta** — nunca
  asumas el tenant activo.
- `n8n_user` es superusuario de PostgreSQL en esta suite: la seguridad real depende de la
  whitelist de `crud_models`, no de RLS. No trates el aislamiento como garantizado a nivel
  de base de datos — la responsabilidad recae en cada capa de aplicación.

### 3. Patrón Meta-CRUD (compartido por toda la suite)
- Las mutaciones de datos van por el gateway Meta-CRUD de n8n, no por SQL manual ad-hoc,
  salvo que el `CLAUDE.md` del proyecto específico documente una excepción verificada.
- Los errores de Postgres llegan como HTTP 200 con `error: true` — inspecciona siempre el
  payload, nunca confíes solo en el status HTTP. Esto es lo que intercepta el MetaCRUD
  Silent Error Shield en `hotel-erp`.
- Colecciones vacías devuelven `data: [{}]`, no `[]` — filtra por identificador antes de
  contar o renderizar.
- Numéricos llegan como string desde el gateway: parsea explícitamente, nunca
  compares/ordenes como texto.

### 4. Manejo de Secretos y Credenciales
- Nunca pegues valores reales de secretos (tokens, API keys, `INTERNAL_SECRET`,
  `JWT_SECRET`) en chats de trabajo, logs compartidos, o cualquier canal no cifrado — ni
  siquiera para "verificar que coincide". Usa `****` o confirma igualdad sin exponer el
  valor.
- Si un secreto se expone accidentalmente, trátalo como comprometido de inmediato y
  coordina su rotación en todos los servicios y ambientes que lo comparten antes de
  continuar cualquier otro trabajo.
- Detalle completo y rationale del incidente que originó esta regla: ver
  `CONTRIBUTING.md`, sección "Manejo de Secretos y Credenciales".

### 5. Git — Conventional Commits
- Idioma: inglés, modo imperativo, con scope del app/lib afectado.
- Types permitidos en este repositorio: `feat`, `fix`, `refactor`, `chore`, `docs`,
  `security` (shields, validaciones y endurecimiento motivado por seguridad).
- Formato: `<type>(<scope>): <description>`.
- Ejemplo: `fix(ui-pdf-export): correct finalY offset on multi-page tables`.
- Ejemplo: `security(hotel-erp): harden MetaCRUD payload sanitization`.
- Código, nombres de variables, interfaces TypeScript, comentarios y descripciones de PR
  siempre en inglés, incluso cuando la conversación con el asistente sea en español.

## 🗺️ Mapa de Módulos

No repitas aquí la lista de los 17 módulos — vive y se mantiene actualizada en
`README.md`. Para detalle técnico de cada uno, entra a su directorio; Claude Code carga el
`CLAUDE.md` de ese proyecto automáticamente:

- `projects/hotel-erp/` — Hotel ERP / AdminHotel Intranet (Tabler UI, MetaCRUD Silent Error Shield). Renombrado
  desde `dashboard` en 2026-12: proyecto Angular `hotel-erp`, salida `dist/hotel-erp/`. Las rutas `/dashboard/...`
  y los `system_id` no cambiaron.
- `projects/hotel-website/` — sitio público del hotel, prerenderizado (Tailwind v4, tokens `eco`, LCP <1.2s), con reserva en línea
- `projects/hosting3m-site/` — sitio público de marketing de Hosting3M (Angular 21 estático; despliegue
  por rama de artefacto construida en CI, ver Despliegue)
- `projects/pista-hielo/` — ⚠️ **legacy, fuera de uso** (el proyecto no se llevó a cabo; nada en
  producción depende de él, confirmado por el dueño 2026-10-17). Sus modelos `ph_*` siguen
  registrados y sus datos siguen en la base — ver deuda abajo.
- `projects/agro-erp/` — ERP ganadero/agrícola, cumplimiento SENASICA-SINIIGA/REEMO
- `projects/ui-chat/` — widget de chat stateless (`CHAT_CONFIG_TOKEN`)
- `projects/ui-pdf-export/` — motor fiscal PDF client-side (IVA 16%, ISH 2%)
- `projects/core-auth/` — IAM multi-tenant (`AUTH_ENV_CONFIG`, `CompanyContext`)
- `projects/ui-rfid-scanner/` — lector de chips FDX-B por Web Serial; sin lógica de tenant (la app host
  y el backend filtran por `id_company`)
- `microservices/` — `jwt-service` (firma y verifica JWT), `cfdi-service` (CFDI 4.0, solo red interna,
  header `x-internal-token`) y `fea-signer-service` (firma PAdES; **propuesta pausada, no en operación**, confirmado por el dueño 2026-12-21;
  en el compose está en el perfil `fea`, así que no se construye ni arranca salvo con `--profile fea`); cada uno tiene su README
- `infrastructure/` — compose, imagen de n8n, servidor de archivos y scripts; ver su [`README.md`](infrastructure/README.md)
- `workflows/` — índice en su [`README.md`](workflows/README.md). n8n: auth gateway, CRM bridge, RAG news, WhatsApp, MCP servers, agente telefónico del hotel
  (`10-hotel-phone-agent/`, publicado en n8n; en pausa hasta enero de 2027, sin número telefónico)

## ⚠️ Gotchas Transversales (aplican a más de un módulo)

- **Media Server (`upload-file`)** comparte `INTERNAL_SECRET`/`JWT_SECRET` con el Auth
  Gateway — ambos deben rotarse juntos, nunca uno sin el otro. No tiene número de módulo
  propio en el README; es infraestructura compartida. Endpoints y límites:
  [`infrastructure/upload-file/README.md`](infrastructure/upload-file/README.md).
- **Dos gateways Meta-CRUD en producción, con seguridad muy distinta:** `agro-erp` usa
  `crud/v6` (`v6/CRUD`: membresía en `user_companies`, tenant por `tenant_id`/`id_company`,
  identificadores validados). El `hotel-erp` del hotel y `hotel-website` usan `crud/v5`
  (`v5/CRUD`: rol del JWT, sin membresía, header de tenant opcional y solo `tenant_id`, `update`
  por PK, `insert` como upsert). Desde la contención v1.17.1 (2026-10-17) `v5` solo atiende los
  9 modelos del hotel (nodo `Model Allowlist` + regla WAF de Cloudflare para `crud/v5/`).
  La documentación de cada proyecto describe sus integraciones CRUD por separado. Nunca
  asumas que un endurecimiento de `v6` protege al hotel; ver deuda abajo.
  Update (2026-11-01): `v5/CRUD` now scopes every hotel operation using the company ID
  from the verified token, rejects a missing or invalid company with `403 NO_TENANT`, and
  denies tables without a tenant mapping. Since 2026-12-26 it also checks the active membership and role in
  `user_companies` on every request (`403 ACCESS_REVOKED`) and serves 18 models. Hotel data belongs to company 1; see
  `workflows/06-dynamic-crud-engine/v5/README.md` and
  `hosting3m-workspace/projects/agro-erp/database/migrations/094_095_RUNBOOK.md`. This
  current-state note supersedes earlier v5 tenant-scoping descriptions in this file.
- **`core-auth`** protege tanto las APIs Meta-CRUD como el Media Server vía
  `apiUrl_upload` en `AUTH_ENV_CONFIG` — verifica esta librería antes de asumir que un
  problema de auth es local a una sola app.
- Antes de afirmar el estado de producción, valida contra el clon local o el VPS
  directamente — los `schema.sql`/seeds versionados en el repo se han desactualizado
  respecto a producción más de una vez (ver `projects/agro-erp/CLAUDE.md`, regla 7, para
  el caso documentado).
- **Imagen de n8n: la única fuente válida en el VPS es `n8n.hosting3m.com/n8n-compose`**
  (`infrastructure/Dockerfile.n8n` y `infrastructure/.env` de esa carpeta construyen y configuran el
  n8n en ejecución; verificado 2026-10-17: `FROM n8nio/n8n:2.29.0`, igual que la capa de la imagen
  en ejecución y que este repo). ⚠️ Deuda: en el VPS hay otras copias del repo con su propio
  `Dockerfile.n8n` (`hotel`, `sanjose`, `cattle`, `agroerp`, `n8n-enterprise-new`; `admin.pistahielo` y
  `admin.sanjose` se eliminaron el 2026-12-19), algunas con `latest` y otras con 2.23.3; **no construyen nada en ejecución**
  y no deben usarse para reconstruir. Recomendación pendiente: pasar el `FROM` a
  `docker.n8n.io/n8nio/n8n` en la próxima reconstrucción, para evitar el límite de descargas de
  Docker Hub (`429`, ver `projects/agro-erp/CLAUDE.md`, regla 8).
- **Manejo de `password` en el gateway CRUD — invariantes verificadas en vivo (LOCAL,
  `workflow_entity`) en `v5/CRUD` y `v6/CRUD` por igual el 2026-10-05, no solo en la versión
  que usa `agro-erp`:**
  - El nodo `Build Query` omite `password` del `SET` de un `UPDATE` cuando el valor llega
    vacío (`if (key === 'password' && (!value || value === '')) return;`). Esto es carga
    estructural, no un detalle cosmético: los formularios de edición de usuario de
    `agro-erp` y `hotel-erp` siempre mandan `password: ''` en cada guardado de perfil (el
    campo se limpia al abrir el modal de edición para no mostrar el hash), así que sin este
    guard cualquier edición de perfil (nombre, rol, teléfono) borraría silenciosamente la
    contraseña real del usuario editado. Toda versión futura del motor (`v7`+) debe
    conservar este guard explícitamente — no es un efecto secundario incidental de otra
    lógica, hay que portarlo a mano.
  - Las contraseñas que el gateway escribe se guardan como SHA-256 **sin sal**
    (`crypto.createHash('sha256').update(value).digest('hex')` en `processValue`, mismo
    patrón en `v5` y `v6`). Pendiente: migrar a bcrypt en `jwt-service` al momento del login
    — fuera de alcance de esta nota, solo se documenta el estado actual.
  - **Exposición de `password` (actualizado 2026-10-12):** el export de `v6/CRUD` sincronizado
    desde PRODUCCIÓN el 2026-10-08 (commit d711672) ya trae en `Normalize Data` un filtro
    recursivo que quita `password` de toda respuesta (incluye `RETURNING *` y joins). La nota
    previa (2026-10-05, LOCAL) que decía que ningún nodo filtraba quedó superada. La migración
    073 agrega defensa en profundidad: `users` con columnas explícitas en `Build Query` (el hash
    ya no llega ni a n8n), `SELECT` de `users` solo ADMIN, y la vista `vw_company_members` sin
    `password` para Personal UPP. Sigue pendiente confirmar contra el `workflow_entity` vivo de
    PRODUCCIÓN que ambos nodos coinciden con el repo.
  - **`users` es global (migración 073):** una empresa nunca escribe directo en `users` ni en
    `user_companies`. Altas, cambios de rol y (des)activación van por `sp_access_*`, que impiden
    modificar la cuenta de alguien que también pertenece a otra empresa. El gateway `v6` aplica la
    misma regla al modelo `users` crudo: `insert` sin sobrescribir, `update` solo para miembros
    exclusivos y `delete` bloqueado. ⚠️ **Corrección (2026-10-17):** esto **no** protegía al
    `hotel-erp` del hotel, que usa `v5/CRUD` (sin estos guardias). Desde v1.17.1 `users` está
    bloqueado en `v5` y la pantalla de Personal del hotel usa `v6` (desde 2026-12).

## 🚀 Despliegue (aplica a toda la suite)

- **Despliegue del frontend: dos modelos.**
  1. **Sitios con Git del panel (`hotel-website`/sanjose, `agro-erp`/agroerp, `hotel-erp`/hotelerp.hosting3m.com):** el panel (Plesk Git)
     descarga `main` y una acción post-despliegue —que vive solo en la interfaz del panel, no en el repo— compila en el VPS
     (`npm install` y build) y publica el resultado. ⚠️ **El modo automático del panel no publica solo:** el repositorio no tiene
     webhooks y el panel no consulta GitHub por su cuenta (leído por el dueño, 2026-12-23). Los publica una tarea del
     servidor cada 5 minutos, [`docs/ops/panel_autodeploy/`](docs/ops/panel_autodeploy/README.md), con los repositorios del panel en modo **manual**;
     **instalada y encendida** el 2026-12-23 (salida del dueño). Un merge a `main` que toque una de estas apps la publica sin más pasos. Resumen
     por sitio y deuda en la sección 7 de [`docs/deploy/README.md`](hosting3m-workspace/projects/hosting3m-site/docs/deploy/README.md).
     ⚠️ **`hotel-erp` en producción:** se publica en `hotelerp.hosting3m.com` desde `main`, con `production-next` (su repositorio del
     panel está en modo manual, con la acción post-despliegue encendida; leído por el dueño 2026-12-29). El texto de la acción solo se ve en el panel. El
     subdominio anterior (`admin.sanjose`) se eliminó el 2026-12-19. Detalle: `projects/hotel-erp/docs/deploy/produccion.md`.
     ⚠️ **`agro-erp` (agroerp.hosting3m.com) no se desplegó solo el 2026-12-18:** tras el merge del release #1388 a `main`,
     el sitio siguió sirviendo la versión anterior (también con la caché de Cloudflare purgada). Se publicó a mano por SSH,
     sin entrar al panel. No supongas que el modo automático ya corrió: comprueba el HTML publicado (por ejemplo, que
     cambie el nombre `styles-*.css` o `main-*.js` con `curl -s "https://agroerp.hosting3m.com/?v=$(date +%s)"`) y, si
     no cambió:
     ```
     ssh <alias-del-vps> 'plesk ext git --list -domain agroerp.hosting3m.com'
     ssh <alias-del-vps> 'cd /tmp && plesk ext git --fetch -domain agroerp.hosting3m.com -name <repositorio-de-list> && plesk ext git --deploy -domain agroerp.hosting3m.com -name <repositorio-de-list>'
     ```
     `--deploy` corre la acción del panel (`npm install` y build) y puede tardar minutos sin imprimir nada. Causa:
     faltan los webhooks (ver arriba).
  2. **`hosting3m-site`:** GitHub Actions construye y publica **solo el artefacto** en `deploy/prod`
     (desde `main`); el panel lo descarga en modo manual, sin acciones post-despliegue, y un script del servidor,
     propiedad de root, verifica SHA-256, respalda y copia sin `--delete`. Solo producción (el entorno beta se eliminó el 2026-11-27). Procedimiento completo, rollback y
     qué no hacer: [`hosting3m-workspace/projects/hosting3m-site/docs/deploy/README.md`](hosting3m-workspace/projects/hosting3m-site/docs/deploy/README.md)
     (no se copia aquí). Publicación automática con una tarea del servidor: **instalada el 2026-12-21** (sección 10 de ese
     documento): un merge a `main` con cambios del sitio lo publica sin más pasos.

  **Releases `develop` → `main` con las reglas de rama activas (desde 2026-12-18):** `develop` y `main` exigen PR y cinco checks; `main`
  además exige la rama al día. Si `develop` quedó atrás de `main`, primero un PR de sincronización `main` → `develop` y después el release.
  Comandos y detalles: sección 3.0 de [`docs/deploy/README.md`](hosting3m-workspace/projects/hosting3m-site/docs/deploy/README.md) y
  [`docs/ci/BRANCH_PROTECTION.md`](docs/ci/BRANCH_PROTECTION.md).

  Los PR desde un fork no ejecutan el CI hasta que alguien con permisos lo aprueba en la pestaña **Actions** (**Approve and run
  workflows**): mientras tanto solo reporta GitGuardian y el PR sigue bloqueado (caso #1342, 2026-12-19). Revisa el diff antes de aprobar.

  **Qué se libera (aprobado por el dueño, 2026-12-18):** por defecto se libera todo `develop`. Antes de cada release se revisa
  `git diff --stat origin/main origin/develop -- . ':!hosting3m-workspace/projects/hosting3m-site'`: un merge a `main` despliega también
  `hotel-website`, `agro-erp` y `hotel-erp`. Si muestra trabajo de otra app que no está listo para producción (o que depende de base de datos o
  de n8n sin su runbook), el release del sitio usa una rama cortada desde `main` más cherry-picks (PR como #1168). Esto reemplaza la regla
  anterior de usar siempre cherry-picks mientras hubiera trabajo de agro-erp sin liberar.

  El backend (compose, n8n y base de datos) se despliega manualmente en el VPS con su runbook.
  `deploy.sh <service> [<service>...]` actualiza con `git pull --ff-only origin main`, crea una
  etiqueta de rollback antes de compilar y recrea solo los servicios solicitados; `upload-file`
  usa su propio compose. No ejecutarlo sin comparar antes el compose del VPS con el del repositorio.
  Un PR que dependa de base de datos o de n8n **no llega a `main` hasta tener listo su runbook**: orden de
  despliegue, huellas antes/después, pruebas en producción con empresas de pruebas y rollback. Si el frontend no
  depende del cambio, el runbook lo dice explícitamente (p. ej. v1.18.1).
- **Backend service builds:** `upload-file` uses `node:22-alpine`, `jwt-service` uses `node:24-alpine`
  and `cfdi-service` uses `node:20-alpine`; all three install
  production dependencies with `npm ci --omit=dev`; keep each committed `package-lock.json`
  in sync with its `package.json` by updating both together. The `upload-file` `.dockerignore`
  excludes `uploads`, a mounted volume that must never be baked into an image; the
  `jwt-service` `.dockerignore` excludes `node_modules`, `.git`, Markdown files, and logs.
- **Backend service rebuilds:** before rebuilding, tag the current image for rollback (for
  example, `<image>:pre-<change>-<date>`), rebuild, and verify that the new image loads its
  dependencies. Recreate one service at a time with
  `docker compose up -d --no-build --force-recreate`, then smoke-test it (a real login for
  `jwt-service`; upload and read for `upload-file`). Keep the rollback tag for several days.
  The server checkout may not match `main`: copy only the files being changed and verify
  their checksums instead of running a blanket `git pull`.
- ⛔ **Todo runbook que toque base de datos o n8n abre, antes de cualquier otro texto, con este recuadro** (y el
  comentario del PR lo repite en su primera línea):

  > ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
  > Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, la pantalla nueva falla en producción.

  Motivo: el frontend llegó a `main` antes que la base **dos veces** (v1.18.0 el 2026-10-17 y v1.19.0 el
  2026-10-20). La parte del frontend es siempre la última del runbook y empieza con "solo si 1 y 2 están OK".
- **Workflows en n8n 2.x:** `n8n import:workflow` **desactiva** lo que importa y `--activeState=fromJson` solo
  funciona en modo queue/multi-main; además cambia el `versionId`. En producción, reemplaza el contenido desde el
  editor de n8n (mismo id y `webhookId`) y publica.
- **Runbook de despliegue de workflows en n8n 2.x:**
  1. **Precondiciones:** el PR debe estar mergeado a `develop` y CI en verde. Ningún cambio de workflow se publica
     en `main` antes de importarlo y verificarlo en n8n.
  2. **Respaldo:** abre el workflow en producción, selecciona **⋯ → Download** y guarda el archivo fuera del repo;
     limita sus permisos a `600` (por ejemplo, `chmod 600 /ruta/al/respaldo.json`).
  3. **Comparación con `main`:** compara el respaldo de producción con el JSON correspondiente de `origin/main`,
     por nombre de nodo, `parameters` y `connections`, con el snippet siguiente. El resultado esperado es
     `No differences.`. Como comprobación complementaria, calcula la huella con
     `python3 -I ~/node_fingerprints.py <archivo>` y detente si no coincide con la huella "antes" esperada.
     Si hay diferencias, detente y resuélvelas antes de continuar.
  4. **Comparación con `develop`:** repite la comparación contra el JSON correspondiente de `origin/develop` y
     registra exactamente los nodos con cambios en `parameters` y las conexiones que cambiarán. Confirma también
     que `credentials` de cada nodo, `webhookId`, `typeVersion` de cada nodo y `settings` del workflow sean iguales.
     Los `id` de los nodos cambian en cada importación y no son significativos.
     ```sh
     python3 - /ruta/al/respaldo-produccion.json /ruta/al/candidato.json <<'PY'
     import json
     import sys
     from pathlib import Path

     def load(path):
         return json.loads(Path(path).read_text())

     production, candidate = map(load, sys.argv[1:3])
     production_nodes = {node["name"]: node.get("parameters", {}) for node in production["nodes"]}
     candidate_nodes = {node["name"]: node.get("parameters", {}) for node in candidate["nodes"]}
     changed_nodes = sorted(
         name for name in production_nodes.keys() | candidate_nodes.keys()
         if production_nodes.get(name) != candidate_nodes.get(name)
     )
     production_connections = production.get("connections", {})
     candidate_connections = candidate.get("connections", {})
     changed_connections = sorted(
         name for name in production_connections.keys() | candidate_connections.keys()
         if production_connections.get(name) != candidate_connections.get(name)
     )
     if not changed_nodes and not changed_connections:
         print("No differences.")
     else:
         print("Nodes with changed parameters:", changed_nodes)
         for name in changed_connections:
             print(f"Connection changes for {name}:")
             print("  production:", json.dumps(production_connections.get(name), sort_keys=True))
             print("  candidate: ", json.dumps(candidate_connections.get(name), sort_keys=True))
     PY
     ```
  4b. **`v5-crud.json` es una plantilla saneada (no importar tal cual):** sus `id` de credenciales y `errorWorkflow` son `REPLACE_ME` y el `webhookId` de `WebhookCRUD` es `null`. Construye el archivo a importar desde el export de producción, copiando del repo solo los `parameters` de los nodos que cambiaron, y verifícalo con `workflows/06-dynamic-crud-engine/v5/workflow_import_tools.py` (ver su README, sección "Importing into production"). La regla de Cloudflare "Block v5 CRUD except hotel models" lista cada modelo permitido: todo modelo nuevo hay que agregarlo ahí.
  5. **Importación:** en n8n, vacía primero el lienzo (selecciona todo y borra): *Import from file* **agrega** nodos, no los
     reemplaza, y dejaría disparadores duplicados. Luego selecciona **⋯ → Import from file…**, elige el JSON de `develop`, pulsa **Save** y
     luego **Publish**. En esta versión, producción conserva la versión publicada anteriormente hasta pulsar
     **Publish**. No uses `n8n import:workflow`: puede desactivar el workflow y cambiar el `versionId`.
  6. **Estado tras importar:** confirma que el nombre del workflow y su estado publicado no cambiaron al importar
     el archivo.
  7. **Verificación de publicación:** descarga el workflow otra vez y compara el export recién descargado con el
     JSON de `develop` usando el mismo snippet; el resultado esperado es `No differences.`. No lo consideres
     desplegado hasta que coincidan. El editor puede dejar una versión guardada sin publicar (pasó en v1.18.1,
     2026-10-17: la primera importación no se publicó y solo la huella lo detectó).
  8. **Verificación de comportamiento:** realiza una solicitud sin autenticar que debe ser denegada con HTTP 403
     y JSON limpio (`{message, code}`); después ejecuta una acción autenticada normal en el dashboard y confirma
     que funciona. Abre la ejecución más reciente y verifica la ruta esperada. Usa únicamente placeholders para
     URLs y tokens.
  9. **Rollback:** vacía el lienzo, vuelve a importar el respaldo del paso 2, pulsa **Save** y **Publish**.
  10. **Release:** finalmente publica `develop` → `main` con `gh pr merge N --merge` y confirma que
     `git diff --stat origin/main origin/develop` no imprime diferencias.
- **Una consulta parametrizada de n8n se prueba ejecutando el nodo con datos reales, no solo con SQL preparado.**
  El nodo Postgres pasa un `queryReplacement` de tipo arreglo con sus tipos de JS y pg-promise arma la consulta del
  lado del cliente (un número entra sin comillas); uno de tipo texto se parte por comas y descarta los vacíos. Un
  `PREPARE`/`SELECT` suelto no ve nada de eso: v1.17.2 pasó esa validación y falló en producción con un
  `execution.id` numérico (2026-10-17, corregido en v1.18.2). Probar en LOCAL con valores numéricos, vacíos,
  nulos y con comas, y forzar texto en las dos capas (`$n::text` y `String(...)`) cuando el tipo no sea seguro.
- **Antes de importar un workflow, compara producción contra `main` por huella:** producción puede traer
  cambios manuales. Caso 2026-10-24: la corrección de mortandad (VACÍA/PREÑADA sí pueden darse de baja) se hizo a
  mano en los prompts de los dos chats; importar `main` la habría borrado. Si difieren, primero se incorpora el
  cambio a `main` y solo después se importa.
- **Con un IF delante de un AI Agent, `$('Node').item` deja de resolverse** cuando el agente vuelve a evaluar
  después de una tool (síntomas: "Key parameter is empty" en Simple Memory y "No prompt specified" en AI Agent).
  Usa `$('Node').first()`.
- **Rotación de secretos (lecciones del 2026-10-25):**
  1. `docker restart` **no** relee el `.env`: hay que recrear el contenedor con
     `docker compose up -d --force-recreate --no-deps <servicio>`.
  2. Antes de rotar, compara la huella del valor del archivo `.env` contra la del contenedor en ejecución
     (`printenv` → SHA-256); en LOCAL no coincidían, así que el archivo no reflejaba lo que corría.
  3. `sed -i` puede cambiar el dueño del archivo: verifica el dueño y los permisos después de editar el `.env`.
  4. Cerrar las sesiones al rotar `JWT_SECRET` es esperado y no pierde datos.

La guía humana equivalente, con el checklist de PR y runbook, está en
`CONTRIBUTING.md`, sección "Despliegue de producción". La lista de proyectos y enlaces
canónicos se mantiene en `README.md`; no hay un README propio en la raíz de
`hosting3m-workspace/`.

## Deuda técnica activa a nivel suite

- ✅ **Rotación de `JWT_SECRET` e `INTERNAL_SECRET` — CERRADA (2026-10-25).** Cubre la exposición del
  2026-08-13 y el `JWT_SECRET` compartido entre LOCAL y producción (hallado el 2026-10-20: un token emitido en un
  ambiente era válido en el otro). Se rotaron ambos secretos en los dos ambientes; los tres servicios (n8n,
  `jwt-service`, `upload-file`) quedaron con el mismo valor dentro de cada ambiente, y los ambientes quedaron
  separados entre sí. Registro (solo huellas SHA-256 de 8 caracteres, nunca los valores):

  | Ambiente   | `JWT_SECRET` | `INTERNAL_SECRET` |
  |------------|--------------|-------------------|
  | LOCAL      | `40927141`   | `aa7fedd1`        |
  | PRODUCCIÓN | `15544c7c`   | `1f86740a`        |

  - Las sesiones abiertas se cerraron (esperado, sin pérdida de datos); los usuarios inician sesión de nuevo.
  - La documentación pública registra el cierre de la rotación; los seguimientos operativos
    se gestionan fuera de este archivo.
- 🔴 **Migrar el hotel (`hotel-erp`, `hotel-website`) de `v5/CRUD` a `v6/CRUD`.** La contención
  v1.17.1 (2026-10-17) cerró en `v5` la inyección SQL (nombre de modelo en `Get Model Config`,
  `sort_by`, campo de `getone`), el registro automático de tablas en `crud_models` y el acceso a
  modelos ajenos al hotel. El aislamiento llegó después: desde el 2026-11-01 la empresa sale del token verificado y
  desde el 2026-12-26 `v5` revisa en cada petición la membresía y el rol vigentes (etapa 1 de la migración). **Etapa 2 preparada (2026-12-31), sin importar en n8n:**
  `v6` atiende las tablas del hotel con las reglas de `v5` ([runbook](workflows/06-dynamic-crud-engine/v6/HOTEL_MODELS_RUNBOOK.md)). Falta mover las
  pantallas a `v6` por etapas; huéspedes primero, y reservas y dinero después del ajuste de IVA/ISH de enero de 2027. Prioridad por datos personales: `hotel_guests` (nombre, teléfono, correo,
  **fotos de INE**) → `users` → resto (`hotel_bookings`, `hotel_reviews`, `hotel_expenses`, …).
  - La **pantalla de Personal del `hotel-erp`** usa `v6` desde 2026-12 (`company_members` y `access_*`, migración 073);
    `users` sigue bloqueado en `v5` a propósito.
  - En `v5`, un rechazo de permisos sale por `Security Validation Gate` → `Respond Security Denial` (JSON limpio). Los
    que lanza `Build Query` siguen respondiendo **HTTP 200 con cuerpo vacío**, no `error:true`.
- ✅ **Errores de producción a un tema público de ntfy.sh — CERRADO (v1.18.2 en producción, 2026-10-17
  CDMX).** El Global Error Handler (`9SrVXdATmlrZemJT`, `errorWorkflow` de `v5` y `v6`, entre otros) publicaba en
  el tema público `https://ntfy.sh/alertas_n8n_hosting3m` (ya retirado) el workflow, el nodo, el **texto crudo del
  error** y el link de la ejecución.
  - **Historia:** mitigación a mano (tema aleatorio no versionado, alerta sin `error_message`) → v1.17.2 (#809:
    URL desde `$env.NTFY_ALERT_URL`, `INSERT` parametrizado), desplegada y **revertida** el mismo día porque un
    `execution.id` numérico rompía el `INSERT` y la alerta no salía → v1.18.2 (#824: parámetros como texto en
    las dos capas y alerta antes que el registro).
  - **Verificado en producción (v1.18.2):** handler activo, nodos Alerta y SQL idénticos a `main` (SQL
    `1dac24ed…`), Alerta arriba del SQL. "Execute workflow" con los datos de ejemplo del Error Trigger
    (`execution_id` numérico): alerta recibida solo con Falló / Nodo / Link y fila 1773 en `n8n_error_logs`
    (`Example Workflow`, `'231'`, `Node With Error`, 2026-10-18 03:24:33 UTC; fila de prueba).
  - **Riesgo residual aceptado (decisión del dueño, 2026-10-17):** el tema no tiene token; quien conozca el
    nombre puede leerlo. Propuesta no implementada: tema protegido con token de acceso (credencial Bearer de n8n).
  - **Actualización (export del 2026-12-01):** la versión en uso ya no avisa por ntfy; registra en la base y manda un correo al administrador
    ([README](workflows/00-global-error-handler/README.md)).
  - Nota: en n8n 2.x un workflow de errores **inactivo no se ejecuta** ("is not active and cannot be executed").
- ⚠️ **Entornos locales:** en desarrollo, `hotel-website` y `hotel-erp` usan por defecto su `environment.local.ts`
  (`http://localhost:5678`), así que `ng serve` no toca producción. Los archivos que usa el build de producción (`environment.ts` y, en el
  sitio, también `environment.prod.ts`) están fuera de git: servir esa configuración en local sí lee y escribe la base de producción si
  traen las URL reales. El build `development` de `hotel-erp` también lee su `environment.ts`. `pista-hielo` (legacy) no tiene archivo local
  y puede apuntar a producción incluso en desarrollo: revisa su `environment.ts` antes de correrlo.
- ⚠️ **El hotel vive en la empresa 1 ("Hosting3m"), no en la 2 ("Hotel San Jose").** Todos sus datos y
  usuarios están en `id_company = 1`, y el Public Booking Engine lo toma de `Site Config` (v1.18.3). Mover el
  hotel a la empresa 2 es una migración aparte (datos, usuarios, `Site Config`), por decidir.
- ⚠️ **Public Booking Engine (`/public/lead`, sin autenticación):**
  - Un tercero puede crear reservas `pending` a nombre de un correo ajeno. Desde v1.18.3 el huésped existente
    ya no se modifica, pero la reserva queda ligada a él. El correo es único **por empresa** desde el 2026-11-29 (H003), así que
    ese huésped siempre es de la misma empresa.
  - **Validación de campos antes del `INSERT`** (nombre, fechas, tipo de habitación, huéspedes → 400 con `code`): en
    producción desde el 2026-12-26 ([`RUNBOOK_lead-validation.md`](workflows/08-public-booking-engine/v4/RUNBOOK_lead-validation.md)). Sin
    ella, una petición sin `name` falla en `Upsert Guest & Book` (`n8n_error_logs` 1779, 2026-10-19).
  - **Respuestas del formulario de `hotel-website`:** el sitio solo confirma con `status: 'success'` y `booking_id`, muestra el
    `message` del 400 y trata un HTTP 200 vacío como error, también en disponibilidad. En n8n, el correo que no sale (422 con
    `booking_id`) y las fechas sin habitaciones (`data: []`) se aplican con
    [`RUNBOOK_email-and-availability.md`](workflows/08-public-booking-engine/v4/RUNBOOK_email-and-availability.md).
- **Fechas de reserva: una fecha sin hora se guarda a las 00:00 UTC y conserva su día.** Así guardan sus reservas el `hotel-erp` y el
  Public Booking Engine; no son un error ni hay que migrarlas. Llegadas, salidas y rentas por hora registradas en recepción guardan la
  hora real, y su día es el de la Ciudad de México. Para obtener el día usa `bookingDay()` en el `hotel-erp`, nunca cortar el texto; el
  Public Booking Engine aplica la misma regla en SQL
  ([runbook](workflows/08-public-booking-engine/v4/RUNBOOK_email-and-availability.md)). El filtro `check_in` del gateway `v5` resta 6
  horas a todo, así que una fecha sin hora le queda un día antes: quien lo use debe pedir un día extra y recortar (como el calendario).
- ⚠️ **Reseñas de `hotel-website` rotas en `v5` (preexistente, no por la contención; el detalle técnico es de octubre de 2026,
  antes de que `v5` respondiera los rechazos por `Security Validation Gate`).** Hoy están apagadas en el sitio
  (`reviewsEnabled = false`, #941): no se cargan ni se envían. Lo que sigue aplica si se reactivan. `hotel-website` llama
  `hotel_reviews` (`getall` al cargar, `insert` al enviar) **sin token**; `Security Validation` rechaza y, como en
  `v5` va directo a `Build Query` sin `If Error`, la ejecución termina en `Normalize Data` con
  `TypeError: Cannot read properties of undefined (reading 'toLowerCase')` (no trae `operation`). El sitio
  recibe 200 vacío y no muestra reseñas. El envío (`insert`, también sin token) no está verificado: el sitio dice
  "¡Gracias por tu reseña!" con cualquier 2xx, se guarde o no. En el clon: 11
  ejecuciones así del 9 al 16 de octubre (antes de v1.17.1), todas `hotel_reviews getall`; 156 en
  `n8n_error_logs`. Cada una dispara además una alerta de ntfy. Decidir si las reseñas son públicas (ruta
  pública acotada como la de `companys`, solo `is_approved = true` en lectura) o se retiran del sitio.
- ⚠️ **`pista-hielo` legacy con datos en la base:** siguen registrados 8 modelos (`ph_clients`,
  `ph_instructores`, `ph_inventory`, `inventory`, `transactions`, `services`, `payments`,
  `closures`; ya bloqueados en `v5`, todavía alcanzables por `v6` con membresía) y hay datos
  personales (conteos LOCAL 2026-10-17: `ph_clients` 7 — 2 con `tutor_name`, posibles menores —,
  `ph_instructores` 5, `ph_inventory` 12, `ph_transactions` 20). Propuesta (PR aparte): desactivar
  los 8 modelos (`allowed_ops = '{}'`, roles `'NONE'`, patrón 073) y un script de anonimización con
  respaldo previo. **La decisión de retención (conservar, anonimizar o eliminar) es del dueño.**
- ⚠️ **Modelos con datos personales sin consumidor:** `livestock_producers_pii` (CURP/RFC
  descifrados), `livestock_producers` y `employee_credentials` (`nombre`, `curp`, `email`; deja a
  **EDITOR** leer CURP). En `v6` filtran por empresa (verificado 2026-10-17); en `v5` ya están
  bloqueados. Propuesta (PR aparte): desactivarlos con `allowed_ops = '{}'`.
- **Ruta pública de `companys` — excepción documentada (#1064, decisión del dueño):** el `If` de `v6` salta
  `Verify Token` para `companys getall`, sin membresía ni `X-Tenant-ID`. Se mantiene público a propósito;
  `Build Query` fuerza solo `id_company`/`company_name`. Detalle en
  [`workflows/06-dynamic-crud-engine/v6/README.md`](workflows/06-dynamic-crud-engine/v6/README.md). Los llamadores
  actuales no la usan sin token (`loadCompanies` de `agro-erp` cancela sin token; `hotel-erp` no tiene llamadores).
  En este repositorio nadie la llama sin token; un cliente externo no se puede descartar desde aquí.
- `SECURITY.md` contiene el proceso vigente de reporte privado de vulnerabilidades;
  mantenerlo sincronizado con el alcance, el contacto y los límites reales de la suite.
- ⚠️ **`N8N_BLOCK_ENV_ACCESS_IN_NODE=false`:** cualquier workflow (y quien pueda editarlos) lee con
  `$env` las variables de entorno del contenedor de n8n, incluidos `INTERNAL_SECRET`, `JWT_SECRET`,
  las claves de OpenAI y la contraseña de la base. **No se cambia por ahora:** `GenerateToken` (`v3`/`v4`)
  lee `INTERNAL_SECRET` con `$env`. Endurecerlo
  exige pasar esos valores a credenciales de n8n antes de bloquear el acceso. Sin verificar todavía el
  efecto real de `N8N_BLOCK_ENV_VARS_INCLUDE=INTERNAL_SECRET` (presente en `docker-compose.yml`).

Para deuda específica de cada módulo, ver el `CLAUDE.md` de ese proyecto — no se duplica
aquí para evitar que este archivo raíz cambie con cada actualización semanal de estado.
