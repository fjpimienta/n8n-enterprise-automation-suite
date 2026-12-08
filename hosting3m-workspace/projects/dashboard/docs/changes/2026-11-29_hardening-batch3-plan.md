# Change record: batch 3 plan of the multi-tenant hardening of the hotel ERP

Date: 2026-11-29 (corrected 2026-12-01). Branch: `docs/batch3-hardening-plan` (local; not committed, not pushed, no PR). Documentation only: no workflow, SQL, edge-rule or n8n change was made, and nothing was applied anywhere.

## 1. Goal and context

H002 to H004 are applied in production; H005 (composite same-company foreign keys) was applied on 2026-11-30 in the evening (owner-reported; closed 2026-12-01 after the watching day); H006 (news role) and H007 (cleanup of two owner test rows) are applied. This record orders the remaining hardening items ("batch 3") from a read-only analysis of the repository plus read-only checks the owner ran in production on 2026-11-29 (owner-reported; this session touched no live system). It is a plan: each item that changes the database follows the H00x method (dry run, rehearsal, backup, rollback, its own runbook) and each workflow change is imported and published by the owner in the n8n editor.

**The owner is unavailable on 2026-11-30, so no workflow change in a live engine is scheduled before his return.**

**Status (2026-12-01):** the alignment of the operation used by the public exception of the v6 CRUD workflow was merged (PR #1220) as a workflow fix. It is not one of the items below.

## 2. Summary

| # | Item | Status after the owner's checks | Risk if left as is | Type of change | Depends on |
|---|---|---|---|---|---|
| 1A | `X-Tenant-ID` check in the v5 engine, **log only** | **Not implemented as a node (premise corrected 2026-12-01).** No v5 client sends `X-Tenant-ID`, so the tenant-from-header concern does not apply to the hotel engine (v5); v5 takes the company from the verified token | None for v5 | None | Nothing |
| 1B | The same check answering `409` | **Moot for v5**, for the same reason as 1A | None for v5 | None | Nothing |
| 2 | `hotel_expenses.room_id` isolation | **Prepared as H008** (files only, not applied): 0 rows without a room and 0 rows pointing to a room of another company, so the composite foreign key can be added `NOT VALID` and then validated | A cost could point to a room of another company (reference only). Likelihood low | Database (H00x) | **H005** (needs its `UNIQUE (id, id_company)` on rooms) |
| 3 | `hotel_maintenance_tickets` company foreign key, `NO ACTION` vs `RESTRICT` | **Closed, no change**: all foreign keys are `NO ACTION` and not deferrable, so both behave the same | None | None | None |
| 4 | `hotel_reviews` | 0 rows (nothing to lose). The public site shows a thank-you without saving: a **product decision is pending, no urgency** | Silent loss of reviews (the site says thanks, nothing is stored). No tenant risk (public, no company column) | Decision first; then a dedicated public workflow, optionally a column | Product decision |
| 5 | `create_prereservation` | Today **one** signature in production (`text, text, text, integer, text, text, numeric`), not `SECURITY DEFINER`: **the overload risk does not exist today**. Remaining risk: the company is fixed inside the function if an inactive agent is ever reactivated | A reactivated agent would book into the fixed company. Likelihood low | Database (H00x) plus export of the agent | Legacy engines retired; the agent stays inactive until then |
| 6 | `user_companies` foreign keys | **Applied 2026-12-08 (H009)**: both keys are now `ON DELETE RESTRICT` and validated; the fingerprint of the three tables is unchanged; selftest T1 to T4 passed. Residual risk (`users_tenant_id_fkey` and the other `CASCADE` keys that start at `companys`) stays open as a separate change | Deleting a user or a company would silently remove memberships; a company is only deactivated by rule. Likelihood low | Database (H00x) | None; **its own day** because the live cattle ERP uses the table |
| 7 | SQL interpolation in `v1-mcp.json` (line 50) and missing `id_company` filters in the v2/v3 hotel MCP tools | **Dormant**: none of the hotel MCP workflows (the two named "MCP Server Hotel", v3 and v4) has an active version, only the cattle MCP (v6) is active, and no hotel MCP webhook is registered | None today; high if a hotel MCP is ever reactivated (injection through model-chosen values; answers that mix companies) | Workflow (before any reactivation) | Nothing; **must be fixed before any hotel MCP is reactivated** |
| 8 | Bring the missing workflows into the repository, redacted (`v5/Clean Prereservas`, the live `Model Allowed?` node) | Open | Traceability only (what runs is not versioned) | Files only | Nothing |
| 9 | Remove the model auto-registration from v6 | Open | An `ADMIN` membership can register new models; the surface is wider than needed. Likelihood low | Workflow (v6, live cattle ERP), separate change | **Legacy engines retired** |

**Remaining batch 3 items** (unchanged in substance; H005 is closed since 2026-12-01, so these items are unblocked; one change at a time, each with its own runbook):

- Composite foreign key on `hotel_expenses.room_id` (item 2).
- `user_companies` foreign keys: `CASCADE` to `RESTRICT` (item 6): **applied 2026-12-08 (H009)**.
- `create_prereservation` (item 5).
- `hotel_reviews` (item 4).
- Dormant hotel MCP workflows (item 7).
- Remove the model auto-registration from v6 (item 9).

## 3. Recommended order and reasons

1. **1A, the log-only check in v5: not implemented** (see the corrected premise in the table above); nothing to schedule.
2. **Export the missing workflows to the repository** (item 8), redacted, compared by fingerprint as in the n8n procedure of the root `CLAUDE.md`. Files only; it opens the way for items 5 and 9.
3. **H005** (applied 2026-11-30 in the evening; closed 2026-12-01 after its own day of watching): items 2 and 5 needed it, so they are now unblocked.
4. **The composite foreign key for `hotel_expenses.room_id`** (item 2), after H005, as a small H00x with its own runbook: **prepared as H008** (`database/proposals/H008_*`; files only, not applied), added `NOT VALID` and then validated in a separate step, as the owner's check shows no violating row (the check is repeated before the apply).
5. **1B, the `409`**: moot for v5, nothing to schedule.
6. **`user_companies`** (item 6), on its own day (the live cattle ERP uses the table), never bundled with a hotel change.
7. **`create_prereservation`** (item 5) and **removing the v6 model auto-registration** (item 9), **after the legacy engines are retired** (the retirement plan, `2026-11-29_legacy-crud-retirement-plan.md`), so two engine changes never overlap and a failure has one possible cause.
8. **Without urgency:** the reviews decision (item 4) and the fixes of the dormant hotel MCP workflows (item 7; mandatory only if one is ever reactivated).

**Can be bundled:** workflow-only or document-only items (8 and, when scheduled, 7) can share one n8n session; the foreign key of item 2 can share the structure of an H00x only with other constraint changes of the same day of watching.
**Must stay separate:** `user_companies` (item 6), `create_prereservation` (item 5) and the v6 change (item 9), each with its own runbook, backup, dry run, rehearsal and rollback.
**Must wait for the retirement of the legacy engines:** items 5 and 9.
**Rule for everything that touches data:** a fresh backup, a dry run, a rehearsal that ends in `ROLLBACK`, a rollback script and a restored-copy rehearsal on the exact production image come first; nothing is run without the owner's go-ahead for each step.

## 4. What stays out of scope

- Any change to `v4/news`, `v4/CRUD`, `v3/CRUD`, the OmniChannel workflows or the edge rule (the retirement plan covers them).
- The two owner test rows (H007 is its own proposal) and the historical cross-company booking (never edited or deleted).
- Re-activating any hotel MCP workflow or the inactive WhatsApp agent: that needs its own review and is not part of this plan.
- Moving the hotel to another company, migrating the hotel from the v5 engine to v6, and adding columns to `hotel_reviews` before the product decision.
- Changing the cascade rule of any table other than `user_companies`.

## 5. Read-only queries used (parameterised; no real rows are printed or stored in the repository)

Run by the owner against the hotel database unless stated; none writes.

```sql
-- item 2: expenses whose room is missing or belongs to another company (counts only)
SELECT count(*) FILTER (WHERE r.id IS NULL) AS without_room,
       count(*) FILTER (WHERE r.id IS NOT NULL AND r.id_company <> e.id_company) AS other_company
FROM public.hotel_expenses e LEFT JOIN public.hotel_rooms r ON r.id = e.room_id
WHERE e.room_id IS NOT NULL;

-- item 3: delete/update actions and deferrability of the foreign keys of the tickets table
SELECT conname, confdeltype, confupdtype, condeferrable, condeferred
FROM pg_constraint WHERE conrelid = 'public.hotel_maintenance_tickets'::regclass AND contype = 'f';

-- item 4: how many reviews exist (counts only)
SELECT count(*) AS rows, count(*) FILTER (WHERE is_approved) AS approved FROM public.hotel_reviews;

-- item 5: the signatures of the function and whether it is SECURITY DEFINER
SELECT p.oid::regprocedure AS signature, p.prosecdef AS security_definer
FROM pg_proc p WHERE p.proname = 'create_prereservation' AND p.pronamespace = 'public'::regnamespace;

-- item 6: the delete rule of the membership foreign keys (c = CASCADE)
SELECT conname, confrelid::regclass AS references, confdeltype
FROM pg_constraint WHERE conrelid = 'public.user_companies'::regclass AND contype = 'f';

-- item 7 (against the n8n database): which MCP workflows are live. Use the active version and the registered webhooks, NOT the "active" column
SELECT w.id, w.name, to_jsonb(w)->>'activeVersionId' AS active_version
FROM public.workflow_entity w WHERE w.name ILIKE '%MCP%' ORDER BY w.name;
SELECT count(*) AS hotel_mcp_webhooks FROM public.webhook_entity WHERE "webhookPath" ILIKE '%mcp%';
```

## 6. Not verified

- The live definitions of the hotel tables and of `user_companies` (the repository has none); the results above are the owner's read-only checks of 2026-11-29 and were not re-run in this session.
- Whether any client depends on the v6 model auto-registration (item 9), and the name of the audit table that would show it.
- The body of `create_prereservation`, the inactive v5 WhatsApp agent and `v5/Clean Prereservas` (none is in the repository).
- That the foreign key of item 2 can be created validated at the day of the change (the count is repeated at the clock's `T-30`).
- The exact production image for any rehearsal.

## 7. Files, rollback and mismatches

- Files: this record only. DB changes, workflows, MCP tools, frontend, build configurations, environment files, PWA files: **none**. The proposals `README.md` lists only proposal files, so it is not touched.
- Rollback of this change: revert the pull request.
- Objects in the live system but not in the repository: `create_prereservation`, `v5/Clean Prereservas`, the live `Model Allowed?` node, the table definitions of the hotel and of `user_companies`.
- Mismatches with `ARCHITECTURE.md`, `CLAUDE.md` and schema documents: none found; a full read of every schema document was **not done**.
