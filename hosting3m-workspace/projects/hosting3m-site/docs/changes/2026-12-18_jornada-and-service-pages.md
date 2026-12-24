# Change record: Jornada, product and service pages, diagnosis and release flow (2026-12-16 to 2026-12-18)

Documentation only, written on 2026-12-18 from `origin/develop` and `origin/main` (same content after release #1388) and the GitHub API.
Production state is **reported by owner, not verifiable in repo**: every release below was published by the owner with the flow of
`docs/deploy/README.md`. Status vocabulary as in the 2026-11-27 record.

## 1. Goal

Promote Jornada (electronic work-hours register for companies in Mexico) and the other suite systems on the public site, give Google one page per
product and service, and measure conversions (WhatsApp clicks, contact form, diagnosis), without prices on the site and without promising
features in development.

## 2. What changed (feature PRs to `develop`; dates are merge dates)

| PR | Date | Purpose |
|---|---|---|
| #1343 | 12-16 | `og:title` follows the route (was the home title on every page) |
| #1344 | 12-16 | Jornada as the 4th tab of `#sistemas`, `/jornada` page, portfolio entry, sitemap |
| #1346 | 12-16 | `/jornada` FAQ, FAQPage and SoftwareApplication JSON-LD, share image `og-jornada.jpg`, sitemap `lastmod` |
| #1348 | 12-16 | Article `/registro-electronico-de-jornada-laboral-2027` (Article JSON-LD; top-level slug, not `/noticias/`) |
| #1350 | 12-16 | Company LinkedIn and Facebook pages in the footer and the LocalBusiness `sameAs` |
| #1352 | 12-16 | Jornada social campaign: workflow template, 8 images in `public/images/social/jornada/`, runbook |
| #1356 | 12-17 | What the Jornada service includes; billing model without amounts; support hours |
| #1358 | 12-17 | Shipped Jornada features (shifts and schedules, staff sign-up from the panel, passkeys) moved out of the roadmap |
| #1360 | 12-18 | STPS phased calendar for the register (site, article, campaign posts, image 05) |
| #1362 | 12-18 | Fix: contact section rendered without text after navigating back from `/jornada` (DatePipe with an unregistered locale, NG02100) |
| #1365 | 12-18 | Jornada calculator "¿Cuándo le toca a tu empresa?", admin panel sample, 46-hour mock, footer "Sistemas", GA4 events |
| #1368 | 12-18 | Hero "flujo.n8n" card centered on desktop |
| #1371, #1373, #1375 | 12-18 | `/agro-erp` and `/erp-hotelero` product pages; the home systems section links all three systems |
| #1378 | 12-18 | Problem-first hero and selector (8 needs, Jornada chip), one-field name in the contact form, floating WhatsApp per page |
| #1379 | 12-18 | Free 5-question diagnosis at `/#diagnostico`, WhatsApp message with the answers |
| #1380 | 12-18 | Service pages `/paginas-web-merida`, `/automatizacion-con-ia`, `/vps-administrado` (Service JSON-LD), "Quién te atiende", footer "Servicios y sistemas" |
| #1383 | 12-18 | Service pages and the "No sé, ayúdame" option link to the diagnosis |
| #1385 | 12-18 | Each campaign post links to its own page or section (UTM before the fragment) |

Releases to `main`: #1345, #1347, #1349, #1351, #1353, #1357, #1359, #1361, #1364, #1367, #1370, #1372, #1374, #1377, #1382 and #1388.
Sync PRs `main` → `develop`: #1363, #1366, #1369, #1376, #1381 and #1384 (needed because of the rulesets, section 4).

## 3. Analytics

GA4 events, all sent through `ConsentService.track()` and only after consent: `whatsapp_click`, `generate_lead`, `need_select`, `need_cta`,
`diagnosis_complete`, `jornada_calendar`. **Pending (owner, in GA4):** mark `whatsapp_click`, `generate_lead` and `diagnosis_complete` as key events.

## 4. Release flow

The rulesets "Protect develop" and "Protect main" became active (`docs/ci/BRANCH_PROTECTION.md`). Every release since then has needed a sync
PR `main` → `develop` before the release PR, a wait before `gh pr checks --watch` and, on the server, a fetch before the deploy. All of it is
now in `docs/deploy/README.md`, sections 3.0 and 3.1. The owner approved on 2026-12-18 releasing all of `develop` by default, with cherry-picks only for unready work of other apps (root `CLAUDE.md`).

## 5. Pending

- Owner answers for the Jornada FAQ: resolved on 2026-12-24 with the owner's answers (reported by owner; Jornada's code is not in this repo):
  location only at punch time, several sites, one-week implementation, Hosting3M gives the privacy notice text to the client company (which
  delivers it to its employees), and the client's data is handed over as CSV within 30 days of cancelling.
- The terms of service do not cover Jornada (monthly billing per active person, data handover on cancellation); changing them needs the owner's
  legal review and a new `LEGAL_LAST_UPDATED`.
- Testimonials and Google Business Profile reviews: only real ones, with permission.
- Initial bundle over the 360 kB warning (about 379 kB on `develop`).
- The `MARKETING-REVIEW` comments grew to 120.
