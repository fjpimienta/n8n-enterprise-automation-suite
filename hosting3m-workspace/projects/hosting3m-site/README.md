# hosting3m-site

Public site for Hosting3M (VPS, managed n8n, domains and email, open-source automation suite, and the Jornada, hotel ERP and Agro ERP systems).
See `CLAUDE.md` for rules and commands.

Pages: `/` (home with `#sistemas` and `#diagnostico`), `/jornada`, `/erp-hotelero`, `/agro-erp`, `/paginas-web-merida`, `/automatizacion-con-ia`,
`/vps-administrado`, `/asesoria-tecnologica-merida`, `/registro-electronico-de-jornada-laboral-2027` (article), `/portfolio`, `/fjpimienta` and the legal pages. The list of URLs
Google gets is `public/sitemap.xml` (hand-maintained).

**Documentation: start at the index, [`docs/README.md`](docs/README.md).** The most used:

- Published facts and pending decisions: [`docs/BUSINESS-FACTS.md`](docs/BUSINESS-FACTS.md)
- Day-to-day guide (publish, verify, change content and prices, failures): [`docs/OPERATIONS.md`](docs/OPERATIONS.md)
- Deploy runbook: [`docs/deploy/README.md`](docs/deploy/README.md)
- Handoff guide for a new maintainer (Spanish): [`docs/HANDOFF.md`](docs/HANDOFF.md)

Quick start (from `hosting3m-workspace/`): `npm ci`, then `ng serve hosting3m-site` (simulated API) or
`PLANS_SKIP_FETCH=1 node projects/hosting3m-site/scripts/build.mjs --configuration production`.
