# Change record: sanitized export of the workflow `v5/Clean Prereservas`

Date: 2026-11-29. Branch: `chore/export-v5-clean-prereservas` (local; not committed, not pushed, no PR). Files and documents only; no live system was touched.

## 1. Goal and context

The scheduled workflow that cancels expired pre-reservations ran in production but had no export in the repository (listed as an object "in the live system but not in the repo" in the earlier records and in item 8 of the batch 3 plan). The owner supplied a raw export; this session added a sanitized copy for reference and comparison.

## 2. What changed

Status of every item: **file only, not applied**; the workflow is not imported or published from the repository.

- `workflows/08-public-booking-engine/v5/v5-clean-prereservas.json` (new): the sanitized export (two nodes: a schedule trigger every 15 minutes and one Postgres node with a single `UPDATE` of `hotel_bookings`). Placed next to the public booking engine because it cancels the pre-reservations that engine and the dashboard create; the name keeps the `v5` of the live workflow. **Inactive** in the export.
- `workflows/08-public-booking-engine/v5/README.md` (new): what it does, that it is global by design (decision of 2026-11-28), its schedule, the table it touches, and that the copy is a sanitized export that is not imported or published from the repository.
- `hosting3m-workspace/projects/dashboard/docs/changes/2026-11-29_export-v5-clean-prereservas.md` (new): this record.

DB changes: **none**. Existing workflows, SQL files, frontend, build configurations, environment files, PWA files: **none**. Left untouched on purpose: every existing export.

## 3. How it was sanitized

Removed: the workflow `id`, `versionId`, `pinData` (empty), `meta.instanceId`. Replaced: the Postgres credential reference by `{"id": "REPLACE_ME", "name": "<the exported descriptive name>"}`; `settings.errorWorkflow` (a workflow id) by `REPLACE_ME`; `"active"` set to `false`. Kept as exported: the node ids (not workflow or version ids; they change at every import), node names, types, type versions, positions, `parameters`, `connections`, the other `settings`, and `meta.templateCredsSetupCompleted`. A programmatic check confirmed that the nodes (without credentials), the `parameters` and the `connections` are identical to the supplied export.

Scan of the result: no e-mail address, IP address, URL, secret-like word (password, secret, token, key, bearer, authorization), webhook id, execution id or tenant value was found; the only identifier-shaped strings are the two node ids. Nothing ambiguous remained.

## 4. Business rules (as exported, owner decisions)

- Global by design (2026-11-28): the cancellation applies to every company; a per-tenant policy is a later decision.
- Rule: `pending` status, `pending` payment, created more than two hours ago, `source` not `direct`.

## 5. How to test

No behaviour was changed or deployed, so there is nothing to run. Comparing with the live workflow (owner, read-only): compare node `parameters` and `connections` with this file using the snippet of the root `CLAUDE.md`; expected `No differences.`. **Done by the owner on 2026-11-29 (owner-reported):** the sanitized copy was compared with the active version of the workflow stored in n8n and the result was `No differences.` (the credential reference and `settings.errorWorkflow` are the only intentional differences).

## 6. Rollback

Revert the pull request (documentation and one inactive export).

## 7. Known gaps and notes (no change made)

- **Equality with the live version: verified by the owner on 2026-11-29** (owner-reported, read-only): node `parameters` and `connections` of this file equal the active version stored in n8n (`No differences.`); credentials and `settings.errorWorkflow` differ on purpose. This session ran no live comparison.
- `source != 'direct'` is not true for a row whose `source` is `NULL`, so such a row is never cancelled by this workflow. **This is a property of the rule.** On 2026-11-29 (owner-reported, read-only) every pending booking had `source = 'direct'` (none `NULL`, none with another value), so the cleaner would have cancelled none at that moment and the gap is not present today.
- `created_at` is compared with `NOW()`. The database session time zone is UTC (owner-reported, 2026-11-29), so the two-hour window is exact as long as `created_at` is stored in UTC.
- The rule depends on staff-created pending quotes carrying `source = 'direct'` (owner-reported for the dashboard); a pending booking created by any other writer with another source and left pending for two hours is cancelled.
- Still **not verified**: the schedule as run in production (the export says every 15 minutes) and the error handler configured live.

## 8. Mismatches with ARCHITECTURE.md, CLAUDE.md and schema docs (list only)

- None found. A full read of every schema document was **not done**.

## Policy check

- No UI, mock, service worker, manifest, money, IVA/ISH or CFDI file changed.
- The statement has no external input and no interpolation. No tenant value is read from a model or a request.
- Production safety: nothing was applied or run; the export is inactive.
