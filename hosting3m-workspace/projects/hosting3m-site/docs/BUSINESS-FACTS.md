# Business facts and pending decisions

What the site states about Hosting3M, who confirmed it, and what still needs a decision. Checked against the code and the live site on 2026-12-29.
The writing rules (what may never be claimed) are in [`CLAUDE.md`](../CLAUDE.md), "Content rules" and "Jornada content rules"; they are not repeated here.

## 1. Published facts

| Fact | Value | Source of the value | Confirmed by |
|---|---|---|---|
| Company WhatsApp, messages and calls | 983 471 1729 | `BUSINESS.phone` | Owner, 2026-12-23 |
| Owner's WhatsApp, sales and consulting, only on `/fjpimienta` | 993 242 4002 | `BUSINESS.founderPhone` | Owner, 2026-12-27 |
| Support hours, Central Mexico time | Monday to Friday 9:00 to 17:00, Saturday 9:00 to 14:00 | `openingHours`, `hoursText`, `hoursShort` | Owner, 2026-12-23 |
| Support hours of the systems (Jornada, hotel ERP, Agro ERP) | Monday to Friday 9:00 to 17:00 | `SUPPORT_CONTACT` | Owner, 2026-12-23 (#1472) |
| Legal entity, address, e-mail | See the file | `BUSINESS` | Owner |
| Date of the legal texts | 24 de diciembre de 2026 | `LEGAL_LAST_UPDATED` | Owner, 2026-12-24 |
| First reply within one business day | Home FAQ | `data/faq.ts` | Owner's marketing review, 2026-12-24 |
| Prices | Never typed by hand | `v6/plans` | Catalog, section 3 |

All of `BUSINESS`, `SUPPORT_CONTACT` and `LEGAL_LAST_UPDATED` are in `src/app/core/business.ts`.

## 2. What is sold and how it is quoted

| Offer | Page | Price on the site |
|---|---|---|
| VPS, hosting, domains and other catalog plans | Home (`#paquetes`), `/vps-administrado` | Yes, from the catalog. Self-managed and managed amounts, stating whether VAT is included |
| Jornada (work-hours register) | `/jornada` | No. Billing model only: per active person per month, 12-month contract. Early cancellation: 50 % of the remaining fees (terms of service) |
| Hotel ERP | `/erp-hotelero` | No: quoted by WhatsApp |
| Agro ERP | `/agro-erp` | No: quoted by WhatsApp |
| Web pages, automation with n8n and AI | `/paginas-web-merida`, `/automatizacion-con-ia` | Only what the catalog publishes |
| Technology consulting | `/asesoria-tecnologica-merida`, `/fjpimienta` | No: scope and price are agreed in writing |

The product pages describe systems that live in other places. **When a feature of Hotel ERP or Agro ERP changes, check its page here.** Jornada's code is not in this repository.

## 3. How leads, prices and news work

**Contact form.** The browser posts to `v6/contact`. n8n checks Turnstile, validates, stores the request in `contact_requests` for company 1 and sends two e-mails: an
acknowledgement to the visitor and a notice to the business. The site shows success only when the answer says `success: true`. If an e-mail fails after the request was stored, the visitor
may see an error although the request exists.

**Prices.** The database behind `v6/plans` is the only source. The page is built with the committed snapshot (`plans-snapshot.json`) and refreshed once in the browser. If the
two differ, search engines and visitors without JavaScript see the snapshot. A plan past its `valid_until` leaves the API by itself but stays in the snapshot until it is refreshed.

**News.** `v6/news` returns the six most recent active articles. A scheduled workflow reads eight feeds at 6:00 and 14:00. If the endpoint fails, the site shows three own cards
(`news-fallback.json`). The query has no company filter: `news_articles` is read as one shared table.

**Consent.** Google Analytics loads only after "Aceptar". WhatsApp clicks, form submissions and diagnoses from visitors who did not accept are not counted.

## 4. Facts repeated outside `business.ts`

| Fact | Also in |
|---|---|
| Company WhatsApp | Auto-reply of `v6/contact` in n8n |
| Service names of the form | `core/contact.ts` and `data/service-labels.ts` (n8n accepts free text up to 60 characters) |
| Routes and section ids | `public/sitemap.xml` and the Jornada campaign (`posts.json`) |

## 5. Pending decisions (owner)

| Topic | What to decide | Meanwhile |
|---|---|---|
| **HSTS** | The live site sends `Strict-Transport-Security: max-age=15768000; includeSubDomains` (verified live, 2026-12-29), but this project's rule was to keep it off, and never with `includeSubDomains`. Keep it or remove it. See [`deploy/cloudflare.md`](deploy/cloudflare.md#7-hsts-is-on-at-the-origin-2026-12-29) | On |
| **Hotel ERP copy** | `/erp-hotelero` says a quote "se confirma con el primer anticipo". Since 2026-12-25 a booking is confirmed only when it is fully paid; a deposit makes it a "prerreserva" ([rules](../../hotel-erp/docs/REGLAS-DE-NEGOCIO.md)). The page also omits newer features, such as the shift cash cut | Old text live |
| **Testimonials and clients** | Only real ones, with written permission | Section hidden (`TRUSTED_CLIENTS` is empty) |
| **Invoicing claim (CFDI)** | Exact claim, once the service exists | Card hidden |
| **Offline use** (Agro ERP, Jornada) | Move out of "En desarrollo" only when it is available to clients. In Agro ERP it is on for the test companies only (2026-12-29) | Listed as in development |
| **GA4 key events** | Mark `whatsapp_click`, `generate_lead` and `diagnosis_complete` in GA4. TODO(verify): whether it was done | Not recorded |
| **Legacy WAF rule on `v3/contact`** | Retire it or keep it | On |
| **Cloudflare e-mail obfuscation** | Keep it or turn it off | On |

Technical items without a decision: the removed beta origin is still in `allowedOrigins` of `v6/contact` (TODO(verify) in `v6/plans` and `v6/news`), and the first automatic renewal of
the origin certificates is due around February 2027.
