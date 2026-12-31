# Changelog Principal: n8n Enterprise Automation Suite 🚀

Todos los cambios notables en esta suite de automatización se documentan en este archivo.
Este changelog usa fechas de calendario (**CalVer**) para cambios de suite; no existe una
versión SemVer global. Las aplicaciones y librerías conservan su propio versionado en sus
documentos y manifiestos. Los cambios de documentación operativa también se registran aquí
cuando actualizan las reglas compartidas de contribución o despliegue.

> 📌 **Convención de versionado (vigente desde 2026-08-14):** este changelog usa **CalVer
> por fecha** (`[AAAA-MM-DD]`) para releases de la suite completa — nunca un número tipo
> SemVer. Cada módulo mantiene su propia versión en su documentación o manifiesto
> (ej. `hosting3m-workspace/projects/agro-erp/README.md` dice "v1.20.0",
> `hosting3m-workspace/projects/core-auth/package.json` dice "0.0.2") — esos
> números **no** aparecen como encabezado de entrada aquí, solo se referencian en el cuerpo
> de la entrada correspondiente cuando aplica. Antes de esta fecha, este archivo usaba
> números SemVer propios (`[1.6.0]`, `[1.5.0]`, etc.) que por coincidencia compartían cifras
> con las versiones internas de algunos módulos sin tener relación real con ellas — ver
> `[1.6.0]` hacia abajo para el último ejemplo de ese esquema anterior, ya retirado.

---

## [2026-12-31]

* `jwt-service` gets its own read-only PostgreSQL role (`jwt_service_ro`) instead of the n8n superuser, and only the seven variables it uses instead of the whole `.env`. No data, code or image change. Applied on the server by hand with its [runbook](docs/ops/jwt_readonly_role/README.md); `docker compose` now requires `JWT_DB_USER` and `JWT_DB_PASS` in `.env`.

## [2026-12-30]

* Documentation check of the whole suite, documents only. New [palm user manual](hosting3m-workspace/projects/agro-erp/docs/MANUAL_USUARIO_PALMA.md); the database schema of `agro-erp`
  covers migrations 069, 071, 073, 099 and 100.
* The WhatsApp guide no longer asks to turn on `v6/infra-whatsapp-trigger-resync`, which stays off, and explains how to recover the agent by hand.
* Tokens are signed with HS256; the README said RS256.
* `v3/ValidaToken` and `v3/SW Genera Token FIX` were unpublished in n8n by the owner. They have no copy here and are described in the [authentication README](workflows/01-auth-jwt-gateway/README.md). No use was found for them.
* `hotel-erp`: the owner confirmed that check-out is at 11:00. The code still uses 12:00; the change is pending.

## [2026-12-29]

* Documentation: new suite map [`docs/README.md`](docs/README.md), index of workflows, and READMEs for `infrastructure/`, the Media Server (`upload-file`) and the hourly
  backup. `hotel-erp` gets its [business rules](hosting3m-workspace/projects/hotel-erp/docs/REGLAS-DE-NEGOCIO.md) and the record of the December releases; the README, architecture,
  gateway contract and hand-over guide match the code again.
* `hosting3m-site`: [documentation index](hosting3m-workspace/projects/hosting3m-site/docs/README.md), published facts with their pending decisions, and a day-to-day operations guide; the
  deploy documents describe the automatic publishing in use since 2026-12-21.
* `agro-erp`: the web chat recognizes repeated messages and keeps the day they were written (migration 129, in production), and the full day without signal is on for the test
  companies only. Detail: [changelog](hosting3m-workspace/projects/agro-erp/CHANGELOG.md).
* `v6/CRUD`: a missing required field gets a clear message (#1726).
* `hotel-erp`: the opening balance replaces the accumulated one in Caja y gastos (#1730) and its PDF omits an unknown responsible (#1732).
* `ui-chat`: the header shows when the device is offline and the window stays on screen on small phones.
* `hotel-website`: [documentation index](hosting3m-workspace/projects/hotel-website/docs/README.md), business and content rules with the pending decisions, how to attend web
  requests, and the record of December 26 and 27.

## [2026-12-28]

* `workflows/10-hotel-phone-agent/v1`: phone agent of the hotel (Retell AI, Twilio and n8n) that gives prices and availability, takes
  messages and e-mails a summary of each call (#1680, #1684). It has no access to the database. The workflow is published in n8n and the agent
  passed the owner's voice tests from the browser. **Paused by the owner until January 2027:** it has no phone number, so callers cannot reach
  it. What is left: [`RUNBOOK.md`](workflows/10-hotel-phone-agent/v1/RUNBOOK.md), "Pausa y cómo retomarlo".
* `hosting3m-site`: the sales and consulting buttons of `/fjpimienta` open the owner's own WhatsApp; the company number stays everywhere else
  (#1681, release #1683). Record: [`2026-12-28_contact-numbers-and-hours.md`](hosting3m-workspace/projects/hosting3m-site/docs/changes/2026-12-28_contact-numbers-and-hours.md).
* Documentation brought up to date with what is in production.

## [2026-12-27]

* `hotel-website`: new design built around the lobby mural (#1674, release #1679). It replaced the minimalist version released the same day
  (#1669, release #1671). Prices do not change and include taxes. Detail: [changelog](hosting3m-workspace/projects/hotel-website/CHANGELOG.md).
* `hotel-erp`: closes reservations whose guest never arrived, keeping their payment (releases #1675 and #1678).

## [2026-12-26]

* Online booking of `hotel-website` is on, with the total of the stay (#1623, release #1625). The hotel gets an e-mail for each request.
* `hotel-erp`: guest directory, shift cash cuts (proposal H017), payment corrections with a reason (H018), daily summary, availability by
  dates and more compact screens. H017 and H018 were applied to the database that day. Detail:
  [changelog](hosting3m-workspace/projects/hotel-erp/CHANGELOG.md).
* The daily backup includes the uploaded files (release #1668): [`docs/ops/daily_backup/`](docs/ops/daily_backup/README.md).

## [2026-12-25]

* `agro-erp`: migrations 125 to 128 in production (Mexico City day, direct sale only for ADMIN, a birth creates the calf), and the gateway
  refuses a sale or a death as a plain edit. Detail: [changelog](hosting3m-workspace/projects/agro-erp/CHANGELOG.md).
* `hotel-erp`: staff screen, payment and reservation fixes, and visible errors when a write is rejected.

## [2026-12-24]

* `hotel-website`: prerendered page, mobile LCP under 1.2 s, accessibility and SEO; the obsolete chat is hidden. A heavy build used up the memory
  of the server that day: [record](hosting3m-workspace/projects/hotel-website/docs/changes/2026-12-24_mejoras-del-sitio.md).
* `agro-erp`: migrations 122 to 124 in production.

## [2026-12-23]

* `hosting3m-site`: WhatsApp 983 471 1729 replaces the previous company number, also in the auto-reply of the contact form (#1461, #1474), and support
  hours are Monday to Friday 9:00 to 17:00 and Saturday 9:00 to 14:00 (#1472).
* New server timer that publishes `hotel-erp`, `agro-erp` and `hotel-website` when `main` changes
  (`docs/ops/panel_autodeploy/`), with a backup before each deploy. The panel's automatic mode does not publish because the
  repository has no webhooks; the documentation that said otherwise is corrected. Installed and
  started on the server on 2026-12-23.
* `hotel-website` loads a fixed version of the Lucide icons (`lucide@1.96.0`) once, instead of `lucide@latest` twice, so its
  icons no longer change without a release.
* `hotel-website`: the room cards and the amenities use their desktop columns again. Tabler 1.8.0 (published 2026-12-01 and
  picked up through `@latest`) added `.grid-cols-*` rules with `!important` that beat Tailwind's; the site now uses
  `@tabler/core@1.7.5`. `hotel-erp` stays on 1.8.5.
* Workspace build tools: `hono` 4.13.28, and `beasties` overridden to `^0.5.5` so that `domutils` resolves to a patched 4.1.x
  without moving to Angular 22. Closes Dependabot alerts 239, 240, 241 and 244. Remove the override with the Angular 22 upgrade.

## [2026-12-21] (third release)

* `hotel-erp` and `hotel-website` load fixed CDN versions of Tabler (`@tabler/core@1.8.5`, `@tabler/icons-webfont@3.31.0`)
  instead of `@latest`. The old icon URL pointed to a file the package no longer has since 3.0.0, so Tabler icons outside the
  new shell were not drawn.
* `hotel-erp`: two empty states of the room board use icons that exist (`ti-building`, `ti-door`).
* Workspace minor and patch updates (#1455).

## [2026-12-21] (second release)

Applied on the VPS by the owner on 2026-12-21 (terminal output): both services `healthy`, uid 1000, read-only root filesystem,
Node 22.24.0. `jwt-service` stays on Node 22 there while the repository `Dockerfile` says Node 24; that upgrade is pending.

### 🔒 Service hardening

* `jwt-service` and `upload-file` run as the unprivileged `node` user with a read-only root filesystem, `/tmp` as tmpfs, all
  capabilities dropped and `no-new-privileges`. `jwt-service` no longer bind-mounts `index.js` and `package.json`: code ships
  in the image. Both compare secrets in constant time (`crypto.timingSafeEqual`).
* `upload-file` rejects executable or script file types (`.html`, `.svg`, `.js`, `.php`, `.exe`, …) with HTTP 415, serves
  files with `nosniff` and a sandboxing CSP, and returns JSON for upload errors (413 above 25 MB).
  Runbook: [`docs/ops/SERVICE_HARDENING_RUNBOOK.md`](docs/ops/SERVICE_HARDENING_RUNBOOK.md) (includes a `chown` of the upload folder).
* Removed obsolete root scripts and compose copies (`backup_*.sh`, `restore_*.sh`, `export_credentials.js`,
  `docker-compose.yml.bak`, `dockercompose.yml.2025.10.19`). They targeted volumes that no longer exist; the daily backup lives in
  [`docs/ops/daily_backup/`](docs/ops/daily_backup/).

### 🐛 agro-erp

* The empty user list uses `ti-user-off`; `ti-users-off` does not exist in the icon font (#1456).

## [2026-12-21]

Released to `main` on 2026-12-21 (#1426). The backend changes are applied on the VPS by hand, as the table says.
**State on the VPS, checked on 2026-12-21** (read-only script, compose folder
`/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose/infrastructure`):

| Change | On the VPS |
|---|---|
| n8n mounts and `fs` builtin (#1412) | Applied: no Plesk dumps or `.env` mount; `NODE_FUNCTION_ALLOW_BUILTIN=crypto` |
| Executions kept 7 days, at most 20,000 (#1413) | Applied |
| pgvector image by digest, 384 MB (#1413) | Applied |
| Healthchecks and CPU limits on n8n, postgres, `jwt-service`, `upload-file` (#1413) | Applied, all four healthy |
| `jwt-service` pool 20 -> 5 (#1413) | Applied |
| `cfdi-service` RFC `&amp;` fix (#1342) | Applied on 2026-12-21 after the release with [`docs/ops/CFDI_RFC_FIX_RUNBOOK.md`](docs/ops/CFDI_RFC_FIX_RUNBOOK.md): container `healthy`, parser checksum `78b7b55a…` inside it; rollback tag `infrastructure-cfdi-service:pre-rfc-amp-20261221` and file `index.js.bak-pre-rfc-amp` kept |
| `fea-signer-service` profile `fea` | Applied by hand on 2026-12-21: profile added to the VPS compose (backup `docker-compose.yml.bak-20261221`), container `n8n-fea-signer` stopped and removed |
| Daily backup job matches the repo copy (#1414) | Functionally yes: only comments differ, and `CFDI_PARENT` resolves to the same path |

The VPS `docker-compose.yml` matched neither `main` nor `develop` (checksum `a27eb4349e3b`). Diff of the same day: the VPS had
newer n8n tuning (1536 MB, `--max-old-space-size=960`, `N8N_CONCURRENCY_PRODUCTION_LIMIT=20`, `N8N_GRACEFUL_SHUTDOWN_TIMEOUT=40`,
`stop_grace_period: 50s`), now copied into the repository; the rest is comments, the postgres `command` written as one line
(same arguments) and the `fea` profile (added on the VPS the same day). `upload-file/docker-compose.yml` matches `develop`.
The backup script and cron entry differ only in comments and in where `CFDI_PARENT` is set (same path): functionally equivalent.

### 🔒 Infrastructure hardening (#1412, #1413)

* `infrastructure/docker-compose.yml`: n8n no longer mounts the Plesk dumps or the stack `.env`, and Code nodes lose `fs`
  access, so a workflow can no longer read them around `N8N_BLOCK_ENV_VARS_INCLUDE`. No workflow in the repository used them.
  Runbook: [`docs/ops/N8N_MOUNTS_HARDENING_RUNBOOK.md`](docs/ops/N8N_MOUNTS_HARDENING_RUNBOOK.md) (checks the production workflows first).
* PostgreSQL moves from `ankane/pgvector:latest` to `pgvector/pgvector:0.8.7-pg15-bookworm` pinned by digest (same major and Debian
  release as the data directory), memory raised from 256 MB to 384 MB with explicit tuning (`max_connections=60`); healthchecks and CPU
  limits on n8n, postgres, `jwt-service` and `upload-file` (`infrastructure/upload-file/docker-compose.yml`); n8n keeps executions
  for 7 days instead of 14, with at most 20,000.
  Runbook: [`docs/ops/COMPOSE_LIMITS_PGVECTOR_RUNBOOK.md`](docs/ops/COMPOSE_LIMITS_PGVECTOR_RUNBOOK.md).
* `jwt-service`: the PostgreSQL pool goes from 20 to 5 connections (`max` in `index.js`), to stay within `max_connections`.
* `fea-signer-service` (paused proposal, not in operation) moves to the compose profile `fea`: `docker compose up`, `build` and
  `deploy.sh` no longer build or start it. A container that already exists is not stopped by this change.

### 💾 Daily encrypted backup versioned (#1414)

* The GPG backup job that lived only on the VPS is now in [`docs/ops/daily_backup/`](docs/ops/daily_backup/README.md) (script, cron entry,
  README), including the CFDI tarball added on 2026-12-20. CI runs ShellCheck on the script.

### 🧾 `cfdi-service`

* The parser decodes an escaped `&amp;` in the `Emisor`/`Receptor` RFC before validating it (#1342), with a test.

---

## [2026-12-19]

### 📚 Suite documentation aligned with the code

* Root `README.md`: the workspace has 9 Angular projects (5 applications and 4 libraries); added `ui-rfid-scanner` (module 17),
  the backend microservices (`jwt-service`, `cfdi-service`, `fea-signer-service`) and the support workflows (`00-global-error-handler`,
  `08-public-booking-engine`). Updated the audit date, `hotel-erp` v0.12.0, the disabled reviews of `hotel-website` and the links of
  modules 01 and 06 to the README of each workflow folder.
* Root `CLAUDE.md`: four shared libraries, `ui-rfid-scanner` and `microservices/` in the module map, and the real Node base image of
  each backend service.
* Pending: no caller of `fea-signer-service` was found in the repository.

### 📖 Project documentation

* `hotel-erp`: documentation rewritten in Spanish and aligned with the code, hand-off guide and starter prompt (#1397 to #1399).
* `agro-erp`: phase 1 improvements and manual deploy documented (#1400); hand-off guide, starter prompt and the read-only
  `database/migrations/migration_status_check.sql` (#1401).
* READMEs for `jwt-service` and `fea-signer-service` (#1403) and for the `v6` contact, plans and news workflows (#1405); unreleased
  changes recorded in the changelogs of the shared libraries and `hotel-website` (#1404).

### 🔒 Security

* `hotel-erp` and `ui-pdf-export`: real financial figures and a client name removed from the public documentation (#1396).

### 🔧 Release flow

* A `develop` → `main` release needs a `main` → `develop` sync PR first when the previous release left its merge commit only on `main`
  (#1407 and #1408, before releases #1406 and #1409).
* CI on a pull request from a fork waits for a maintainer's approval in the Actions tab (seen on #1342).

---

## [2026-12-18]

### 🌐 hosting3m-site: Jornada, product and service pages

* Added `/jornada` (with the STPS calendar calculator and an illustrative admin panel), `/erp-hotelero`, `/agro-erp`, the service pages
  `/paginas-web-merida`, `/automatizacion-con-ia` and `/vps-administrado`, the article `/registro-electronico-de-jornada-laboral-2027`, the
  problem-first home selector and the 5-question diagnosis, with per-page JSON-LD and consent-gated GA4 conversion events.
  PRs #1343 to #1385; record in
  [`hosting3m-workspace/projects/hosting3m-site/docs/changes/2026-12-18_jornada-and-service-pages.md`](hosting3m-workspace/projects/hosting3m-site/docs/changes/2026-12-18_jornada-and-service-pages.md).
* Legal facts behind the Jornada copy (phased STPS register; 46-hour limit for all from 2027-01-01) in
  [`docs/content/jornada-legal.md`](hosting3m-workspace/projects/hosting3m-site/docs/content/jornada-legal.md).

### 📢 Omnichannel social: Jornada campaign

* Added `workflows/04-omnichannel-social/campaigns/jornada-2026/` (8 posts, 18 Dec 2026 to 14 Jan 2027; sanitized template, import builder, tests, runbook). PRs #1352 and #1385.

### 🔧 Release flow

* The branch rulesets "Protect develop" and "Protect main" are active; documented the sync PR `main` → `develop`, the checks wait and the
  fetch-before-deploy step (`docs/ci/BRANCH_PROTECTION.md`, `hosting3m-site/docs/deploy/README.md` section 3.0). Releases now take all of
  `develop` by default; cherry-picks only when another app's work is not ready (approved by the owner, root `CLAUDE.md`).

---

## [2026-11-27]

### 🌐 hosting3m-site (public marketing site)

* Added the `hosting3m-site` Angular 21 application, the public Hosting3M site that replaces the Sitejet export. First commit `8d2cba6` (2026-11-20); last site commit
  before this entry `df5852c` (2026-11-23). Work is merged to `develop` and reached `main` through the release merges #1154 (`7f9b0ca`, 2026-11-22) and #1159 (`16454b0`, 2026-11-23).
* The site calls three public n8n webhooks (`v6/contact`, `v6/news`, `v6/plans`); the exports of the `v6/plans` and `v6/contact` workflows are under `workflows/02-leads-contact/v6/`.
* Production builds fail on pending `TODO_` tokens and on legal review markers (`check-todo`, `check-legal-markers`, both with tests and run in CI).
* The production go-live on 2026-11-23 was reported by the owner and is not verifiable in the repository.
* Added the change record
  [`hosting3m-workspace/projects/hosting3m-site/docs/changes/2026-11-27_hosting3m-site-rebuild-and-launch.md`](hosting3m-workspace/projects/hosting3m-site/docs/changes/2026-11-27_hosting3m-site-rebuild-and-launch.md).

### 🔧 Git-based deploy for hosting3m-site

* Added the `hosting3m-site artifact` GitHub Actions workflow: on push to `develop` or `main` it runs the tests and both guards, builds, and force-pushes only the built output
  (plus `SHA256SUMS` and `BUILD_INFO`) as an orphan commit to `deploy/beta` or `deploy/prod`. Third-party actions are pinned to commit SHAs.
* Added `docs/deploy/deploy-site.sh`, a server-side script template (checksum verification, tar backup, `rsync` without `--delete`, rollback command), with stubbed tests and
  ShellCheck in the CI "Shell checks" job.
* Added the deploy runbook `hosting3m-workspace/projects/hosting3m-site/docs/deploy/README.md` and updated the cutover runbook, the project `CLAUDE.md` and `README.md`.
* Registered `hosting3m-site` in the root `README.md` (8 Angular projects: 5 applications and 3 libraries) and described both frontend deploy models in the root `CLAUDE.md`.

---

## [2026-11-04]

### 🔧 Agro ERP CI

* Extended CI to build Agro ERP and run its unit tests (#962, #963). The runner generates
  a placeholder Agro ERP environment file; unit tests run on Node 22.

---

## [2026-11-02]

### 🔧 Dependency updates and deployment tooling

* Configured Dependabot to check dependencies weekly on Mondays, target `develop`, use the
  `chore(deps)` commit prefix, and keep at most three open pull requests per ecosystem.
* Angular packages are grouped separately from other minor and patch updates. Major updates
  to Angular, TypeScript, RxJS, `zone.js`, and Vitest are ignored and handled manually.
* Rebuilt the `upload-file` and `jwt-service` containers on Node 22 with `npm ci` and the
  Dependabot dependency bumps.
* Reworked `deploy.sh` as a service-scoped deploy script (`./deploy.sh [--yes] <service>...`)
  with a confirmation prompt, a pre-deploy image tag, and printed rollback commands.
* Added a CI "Shell checks" job for ShellCheck and the stubbed deploy-script tests.
* Added an n8n workflow deployment runbook with production comparison, publish verification,
  and rollback steps.
* Added working rules for automated contributors, covering branch hygiene, local environments,
  tests, pull requests, and commits.
* Added an Agent workflow consistency CI job that fails if its `develop` baseline cannot be resolved.

---

## [2026-11-01]

### 🔧 Mantenimiento de producción y verificación

* Removed the unused scraper-service microservice and its compose entry (#922).
* Added GitHub Actions CI for v5 CRUD tests, CFDI service tests, and workspace builds of
  `ui-pdf-export`, `dashboard`, and `hotel-website` (#921). The workflow generates
  placeholder environment files on the runner for `dashboard` and `hotel-website` because
  their real environment files are git-ignored.
* Updated the `upload-file` and `jwt-service` Docker builds from `node:18-alpine` to
  `node:22-alpine`, using `npm ci --omit=dev` with the committed lockfiles and a minimal
  `.dockerignore` in each service (#923). No application code or dependency versions
  changed.
* Se actualizaron en producción las dependencias de los servicios `upload-file` y `jwt-service`
  a las versiones corregidas que ya estaban en `main`, reconstruyendo sus imágenes. No hubo
  cambios de código. Se verificaron la subida, la lectura y la autenticación de `upload-file`
  y el inicio de sesión de dashboard y Agro ERP.
* Los archivos de infraestructura del repositorio (`Dockerfile.n8n`, `docker-compose.yml`,
  `update_n8n.sh`) se sincronizaron con la configuración de producción, y `cfdi-service`
  fija Node 20 con `node --test` (#902, #903).
* Se completaron las pruebas en vivo del flujo de facturas CFDI por Chat Web (sin archivo,
  PDF, duplicado, rol `EDITOR` y vista previa abandonada). Ver
  `hosting3m-workspace/projects/agro-erp/database/migrations/091_093_RUNBOOK.md`.

### 🔄 Hotel workflow, database, and workspace changes

* The hotel website hides the guest reviews section until the public reviews endpoint is enabled.
* The hotel website now displays only approved guest reviews.
* The `v5/CRUD` workflow now returns a clean 403 response for denied requests.
* The `v5/CRUD` workflow now derives the company for each hotel operation (`getall`,
  `getone`, `insert`, `update`, and `delete`) from the verified token. It rejects tokens
  without a valid company with `403 NO_TENANT` and denies tables without a company mapping.
  Hotel data belongs to company 1.
* Migration 094 adds `hotel_maintenance_tickets.id_company` with a foreign key and index;
  094 and 095, which removes the default, were applied on 2026-11-01 after the updated
  `v5/CRUD` workflow was live and verified. See
  `hosting3m-workspace/projects/agro-erp/database/migrations/094_095_RUNBOOK.md`.
* In `hosting3m-workspace`, `qs` resolved to `6.17.1` and `@hono/node-server` to `2.1.5`;
  the `minimatch` override is `^11.0.1`. There are no open Dependabot alerts.
* `hotel-website` builds with Tailwind CSS v4 through `@tailwindcss/postcss`, configured in
  `.postcssrc.json`. `src/styles.css` uses `source(none)`, `@config`, and `@source`, with
  compatibility rules for the v3 default border color and `shadow-sm`; the eco/tierra
  tokens in `tailwind.config.js` remain unchanged. Build:
  `npx ng build hotel-website --configuration production`.

---

## [2026-10-31]

### 📚 Sincronización de documentación raíz y del workspace

* Se alinearon el inventario del README raíz y los estados de los proyectos Angular:
  Agro ERP v1.20.0, hotel público con reserva deshabilitada por kill switch y PistaHielo
  como legacy/fuera de producción.
* Se documentó la separación entre los gateways CRUD utilizados por los proyectos del workspace.
* `CONTRIBUTING.md` y `CLAUDE.md` comparten los mismos Conventional Commit types y el mismo
  gate de despliegue: `main` se despliega manualmente por Plesk con git; el backend
  se despliega manualmente en el VPS con runbook, verificación y rollback.
* La documentación registra la finalización de la actualización de credenciales el
  2026-10-25, sin incluir detalles operativos.
* Facturas CFDI 4.0 por chat web en Agro ERP: migraciones 091-093, servicio `cfdi-service`,
  herramientas MCP `preview_expense_invoice` / `register_expense_invoice` y adjuntos en
  `ui-chat`. Ver `hosting3m-workspace/projects/agro-erp/docs/FACTURAS_CFDI.md`.

---

## [2026-10-25]

### 🔐 Rotación de `JWT_SECRET` e `INTERNAL_SECRET` (solo operación, sin versión de código)

La actualización de credenciales de servicio en LOCAL y producción se completó el 2026-10-25.
Las sesiones abiertas se cerraron; los detalles operativos de credenciales no se incluyen aquí.

---

## [2026-08-15]

### 🔐 jwt-service: cierre de brecha en `/verify-token` y rotación de secretos

> **Alcance de esta entrada:** `jwt-service` y `upload-file` (infraestructura compartida).
> Continuación directa de la entrada `[2026-08-14]` — separada por fecha real, no por
> tamaño del cambio, siguiendo la convención fijada en ella.

* **`/verify-token` ahora valida `internal_secret`.** El nodo n8n `Verify Token` ya mandaba
  este header desde antes; el endpoint lo recibía y lo ignoraba por completo. Cualquier
  llamador con cualquier JWT válido podía antes preguntar "¿es válido este token?" sin
  restricción sobre quién preguntaba. Ahora exige el mismo secreto interno que ya usan
  `/generate-token` y `upload-file`.
* **Corregido un bug de "fail open" no relacionado, encontrado al revisar el archivo.**
  `/generate-token` comparaba `internal_secret !== INTERNAL_SECRET` sin verificar antes que
  la variable de entorno existiera — si `INTERNAL_SECRET` no estuviera configurada,
  `undefined !== undefined` es `false`, y la validación pasaría en silencio para cualquier
  llamador que simplemente omitiera el campo. Sin evidencia de que se haya explotado nunca
  (la variable ha estado configurada en ambos ambientes todo este tiempo), pero sin ninguna
  red de seguridad ante un despliegue mal configurado en el futuro. Se agregó el mismo
  chequeo de arranque fail-closed que ya tenía `upload-file`.
* **`INTERNAL_SECRET` rotado por segunda vez.** La rotación confirmada en `[2026-08-14]`
  resultó incompleta: cubrió producción, pero el `.env.local` del espejo local seguía con
  el valor ya comprometido. Rotado correctamente esta vez en ambos servicios y ambos
  ambientes, verificado con una prueba funcional que nunca requiere copiar el secreto a
  ningún lado — genera un JWT de prueba y lee las variables directo de `process.env` dentro
  del propio contenedor.
* **Corrección de higiene en `.gitignore`:** la regla `*.bak-*` agregada durante este
  trabajo se había concatenado sin salto de línea a la regla anterior, reduciendo su
  alcance real a `infrastructure/n8n_data/executions/*.bak-*` en vez de aplicar a todo el
  repositorio. Un archivo `.bak` de esta misma sesión estuvo a punto de subirse por
  accidente antes de detectarlo.

---

## [2026-08-14]

### 🚚 Agro ERP: Motor de Movimientos SENASICA-REEMO & Endurecimiento de Almacenamiento

> **Alcance de esta entrada:** cubre únicamente el módulo `agro-erp` y la infraestructura
> compartida que se tocó junto con él (`core-auth`, `upload-file`, `jwt-service`). **No
> cubre** cambios que puedan haber ocurrido en el mismo periodo en otros módulos de la suite
> (hotel, pista de hielo, orquestador social, etc.) — si los hubo, agregar una sección
> aparte antes de dar esta entrada por completa.
>
> Corresponde a las versiones internas `agro-erp` **v1.9.0 → v1.10.0** (ver
> `agro-erp/README.md`/`CLAUDE.md` para el detalle técnico, migraciones 010–049) y
> `core-auth` **0.0.1 → 0.0.2**.

#### 🏛️ Registro Normativo SENASICA-SINIIGA (equivalente interno: agro-erp v1.9.0)
* Multi-UPP por tenant, propiedad por fierro independiente de ubicación física, dictámenes
  de hato libre con exención de la ventana de 60 días TB/BR, linaje materno con herencia
  automática de fierro.

#### 🐄 Motor de Movimientos SENASICA-REEMO (equivalente interno: agro-erp v1.10.0)
* Reglas de movimiento UPP↔PSG confirmadas contra reglas de negocio reales del cliente
  (16 filas, antes borrador sin desplegar). `PSG → UPP` permanentemente prohibido.
* Bitácora de eventos de movimiento con aislamiento multi-tenant fail-closed.
* Cadena documental de cumplimiento (guía REEMO, Certificado Zoosanitario, constancia GBG,
  permiso de internación estatal, cesión de derechos) enlazada a cada movimiento.
* Historial automático de identificadores del animal (arete, fuego, chip) vía trigger.

#### 🔐 Endurecimiento de `upload-file` (infraestructura compartida de la suite)
* El microservicio de almacenamiento propio (`upload-service`/`upload-file`, lanzado
  originalmente en `[0.9.0]` como parte de "Sovereign Media Service") pasó de ser
  público y sin autenticación a exigir JWT o secreto interno compartido, reutilizando la
  infraestructura de `jwt-service` ya existente en toda la suite.
* `@hosting3m/core-auth` extendido (`apiUrl_upload`) para que el interceptor funcional ya
  existente proteja también las peticiones hacia este servicio — cambio aditivo, no rompe
  a los consumidores que no suben archivos (hotel, pista de hielo).
* ⚠️ **Incidente operativo:** el secreto compartido (`INTERNAL_SECRET`) se expuso en texto
  plano durante el trabajo de endurecimiento. Rotación instruida, pendiente de confirmación
  al cierre de esta entrada — ver `agro-erp/CLAUDE.md`, regla 8, para el detalle y el
  procedimiento correcto de manejo de secretos hacia adelante.

---

## [1.6.0] - 2026-06-18

### 🌾 Agro ERP & Multi-Domain Architecture (Suite Evolution)
Esta liberación marca la transición del módulo vertical `cattle-dashboard` hacia una plataforma agroindustrial horizontal (`agro-erp`), consolidando la resiliencia del Monorepo Angular y la flexibilidad del motor Meta-CRUD.

* **Arquitectura Orientada a Características (Feature-Driven):** Reestructuración del workspace Angular para soportar Carga Diferida (*Lazy Loading*) estricta entre los dominios `features/livestock` y `features/agriculture`, garantizando un cliente web ultra-ligero.
* **Context Switcher Defensivo:** Actualización de la librería `@hosting3m/core-auth` e inyección de *Signals* computadas en el layout principal. El sistema ahora evalúa dinámicamente el `business_type` y la columna `industry` para enrutar de forma segura entre "Ganadería" y "Plantaciones", previniendo colapsos visuales ("Ghost Town Effect").
* **Soberanía de Datos Híbrida:** Despliegue de esquemas de datos `JSONB` en PostgreSQL (`agriculture_telemetry`) orquestados vía n8n, permitiendo ingestar formatos variables de drones agrícolas sin requerir endpoints dedicados.
* **Standalone UI-Chat (Bugfix):** Corrección arquitectónica en la librería compartida `@hosting3m/ui-chat`. Se ajustó el selector estricto a `<lib-ai-chat>` y se purgaron etiquetas huérfanas (`NG5002`, `NG8113`), restaurando la disponibilidad del Agente IA en toda la suite.

---

## [1.5.0] - 2026-06-02

### 🏢 Arquitectura Multi-Tenant & 🤖 AI Zero-Hallucination (Suite Core Update)
Esta liberación representa una actualización estructural transversal (Cross-Cutting) en la suite, abstrayendo la seguridad a nivel monorepo y certificando los protocolos de grado empresarial para los Agentes IA.

* **Librería `@hosting3m/core-auth`:** Extracción de toda la lógica de autenticación (Guards, Interceptors, Services) hacia una librería Angular centralizada. Implementación de un *Context Switcher* reactivo (Signals) que orquesta el ruteo de usuarios con acceso a múltiples unidades de negocio (ej. Rancho y Hotel).
* **Zero-Hallucination Firewall:** Inyección de directivas restrictivas en el *System Prompt* del Agente IA (`v6_ai_chat_cattle`) para prohibir la inferencia algorítmica de parámetros faltantes y mitigar la inyección de datos "basura" (GIGO).
* **Anti-Jailbreak Protocol (Human-in-the-Loop):** Implementación de un candado estricto de doble confirmación (Sí/No) que bloquea el `Tool Calling` del LLM ante instrucciones autoritarias, garantizando la supervisión humana en cada escritura transaccional.
* **MCP Strongly Typed Schemas:** Refactorización del Servidor MCP (`v6_MCP_Server_Cattle`) implementando casting determinista (`$fromAI`) para asegurar el tipado fuerte hacia PostgreSQL y corrección del desfase de columnas mediante `CURRENT_TIMESTAMP`.
* **Data Pipeline Resilience:** Programación defensiva con operadores RxJS (`catchError`, `map`) en las llamadas al MetaCRUD, previniendo colapsos de UI (`TypeError`) al desenvolver cargas útiles (payloads) anidadas.

---

## [1.3.0] - 2026-05-21

### 🐄 Ganadería Digital: BI Engine & Clinical Metadata
Integración oficial del módulo ERP para el sector agropecuario, enfocado en trazabilidad bovina, biometría y reproducción inteligente.

* **SQL Analytical Engine:** Implementación de Vistas SQL (`vw_cattle_kpi`) para cómputo de Inteligencia de Negocios en el servidor (Server-Side Computation). Cálculo en tiempo real de la Ganancia Diaria de Peso (ADG), Días Abiertos y Tasa de Preñez sin sobrecargar el cliente Angular.
* **Clinical JSONB Persistence:** Refactorización del MetaCRUD para admitir metadata veterinaria dinámica. Los eventos de palpación ahora guardan diagnósticos complejos (días de gestación, condición uterina, ovarios) en una estructura JSON anidada y blindada.
* **Triple Identificación (Censo Biológico):** Soporte en base de datos e interfaz gráfica para manejar la realidad operativa del campo: Arete Visual (SINIIGA), Número a Fuego (Manejo Interno) y Chip RFID (15 dígitos).
* **Reactividad Visual UI:** Implementación de Tabler UI con semáforos biológicos reactivos. El estado de salud ("Óptimo", "Preventivo", "Crítico") se auto-calcula cruzando el historial clínico con el tiempo transcurrido.

---

## [1.2.0] - 2026-03-25

### 🛡️ Dashboard Resilience & Financial Engine (AdminHotel v0.11.0)
Transformación crítica en la capa de datos y lógica de negocio del ERP Hotelero, implementando un escudo estricto contra errores de concurrencia y un nuevo motor de estados financieros.

* **MetaCRUD Error Boundary:** Implementación de un escudo de validación que intercepta falsos positivos (`HTTP 200 OK` con bandera interna `error: true`) desde n8n. Las violaciones de base de datos de PostgreSQL (ej. índices únicos) ahora detienen la ejecución en el cliente, previniendo la desincronización entre el estado físico de la habitación y el *ledger* contable.
* **Soft-Booking & Workflow Evolution:** Arquitectura dual que permite registrar "Cotizaciones" (`pending`) con bloqueo de inventario sin afección fiscal, evolucionando automáticamente a "Reservas Confirmadas" al detectar peticiones de cobro.
* **Bulk Waterfall Payments:** Integración de lógica de pagos en cascada. Permite seleccionar múltiples estancias de un grupo corporativo y distribuir un abono maestro matemáticamente entre todas las reservas.
* **Timezone Armor:** Reemplazo de métodos genéricos de parseo ISO por constructores de tiempo local estricto, erradicando el "bug vespertino" que inhabilitaba operaciones y adelantaba calendarios después de las 18:00 hrs (UTC-6).

---

## [1.1.0] - 2026-03-02

### 🌍 Lanzamiento: Hotel Eco-Website (Public Frontend)
Integración oficial de la Landing Page pública orientada al cliente al ecosistema Monorepo, diseñada para la conversión y atención automatizada.

* **Angular SPA & Tailwind Nativo:** Migración de HTML estático a un proyecto Angular nativo (`projects/hotel-website`). Implementación de Tailwind v3 con compilación JIT, optimizando Core Web Vitals mediante *tree-shaking*.
* **Lead Capture Reactivo:** Conexión directa y segura del formulario de reservas con Webhooks de n8n mediante `HttpClient`, reemplazando el `fetch` tradicional para un inicio de flujo de ventas robusto.
* **Shared AI Concierge:** Inyección de la librería corporativa `@hosting3m/ui-chat` para habilitar el asistente de Inteligencia Artificial directamente en la landing page sin duplicidad de código.
* **Diseño Biófilo (Eco-Boutique):** Implementación de tokens de diseño personalizados, tipografía dual y efectos de *Glassmorphism* alineados con la identidad de la marca.
* **Optimización y Seguridad:** Reducción del tamaño del bundle, SEO dinámico y configuración de políticas CORS estrictas para la comunicación con el orquestador backend.

---

## [0.10.0] - 2026-02-19

### 📄 Documentación Digital & Exportación
Integración de capacidades avanzadas de exportación de documentos en el Dashboard Administrativo.

* **Librería UI PDF Export:** Creación de `projects/ui-pdf-export` para la generación Client-Side de reportes vectoriales (jsPDF + AutoTable).
* **Motor Financiero Fiscal:** Cálculo automatizado de Base Imponible, IVA (16%) e ISH (2%) en las cotizaciones de hospedaje corporativo.
* **Batch Booking UI:** Checkboxes y selección múltiple inteligente para agrupar habitaciones idénticas en un solo folio PDF.

---

## [0.9.0] - 2026-02-18

### 🚀 CloudFree Infrastructure & Distributed Performance

Esta versión consolida la soberanía de datos con el lanzamiento de la infraestructura **Self-Hosted v4** y optimiza radicalmente la experiencia de usuario mediante una **Arquitectura Distribuida**.

#### ☁️ Infraestructura "CloudFree" (Backend & n8n)

* **Sovereign Media Service:** Despliegue de un nuevo microservicio (`upload-service`) en Node.js/Docker para el alojamiento persistente de imágenes, eliminando la dependencia de enlaces temporales externos.
* **Social Orchestrator v4:** Refactorización total del motor de publicación.
* **GenAI Upgrade:** Migración a **OpenAI DALL-E 3** para generación visual de alta fidelidad.
* **Native Graph API:** Implementación de nodos nativos de Instagram/Facebook con manejo de tokens de larga duración.
* **Persistencia Binaria:** Nueva lógica de "Reach Back" en n8n para asegurar la integridad de archivos en flujos complejos.


* **Security Hardening:** Eliminación de credenciales estáticas ("Hardcoded Secrets") en favor de inyección estricta de variables de entorno (`$env`) en todos los workflows críticos.

#### 🏨 AdminHotel Dashboard: Performance & Routing

* **Arquitectura Distribuida:** Transición de un diseño monolítico de Modales a un sistema de **Rutas Hijas (Child Routes)** (`/dashboard/finanzas`, `/dashboard/inventario`), mejorando la separación de responsabilidades.
* **Optimización de TTI (Time-to-Interactive):** Implementación de **Carga Asíncrona Diferida**. El hilo principal prioriza el `Room Rack`, mientras que datos secundarios (CRM, Reservas) se cargan en segundo plano.
* **Centralized Inventory:** Nuevo módulo polimórfico gestionado por `AssetService` que permite administrar activos tanto a nivel Global (Bodega) como Local (Habitación).
* **Smart Services Pattern:** Migración de lógica de negocio compleja (Cálculos Financieros, Balances) desde los componentes hacia **Servicios Reactivos** basados en `Angular Signals`.

---

## [0.8.0] - 2026-02-14

### 🚀 Eco-Hotel Transformation & Workspace Consolidation

Esta versión marca un hito en la madurez del proyecto, transformando el Dashboard de un gestor de reservas a un **ERP Hotelero** y unificando el frontend bajo una arquitectura de **Librerías Compartidas**.

#### 🏗️ Arquitectura de Workspace (Frontend)

* **Refactorización a Monorepo:** Implementación oficial de la librería `@hosting3m/ui-chat`. Se eliminó la duplicidad de código en `dashboard` y `pista-hielo`.
* **Patrón de Inyección de Dependencias:** Desacoplamiento total de los frontends mediante `CHAT_CONFIG_TOKEN`, permitiendo que una misma librería de IA se comporte de forma distinta según el contexto (Hotel vs Pista).
* **Standalone API:** Migración a componentes Standalone puros en toda la suite, eliminando la sobrecarga de `NgModules`.

#### 🏨 AdminHotel: Transformación Eco-Hotel (Fase I)

* **Gestión de CAPEX/OPEX:** Nueva lógica financiera para separar gastos operativos de inversión en remodelación ecológica.
* **Módulo de Mantenimiento:** Sistema de tickets con máquina de estados vinculada al inventario de habitaciones.
* **Inventario de Activos (Assets):** Control de equipos críticos, garantías y ubicación física por habitación.

#### ⛸️ PistaHielo: Integración & Estabilidad

* **Unificación de IA:** Integración de la nueva librería compartida.
* **Fixes Críticos:** Resolución de errores de inyección (`NullInjectorError`) y ajustes de selectores para compatibilidad con la librería del workspace.

---

## [0.7.0] - 2026-02-09

### 🤖 AI Revolution & MCP Protocol

Introducción de capacidades cognitivas avanzadas y estandarización de la comunicación IA-Base de Datos.

#### 🧠 Inteligencia Artificial

* **Protocolo MCP (Model Context Protocol):** Implementación de la arquitectura Cliente-Servidor para que el LLM ejecute herramientas SQL de forma segura.
* **Agentes Especializados:** Despliegue de los asistentes "San José" (Hotel) y "Ops Agent" (Pista) con personalidades y reglas de negocio diferenciadas.
* **RAG & Memory:** Implementación de memoria a corto plazo y búsqueda vectorial mediante `pgvector` para el Hub de WhatsApp.

#### 🛠️ Backend (n8n & DB)

* **Dynamic CRUD Engine v3:** Soporte para persistencia híbrida. Ahora el motor procesa objetos JSONB dinámicos para formularios flexibles de calidad y mantenimiento.
* **Security Hardening:** Rotación de llaves RS256 en el servicio de JWT y validación estricta de roles por modelo de datos.

---

## [0.6.1] - 2026-02-03

### 🛡️ Quality Assurance & Persistence

* **Módulo de Rondines (Hotel):** Implementación de inspecciones digitales con persistencia JSONB.
* **Smart Merge Algorithm:** Lógica de frontend para fusionar esquemas de datos antiguos con nuevas definiciones de formularios.
* **Fix "Midnight Bug":** Corrección en el cálculo de tiempos de renta de patines para turnos que cruzan la medianoche.

---

## [0.6.0] - 2026-01-27

### 📱 Mobile Experience & Accessibility

* **Senior-First Design:** Rediseño de interfaces táctiles con botones de alta visibilidad y layouts simplificados.
* **PWA Capabilities:** Activación de Service Workers para mejorar la persistencia en dispositivos móviles en la Pista de Hielo.
* **Financial Audit:** Inclusión de trazabilidad de descuentos y notas de crédito en los flujos de cobro.

---

## [0.5.0] - 2026-01-13

### 🧱 Core Architecture Release

* **Auth Gateway v2:** Lanzamiento del microservicio centralizado de seguridad basado en Node.js.
* **Omnichannel Social:** Orquestador de publicaciones para X, LinkedIn y Facebook con lógica de idempotencia.
* **News Curator:** Primer motor de ingesta de noticias con filtrado semántico y generación de imágenes IA.

---

## [0.1.0] - 2025-12-20

### 🎉 Initial Infrastructure

* Despliegue de la arquitectura de contenedores Docker.
* Configuración inicial de PostgreSQL con extensiones vectoriales.
* MVP de flujos de contacto y automatización básica de leads.

---

## 📦 Authors

**Francisco Jesus Pérez Pimienta**
*Senior Systems Architect & Project Lead*

---

*Built with the assistance of AI-powered development tools.*