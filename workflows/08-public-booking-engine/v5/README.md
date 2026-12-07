# v5/Clean Prereservas: scheduled cancellation of expired pre-reservations

> **This folder holds a sanitized EXPORT for reference and comparison. It is not imported or published from the repository.** The live workflow is owned by the owner in the n8n editor; any change goes through the n8n 2.x import procedure of the root `CLAUDE.md` (backup, comparison by node `parameters` and `connections`, import from the editor, Save, Publish). Credential references are `REPLACE_ME`, the export is inactive, and `settings.errorWorkflow` is a placeholder: set it to the error handler of the target instance before any use.

## What it does

A schedule trigger runs every **15 minutes** and a single Postgres node cancels the pre-reservations that were never confirmed:

```sql
UPDATE hotel_bookings
SET status = 'cancelled', notes = COALESCE(notes, '') || ' | <automatic cancellation note>'
WHERE status = 'pending' AND payment_status = 'pending'
  AND created_at < NOW() - INTERVAL '2 hours'
  AND source != 'direct';
```

(The note text is in the export; it is shortened here.) A pre-reservation is a booking in `pending` status with `pending` payment that was created more than two hours ago and whose `source` is not `direct`.

## Scope and design decisions

- **Global by design (decision of 2026-11-28):** the statement has no `id_company` filter, so it applies to every company in the database in one pass; a per-company policy is a later decision.
- **Tables touched:** `hotel_bookings` only, and only an `UPDATE` of `status` and `notes`. It reads no other table, deletes nothing and inserts nothing.
- **Values:** the statement has no external input (no webhook, no expression, no parameter); every literal is fixed in the node.
- **Nodes:** `Schedule Trigger` → `Execute a SQL query`. Node ids are kept as exported (they change at every import and are not significant).

## Notes for whoever compares it with the live workflow

- Compare only node `parameters` and `connections` (the comparison snippet of the root `CLAUDE.md`); credentials, `settings.errorWorkflow`, ids and `meta.instanceId` differ on purpose.
- Equality with the live version was **verified by the owner on 2026-11-29** (owner-reported, read-only) by comparing the nodes (`parameters`) and the `connections` with the active version stored in n8n: `No differences.` The credential reference and `settings.errorWorkflow` are the only intentional differences. Still **not verified**: the schedule as run in production and the error handler configured live (see `docs/changes/2026-11-29_export-v5-clean-prereservas.md` in the dashboard project).
