# Change record: technology consulting and documentation status (2026-12-21)

Documentation only, written on 2026-12-21 from `origin/develop` (`1d2aab0`) and `origin/main` (`f0d62b7`).
Status vocabulary as in the 2026-11-27 record: **verified in repo** (checked in the code or the workflow exports),
**reported by owner** (not verifiable in the repo) and **inferred**.

## 1. What changed

| Commit | Date | Purpose |
|---|---|---|
| `5b9694b` | 12-21 | Technology consulting: service page `/asesoria-tecnologica-merida` (shared service-page component), "Asesorías" block on `/fjpimienta`, home and FAQ links, sitemap entry; copy in `data/profile-consulting.ts`. Terms and privacy notice name the service. |
| `17160d4` | 12-21 | `LEGAL_LAST_UPDATED` set to `21 de diciembre de 2026` (owner date for the updated terms and privacy notice). |

Release state: released to `main` in #1435 (merge `274723b`), with the documentation of #1437. CI published `deploy/prod` (artifact for `274723b`,
built 2026-12-21T20:55:19Z, verified in repo). The plans snapshot was fetched before the release: 17 plans, unchanged, so there was no `chore` commit.

Production (reported by owner, 2026-12-21): after the panel deploy the site still served `7568860` (the 2026-12-18 build), because the panel only
updates the staging directory. The owner then ran the deploy script with `--apply` as the subscription user: 77 files verified, a backup taken
first, the copy made without `--delete`, and `index.html` matching the manifest. The site now serves `274723b`.

## 2. Status of the pending lists (`docs/phase-2/TODO.md`, `docs/phase-3/TODO.md`)

| Item | Status | Evidence |
|---|---|---|
| `TODO_PRICE`, `TODO_BILLING`, `TODO_FEATURES` | Resolved (verified in repo) | No such token in `src/`. Prices come from `POST /v6/plans` (`plans-snapshot.json`); `data/plans.json` only holds quote cards without prices. |
| `TODO_CFDI_CLAIM_TITLE`, `TODO_CFDI_CLAIM_TEXT` | Open, intentional (verified in repo) | Still in `data/cfdi-claim.ts`; the card is off through the `false` literal in `data/content.ts`, so the tokens never reach the build. |
| `TODO_STREET_ADDRESS`, `TODO_OPENING_HOURS` | Resolved (verified in repo) | Street address and hours in `core/business.ts` (`address.street`, `openingHours`). |
| Legal texts | Reviewed and published (reported by owner, 2026-12-21) | No editorial marker left in `src/app/data/legal/` (verified in repo); `LEGAL_LAST_UPDATED` = `21 de diciembre de 2026`. |
| Brand and `og:image` | Resolved (verified in repo) | No `TODO_BRAND` in `src/`; `public/images/logo-112.webp`, `og-image.jpg`, `og-jornada.jpg`, `og-agro.jpg`; `core/seo.ts` sets `og:image`. |
| Contact form required fields | Resolved (verified in repo) | `workflows/02-leads-contact/v6/README.md`: the workflow requires `names`, `lastname`, `message` and a valid email, and answers 400 otherwise. The form uses one "Nombre y apellido" field and splits it (`core/contact.ts`, `splitFullName`). |
| Trust section (`TRUSTED_CLIENTS`) | Open (verified in repo) | Still an empty array in `data/content.ts`, so it is not rendered. Real clients only with written approval. |
| Fallback news, services copy | Marketing review of the marked copy done by the owner on 2026-12-24 | Covered by the `MARKETING-REVIEW` comments: 125 in `src/app` on 2026-12-21 (120 on 2026-12-18; the consulting copy added 5). |

## 3. Status of "Mismatches with other docs" (2026-11-27 record, section 8)

| Mismatch | Status (2026-12-21) |
|---|---|
| Root `README.md` and `CHANGELOG.md` did not mention the site | Resolved (verified in repo) |
| Root `CLAUDE.md` omitted the site and described one deploy model | Resolved (verified in repo): module map and "Despliegue" list both models |
| Project `CLAUDE.md` vs code on "two"/"three" endpoints | Resolved (verified in repo): code calls `v6/contact`, `v6/news`, `v6/plans` |
| Cutover runbook (`--legacy-peer-deps`, lawyer approval, analytics residue) | Resolved (verified in repo): those phrases are gone |
| `docs/nginx-security-headers.conf` labels the CSP Report-Only | Resolved on 2026-12-24: the file now has the enforcing policy active and matches the live directives (output of the server file pasted by the owner, compared directive by directive). |

## 4. Pending

- After this release: purge the CDN for the changed URLs and run the smoke checks of `docs/deploy/README.md`, section 4.
- Backups: 24 docroot backups are kept on the server (none is removed by the script); prune old ones by hand, keeping the last few releases.
- ~~`docs/nginx-security-headers.conf`: copy the live Plesk directives into the file.~~ Done on 2026-12-24.
- Cloudflare: zone settings read on 2026-12-21 are in [`../deploy/cloudflare.md`](../deploy/cloudflare.md). Its section 5 lists the differences
  with the cutover runbook (SSL mode Full instead of Full (strict), Always Use HTTPS off, minimum TLS 1.0, beta hostname still on the Turnstile
  widget, a WAF challenge on the legacy `v3/contact`). Each one is an owner decision in the dashboard.
  Update 2026-12-24: the first three and the beta hostname (reported by owner) are done; that file has the current state.
- Still open from 2026-12-18: real testimonials. The Jornada FAQ answers, the marketing review and the initial bundle warning
  (355.41 kB, verified with a production build) were resolved on 2026-12-24.
