# Change record: contact numbers and support hours (2026-12-23 to 2026-12-28)

Documentation only, written on 2026-12-28. Status vocabulary as in the 2026-11-27 record: **verified in repo** and **reported by owner**.

| Change | Pull requests | Production |
|---|---|---|
| Company WhatsApp is 983 471 1729 on the whole site (`phone` in `core/business.ts`) | #1461, release #1470 | Live since 2026-12-23 |
| The auto-reply of the contact form gives the same number | #1474 | Applied in n8n and tested with the live form on 2026-12-23 (reported by owner) |
| Support hours: Monday to Friday 9:00 to 17:00, Saturday 9:00 to 14:00 (`openingHours`) | #1472, release #1473 | Live since 2026-12-23 |
| Sales and consulting buttons of `/fjpimienta` open the owner's WhatsApp, 993 242 4002 (`founderPhone`) | #1681, release #1683 | Live since 2026-12-28 |

The 993 number does not replace the company's: it appears only on `/fjpimienta` (owner decision, 2026-12-27). Legal texts keep the company number.

## Pending

- `allowedOrigins` of `v6/contact` still lists the origin of the removed beta environment. Clean it up in n8n; not urgent
  ([workflow README](../../../../../workflows/02-leads-contact/v6/README.md)).
- Older items: [`2026-12-21_consulting-and-docs-status.md`](2026-12-21_consulting-and-docs-status.md), section 4.
