# hosting3m-site

Public site for Hosting3M (VPS, managed n8n, domains and email, open-source automation suite, and the Jornada, hotel ERP and Agro ERP systems).
See `CLAUDE.md` for rules and commands, and `docs/` for per-phase reports and runbooks.

Pages: `/` (home with `#sistemas` and `#diagnostico`), `/jornada`, `/erp-hotelero`, `/agro-erp`, `/paginas-web-merida`, `/automatizacion-con-ia`,
`/vps-administrado`, `/asesoria-tecnologica-merida`, `/registro-electronico-de-jornada-laboral-2027` (article), `/portfolio`, `/fjpimienta` and the legal pages. The list of URLs
Google gets is `public/sitemap.xml` (hand-maintained).

- **Handoff guide** (for a new maintainer: reading order, accesses to hand over, how to work, first day) and starter prompt: [`docs/HANDOFF.md`](docs/HANDOFF.md), [`docs/STARTER_PROMPT.md`](docs/STARTER_PROMPT.md)
- Change record (rebuild and launch, 2026-11-20 to 2026-11-27): [`docs/changes/2026-11-27_hosting3m-site-rebuild-and-launch.md`](docs/changes/2026-11-27_hosting3m-site-rebuild-and-launch.md)
- Change record (Jornada, product and service pages, diagnosis, analytics, release flow; 2026-12-16 to 2026-12-18): [`docs/changes/2026-12-18_jornada-and-service-pages.md`](docs/changes/2026-12-18_jornada-and-service-pages.md)
- Change record and status of every older pending item (consulting page, legal date; 2026-12-21): [`docs/changes/2026-12-21_consulting-and-docs-status.md`](docs/changes/2026-12-21_consulting-and-docs-status.md)
- Change record (WhatsApp numbers and support hours; 2026-12-23 to 2026-12-28): [`docs/changes/2026-12-28_contact-numbers-and-hours.md`](docs/changes/2026-12-28_contact-numbers-and-hours.md)
- Legal facts and sources behind the Jornada copy: [`docs/content/jornada-legal.md`](docs/content/jornada-legal.md)
- Git-based deploy and the `develop` → `main` release flow (CI builds the artifact on `main` and publishes `deploy/prod`; server script, rollback; production only): [`docs/deploy/README.md`](docs/deploy/README.md)
- Cloudflare zone settings (read 2026-12-21) and the differences with the runbook: [`docs/deploy/cloudflare.md`](docs/deploy/cloudflare.md)
- Production cutover runbook (Cloudflare, headers, SEO, smoke tests): [`docs/phase-4/cutover-runbook.md`](docs/phase-4/cutover-runbook.md)
- Beta runbook (historical: the beta environment was removed on 2026-11-27): [`docs/phase-3/beta-runbook.md`](docs/phase-3/beta-runbook.md)
- Jornada social campaign (images served from `public/images/social/jornada/`): [`workflows/04-omnichannel-social/campaigns/jornada-2026/`](../../../workflows/04-omnichannel-social/campaigns/jornada-2026/README.md)

Quick start (from `hosting3m-workspace/`): `npm ci`, then `ng serve hosting3m-site` (simulated API) or
`PLANS_SKIP_FETCH=1 node projects/hosting3m-site/scripts/build.mjs --configuration production`.
