# Documentation index: hosting3m-site

Map of every document of the public site https://hosting3m.com. **Read it before you analyze, propose or change anything.** Current documents describe
the present state and change with the code; historical ones keep what happened on their date and are not rewritten. Checked on 2026-12-29.

## What to read for each task

| Task | Read |
|---|---|
| Start on the project | [`CLAUDE.md`](../CLAUDE.md) (hard rules, commands) and [`BUSINESS-FACTS.md`](BUSINESS-FACTS.md) |
| Change copy, a contact, hours, a page or an image | [`BUSINESS-FACTS.md`](BUSINESS-FACTS.md) and [`OPERATIONS.md`, section 3](OPERATIONS.md#3-change-the-content) |
| Change a price | [`OPERATIONS.md`, section 4](OPERATIONS.md#4-plans-and-prices) |
| Change Jornada copy | [`content/jornada-legal.md`](content/jornada-legal.md) and "Jornada content rules" in [`CLAUDE.md`](../CLAUDE.md) |
| Change legal text | "Legal pages and the guard" in [`CLAUDE.md`](../CLAUDE.md) |
| Change the contact form, the catalog or the news | [`OPERATIONS.md`, section 5](OPERATIONS.md#5-contact-form-and-news) and the workflow READMEs below |
| Release, verify or roll back | [`OPERATIONS.md`](OPERATIONS.md), then [`deploy/README.md`](deploy/README.md) for the detail |
| Change headers, redirects or Cloudflare | [`deploy/cloudflare.md`](deploy/cloudflare.md) and the `nginx-*.conf` files |
| Hand the site over | [`HANDOFF.md`](HANDOFF.md) and [`STARTER_PROMPT.md`](STARTER_PROMPT.md) (Spanish) |

## Current

| Document | Content |
|---|---|
| [`../README.md`](../README.md) | What the site is, its pages, quick start |
| [`../CLAUDE.md`](../CLAUDE.md) | Hard rules, content rules, where each page's copy lives, analytics events, lessons, commands |
| [`BUSINESS-FACTS.md`](BUSINESS-FACTS.md) | Published facts and who confirmed them, how leads, prices and news work, pending decisions |
| [`OPERATIONS.md`](OPERATIONS.md) | Day-to-day guide: release, verify, change content and prices, common failures |
| [`content/jornada-legal.md`](content/jornada-legal.md) | Legal facts and sources behind the Jornada copy |
| [`deploy/README.md`](deploy/README.md) | Deploy runbook: CI artifact, server timer, rollback |
| [`deploy/cloudflare.md`](deploy/cloudflare.md) | Zone settings, WAF rules, certificates |
| [`nginx-security-headers.conf`](nginx-security-headers.conf), [`nginx-legacy-redirects.conf`](nginx-legacy-redirects.conf) | Directives pasted by hand in the panel; change both sides together |
| [`HANDOFF.md`](HANDOFF.md), [`STARTER_PROMPT.md`](STARTER_PROMPT.md) | Handoff guide and first prompt for a new maintainer |

## Historical

| Date | Document |
|---|---|
| 2026-11 | Phase reports: [1](phase-1-report.md), [2](phase-2/report.md) ([TODO](phase-2/TODO.md)), [3](phase-3/report.md) ([TODO](phase-3/TODO.md)), [redesign D](redesign-d-report.md) |
| 2026-11 | [Beta runbook](phase-3/beta-runbook.md) and [`nginx-beta-only.conf`](nginx-beta-only.conf): the beta environment no longer exists |
| 2026-11-23 | [Cutover runbook](phase-4/cutover-runbook.md): executed. Its sections on SEO, catalog, smoke tests and headers are still used as reference |
| 2026-11-27 | [Rebuild and launch](changes/2026-11-27_hosting3m-site-rebuild-and-launch.md) |
| 2026-12-18 | [Jornada, product and service pages](changes/2026-12-18_jornada-and-service-pages.md) |
| 2026-12-21 | [Consulting and status of older pending items](changes/2026-12-21_consulting-and-docs-status.md) |
| 2026-12-24 | [Marketing review, Jornada terms and n8n wording](changes/2026-12-24_marketing-review-and-jornada-terms.md) |
| 2026-12-28 | [Contact numbers and support hours](changes/2026-12-28_contact-numbers-and-hours.md) |

## Documents of other parts this site depends on

| Document | Why |
|---|---|
| [`workflows/02-leads-contact/v6`](../../../../workflows/02-leads-contact/v6/README.md) | `v6/contact` and `v6/plans` |
| [`workflows/03-rag-news-intelligence/v6`](../../../../workflows/03-rag-news-intelligence/v6/README.md) | `v6/news` and the scheduled ingestion |
| [Jornada social campaign](../../../../workflows/04-omnichannel-social/campaigns/jornada-2026/README.md) | Links to pages, ids and images of this site |
| [Branch rules](../../../../docs/ci/BRANCH_PROTECTION.md) | Checks required for a release |

## Documentation rules

- Documents in English; `HANDOFF.md` and `STARTER_PROMPT.md` in Spanish. On-screen copy in es-MX.
- The repository is public: no secrets, client data, balances, server users or webhook ids.
- Say how each fact is known: **verified in repo**, **verified live**, **reported by owner** or **inferred**. Mark the rest `TODO(verify)`.
- A change of behavior updates its document in the same PR. One fact lives in one document; the others link to it.
- An important change adds a record in `changes/` (`YYYY-MM-DD_topic.md`) and a line in the table above.
