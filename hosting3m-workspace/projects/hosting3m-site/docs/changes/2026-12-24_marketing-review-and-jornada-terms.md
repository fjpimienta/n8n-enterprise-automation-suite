# Change record: marketing review, Jornada terms and n8n wording (2026-12-24)

Documentation only, written on 2026-12-29 from the merged pull requests. Status vocabulary as in the 2026-11-27 record: **verified in repo** and **reported by owner**.

## 1. What changed

| Change | Pull request | Release |
|---|---|---|
| Owner's marketing review: of 125 entries, 112 stay as they were and 13 are corrected. All `MARKETING-REVIEW` comments removed | #1492 | #1493 |
| Five new answers in the Jornada FAQ | #1490 | #1493 |
| Initial bundle from 384.85 kB to 355.41 kB: each page publishes its own structured data | #1488 | #1493 |
| Terms of service cover Jornada: monthly billing per active person, 12-month contract, data as CSV within 30 days of cancelling | #1491 | #1499 |
| Early cancellation of Jornada: 50 % of the remaining monthly fees, on the last invoice | #1495 | #1499 |
| The site offers flows built and managed by Hosting3M, not n8n itself | #1497 | #1499 |
| `nginx-*.conf` files match the live directives | #1489 | #1502 |

## 2. Decisions

- **Do not offer n8n itself** or access to its editor: its license restricts hosting it for clients who edit workflows. The owner reported that no client can edit. This is not legal advice.
- **Jornada terms:** the owner approved the wording and set the penalty. No lawyer review of these additions is recorded.
- **Softer Jornada claims:** the absolute "ningún registro se puede alterar" was removed, and the 1 to 10 exemption is per workplace.
- **Hotel ERP:** reconciliation, month close, audit log and cleaning board became current features and the page lost its "En desarrollo" section.

## 3. Left open

- `/images/og-jornada.jpg` and `/images/og-agro.jpg` are not covered by the live cache rule for social images, which names only `og-image.jpg` (verified in repo).
- Pending decisions: [`BUSINESS-FACTS.md`, section 5](../BUSINESS-FACTS.md#5-pending-decisions-owner).
