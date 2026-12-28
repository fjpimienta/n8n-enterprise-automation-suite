# hosting3m-site: Hosting3M public marketing site

Angular 21 (standalone, Signals), Tailwind CSS v4 (CSS-first tokens in `src/styles.css`; no `tailwind.config.js`).
Replaces the Sitejet export at https://hosting3m.com. Public, static, client-side only.
There is no beta environment (removed 2026-11-27, reported by owner); `docs/deploy/README.md` section 9 says what recreating one takes.

## Hard rules
- The browser only calls three public endpoints on the n8n host: `POST {apiBase}/v6/contact` (`core/contact.ts`), `POST .../v6/news` (`core/news.ts`) and
  `POST .../v6/plans` with body `{}` (`core/plans.ts`). `apiBase` is `RUNTIME.apiBase` in `core/runtime-config.ts`.
  Never request JWTs, never call `genera-token`, never call `/crud/...`, never query a database.
- Tenant context is fixed on the server (`id_company = 1`). Never send or trust a tenant id from the browser.
- No secrets in the repo or the build. Only the public Turnstile sitekey is allowed.
- Never render remote strings with `innerHTML`; use Angular bindings and validate `http/https` URLs.
- Do not touch `hotel-website`, n8n, `jwt-service`, Docker, Plesk or Cloudflare from this app.
- `/webcard` and `/g` are Sitejet asset folders on the server: no routes, no redirects, never deployed, never deleted.
- Code, comments, commits in English; UI copy in es-MX.

## Content rules
- No invented prices, clients, testimonials, certifications or SLA claims. "uptime", "24/7" and "enterprise security" stay out until an SLA exists.
  Unapproved copy stays `TODO_*` (the production build fails on it).
- n8n: say that Hosting3M builds and manages the flows. Never offer n8n itself or access to its editor: its license restricts hosting it for clients who edit
  workflows (license FAQ read on 2026-12-24; the owner reported that day that no client can edit). The catalog plan name "n8n administrado" comes from the API.
- No third-party logos. Only the owner's own brand assets and photo are used.
- Demo screens (`data/systems-demo.ts`) use fictitious data and are labeled **"Ejemplo ilustrativo"**; they never call an ERP API.
- Contacts, legal entity, address and hours come only from `core/business.ts` (single source; `LEGAL_LAST_UPDATED` is the publication date of the legal texts).
  Two WhatsApp numbers (owner decision, 2026-12-27): `phone` is the company's and is used everywhere; `founderPhone` is the owner's own, only on `/fjpimienta`, for sales and consulting.
- The invoicing-claim section (`data/cfdi-claim.ts`) stays hidden until that service exists.
- New or changed copy that the owner has not reviewed carries a `// MARKETING-REVIEW: <what>` comment in `data/*.ts` (or `app.routes.ts`). It is a plain comment: no guard checks it and it never
  reaches the build. Remove it only when the review is done. The owner reviewed all marked copy on 2026-12-24, so none remained in `src/app` that day.

## Legal pages and the guard
- Routes `/aviso-de-privacidad`, `/politica-de-cookies`, `/terminos-y-condiciones` (title "Condiciones de servicio") and `/eliminardatosusuarios` render structured data in
  `src/app/data/legal/*.ts` through one `LegalPage` component. Legacy URLs are redirected by `docs/nginx-legacy-redirects.conf`.
- Unreviewed legal text carries an editorial marker (`[VERIFICAR]`, `[DECIDIR]`, `[REVISAR]`, `[FECHA DE PUBLICACIÓN]`). `scripts/check-legal-markers.mjs` makes a **production** build fail while one is
  in the output (beta/development only warn); `scripts/check-todo.mjs` does the same for `TODO_` tokens. Both have tests and run in `build.mjs` and in CI. Never weaken them to get a build through.
- Changing legal text, contacts or the entity needs a new legal-date review (`LEGAL_LAST_UPDATED`). The legal text was reviewed and published by the owner (reported by owner, 2026-12-21; not verifiable in the repo); `LEGAL_LAST_UPDATED` is `24 de diciembre de 2026` (Jornada terms added, approved by the owner).
- Analytics is consent-gated (`core/consent.ts`, Consent Mode v2 default denied; only `analytics_storage` is granted on Accept). Do not add any tag or script that loads before consent.

## Plans (catalog) and the snapshot
- Plans and prices come from the public catalog `POST /v6/plans`. `scripts/fetch-plans.mjs` writes `src/app/data/plans-snapshot.json` at build time (never fails the build; an empty answer,
  an error or a timeout keeps the committed file) and the app refreshes it once after hydration. `data/plans.json` only holds the quote cards shown while the catalog is empty.
- Never write a price in a template or data file, and never invent one.
- Refreshing the snapshot is a **reviewed commit of its own** (`chore(hosting3m-site): refresh the plans snapshot ...`), made before a release (`docs/phase-4/cutover-runbook.md`, section 6).
  Read the script's message: "keeping the committed snapshot" means you did not get fresh data.
- CI never fetches the catalog: it sets `PLANS_SKIP_FETCH=1`, builds from the committed snapshot and fails if the build changes it. Use `PLANS_SKIP_FETCH=1` for any local build that should not touch the file.

## Pages and where their copy lives (2026-12-18)
- Routes and per-route `title`/`data.description` are in `app.routes.ts`; `core/seo.ts` applies title, description, canonical and `og:*`.
  Keep page data out of `core/seo.ts`, `app.routes.ts` and `layout/*`: they are in the initial bundle (see "Bundle budget").
- `/` home (`pages/home.*`): hero with problem-first selector (`sections/service-picker.*`, `core/picker.ts`), `#sistemas` tabs
  (`sections/systems-demo.*`, `data/systems-demo.ts`, mocks in `sections/demo-mock.html`), `#diagnostico` 5-question diagnosis
  (`sections/diagnosis.*`, `data/diagnosis.ts`, `core/diagnosis.ts`), plans, FAQ, news and contact.
- `/jornada` (`pages/jornada.*`, copy in `data/jornada.ts`): STPS calendar calculator (`sections/jornada-calendar.ts`), admin panel sample
  (`pages/jornada-panel-mock.ts`), FAQ rendered and published as FAQPage JSON-LD from the same data.
- `/erp-hotelero` and `/agro-erp` (`pages/hotel-erp.*`, `pages/agro-erp.*`, copy in `data/hotel-erp.ts`, `data/agro-erp.ts`).
- Service pages `/paginas-web-merida`, `/automatizacion-con-ia`, `/vps-administrado`: one `pages/service-page.*` component, copy in
  `data/service-pages.ts`, paths in `data/service-paths.ts` (kept apart so the router does not pull the copy into the initial bundle).
- Consulting (asesoría, 2026-12-21): service page `/asesoria-tecnologica-merida` (same component; its own `steps`) and the "Asesorías" block on
  `/fjpimienta`, both from `data/profile-consulting.ts`.
  No price, format, clients or delivery times until the owner approves them; it is technology consulting, never legal, tax or labor advice.
- Articles live at top-level slugs, never under `/noticias/` (the server answers 410 there; the home "Noticias" block comes from the n8n news API).
  Metadata (and the Article JSON-LD) in `data/articles/index.ts`, body in `data/articles/<slug>.ts`. First one: `/registro-electronico-de-jornada-laboral-2027`.
- `public/sitemap.xml` and `public/robots.txt` are hand-maintained: add every new route and update `lastmod` whenever a page changes
  (and the article `dateModified` with it).
- `public/images/social/jornada/` holds the 8 images of the Jornada social campaign
  (`workflows/04-omnichannel-social/campaigns/jornada-2026/`); the campaign links to `/jornada`, the article, `#jornada-panel`,
  `#jornada-calendar-title` and `/#diagnostico`. Do not rename those ids or paths without updating `posts.json` (`build_import.py` rejects a path or id the site does not have).

## Jornada content rules
- No price on the site (owner decision, 2026-12-16): the CTA asks for a quote by WhatsApp. The billing model without amounts may be shown
  (per active person per month, 12-month contract, fixed price).
- Features in development are labeled "en desarrollo" and never promised; move one out of the roadmap only when the owner confirms it is in production.
- Legal facts (dates, exemptions, sources) follow `docs/content/jornada-legal.md`. The electronic register is **phased** by company size; the
  46-hour weekly limit applies to all employers from 2027-01-01. Never write that the register is mandatory for everyone on 2027-01-01.

## Analytics events
- GA4 (`G-MVJRDZ7TD8`) loads only after consent. Send events only through `ConsentService.track()` (`core/consent.ts`), which drops them before consent.
- Events: `whatsapp_click` (global listener on `wa.me` links, `link_id` = the link `data-testid`), `generate_lead` (contact form success, with the
  service), `need_select` / `need_cta` (home selector), `diagnosis_complete`, `jornada_calendar` (company size).
  Marking key events (`whatsapp_click`, `generate_lead`, `diagnosis_complete`) is done by the owner in GA4, not in code.

## Lessons (do not repeat)
- Do not use `DatePipe`, `CurrencyPipe` or any pipe with a locale (`es-MX` locale data is not registered: NG02100, which blanked the contact
  section in 2026-12, PR #1362). Format with `Intl` (see `core/plans.ts`, `formatNewsDate`).
- No inline `style` attributes: the CSP forbids them and a test fails on them. Use Tailwind classes.
- Home sections alternate dark and light surfaces; a block nested inside another surface is a `div`, not a new `section` (as `#diagnostico`).
- All JSON-LD (home included) is added by the page itself (lazy chunk) with `publishJsonLd()` (`core/json-ld.ts`), not by `core/seo.ts`.
- Bundle budget: the initial bundle warning is 360 kB (error 450 kB). It went from 384.85 kB to 355.41 kB on 2026-12-24 by moving
  each page's JSON-LD to its page and the Jornada WhatsApp text to `data/jornada-whatsapp.ts`. One constant imported from a page's data file by
  the shell (`app.ts`, `layout/*`, `core/seo.ts`, `app.routes.ts`) pulls that whole file in: put shared constants in a small file of their own.
  Do not grow it and do not raise the budget; prefer lazy pages and data files that only the page imports.

## Commands (from `hosting3m-workspace/`)
- Install: plain `npm ci` (no `--legacy-peer-deps` since #1158).
- `ng serve hosting3m-site`
- `npm test -- hosting3m-site --watch=false` (the plain-Node guard tests: `node --test projects/hosting3m-site/scripts/check-todo.test.mjs` and `.../check-legal-markers.test.mjs`)
- Official build (off the VPS): `PLANS_SKIP_FETCH=1 node projects/hosting3m-site/scripts/build.mjs --configuration production|beta|development`
  (output: `dist/hosting3m-site/browser/`). `production` FAILS on any `TODO_*` token or legal marker; `beta`/`development` warn.
- `ng serve` uses `runtime-config.development.ts`: the API is simulated (CORS only allows the production origin and, historically, the beta one).
- Deploy-script tests (from the repo root): `bash tests/deploy/test_deploy_site.sh` and `bash tests/deploy/test_auto_deploy.sh` (not as root); ShellCheck covers the scripts in `docs/deploy/`, `scripts/package-artifact.sh`, `scripts/verify-live.sh` and the tests.

## Deploy flow (git-based; details in `docs/deploy/README.md`)
- Release `develop` → `main` with the branch rulesets in force (PR required on both, strict checks on `main`): `docs/deploy/README.md`, section 3.0.
- GitHub Actions (`.github/workflows/hosting3m-site-artifact.yml`) runs on push to `main` only: tests, both guards, production build, then force-pushes **only the built output**
  (plus `SHA256SUMS` and `BUILD_INFO`) as an orphan commit to `deploy/prod`.
- Never commit to `deploy/*` by hand and never put source or secrets on those branches.
- The hosting panel pulls the artifact branch in **manual** mode into a staging directory; its one-line post-deploy action calls the root-owned `deploy-site.sh` (template in `docs/deploy/`,
  installed by hand, never run from the repo). It verifies the checksums, backs up the docroot, copies with `rsync` **without `--delete`** (excluding `/webcard` and `/g`) and prints the rollback.
- Production only: the owner fetches **and then** deploys `deploy/prod` in the panel (a deploy without a fresh fetch copies the previous artifact), runs the script as a dry run,
  checks that `BUILD_INFO` shows the new commit, then runs it with `--apply`. The build and the site tests run in CI; the dry run shows what would change. The manual `rsync` of the cutover runbook is the fallback.
- Automatic deploy (installed by the owner on 2026-12-21): a server timer runs `docs/deploy/auto-deploy.sh`, which calls the same `deploy-site.sh` and restores the backup if the copy fails;
  the CI job `verify-live` then purges the CDN. Once installed, a merge to `main` publishes with no other step. Install, pause and rollback: `docs/deploy/README.md`, section 10.
- The panel's Git for `hotel-website`, `agro-erp` and the dashboard works differently (build of `main` on the VPS, see `docs/ops/panel_autodeploy/`); see section 7 of `docs/deploy/README.md`.

## Docs
- `docs/HANDOFF.md` (handoff guide for a new maintainer of this site, in Spanish) and `docs/STARTER_PROMPT.md` (first prompt for their assistant). Update both when the release flow or the list of accesses changes.
- `docs/changes/2026-12-28_contact-numbers-and-hours.md` (latest: WhatsApp numbers and support hours).
- `docs/changes/2026-12-21_consulting-and-docs-status.md` (consulting page, legal date, and the verified status of every older pending item; start here).
- `docs/changes/2026-12-18_jornada-and-service-pages.md` (December change record: Jornada, articles, product and service pages, diagnosis, GA4,
  release flow with the branch rulesets) and `docs/content/jornada-legal.md` (legal facts and sources for Jornada copy).
- `docs/changes/2026-11-27_hosting3m-site-rebuild-and-launch.md` (change record), `docs/deploy/README.md` (git-based deploy runbook), `docs/deploy/deploy-site.sh` (server script template) and `docs/deploy/cloudflare.md` (zone settings read on 2026-12-21 and the differences to resolve).
- `docs/phase-1-report.md`, `docs/phase-2/report.md`, `docs/phase-2/TODO.md` and `docs/phase-3/TODO.md` (historical pending lists, closed on 2026-12-21); `docs/phase-3/beta-runbook.md` (historical beta deploy);
  `docs/phase-4/cutover-runbook.md` (production cutover); `docs/nginx-*.conf` (manual paste in Plesk; the redirects and security-headers files match the live production directives, enforcing CSP included, as pasted by the owner on 2026-12-24; change the panel and the files together).
