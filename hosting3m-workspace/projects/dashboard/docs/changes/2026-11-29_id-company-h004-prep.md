# Change record: H004 preparation, dropping the `DEFAULT 1` of `id_company` on the hotel tables (batch 2, step 3)

Date: 2026-11-29. Branch: `feat/id-company-h004-drop-defaults` (local; not committed, not pushed, no PR). Base: `develop` after batch 2 (H003 and the workflow statement) was applied by the owner.

## 1. Goal and context

Batches 1 and 2 (H002, the workflow statement and H003) are applied in production (owner-reported; see section 9 of `2026-11-29_id-company-batch2-prep.md`). Seven hotel tables still carry `id_company integer NOT NULL DEFAULT 1`, so a writer that forgets to send the company is silently placed in the main company. H004 removes that default so such a writer fails loudly (`23502`) instead. This session wrote the proposal files, their tests and runbook; nothing was applied.

## 2. What changed

Status of every item: **file only, not applied** (nothing applied in LOCAL, DEV or PRODUCTION; the files were exercised only in throwaway local PostgreSQL 15.4 containers).

All files are in `hosting3m-workspace/projects/dashboard/database/proposals/` unless stated:
- `H004_drop_id_company_defaults.sql` (new): drops only the default of `id_company` on `hotel_assets`, `hotel_bookings`, `hotel_capital_injections`, `hotel_expenses`, `hotel_guests`, `hotel_room_inspections` and `hotel_rooms`. Dry run by default, `rehearse=true` ends in `ROLLBACK`, `apply=true` commits; one transaction, `lock_timeout` 5 s, `statement_timeout` 30 s, the seven tables locked first in one statement; preconditions re-checked inside the transaction and fail-closed (H002 and H003 applied as **hard** preconditions; per table: `integer`, `NOT NULL`, not identity or generated, default exactly `1` or already absent, no trigger, no rewrite rule); idempotent; a data fingerprint and a structure fingerprint (without defaults) compared before the end of the transaction.
- `H004_rollback.sql` (new): restores `DEFAULT 1`; touches no row; refuses a default other than `1` and a nullable column; idempotent.
- `H004_state_check.sql` (new): read-only, `-v expect=before|applied|rolled_back`; reports defaults, `NOT NULL`, per-company and global unique counts.
- `H004_tests.sql` (new): throwaway database only, guarded by an allowlist session setting (`h004.sandbox`), ends in `ROLLBACK`.
- `H004_RUNBOOK.md` (new): the procedure, including the **prerequisite checklist** (a fresh listing of the live workflow nodes with statement text and active flags, a re-run of the function/view/trigger/rule checks, a written confirmation about the iCal sync, cron jobs, BI tools and scripts, the current value of the public engine's company setting), the **clock with a restored-copy rehearsal on the exact production image**, the **post-checks inside `BEGIN ... ROLLBACK`**, the **day-of-watching pattern** (the database log for `null value in column "id_company"`, n8n error executions, rows per company), the rollback and what not to do.
- `README.md` (changed): five H004 rows.
- `docs/changes/2026-11-29_id-company-h004-prep.md` (new): this record.

DB changes (migrations, tables, columns, functions, triggers): **none applied**; H004, if later applied, drops seven column defaults. n8n workflows and MCP tools: **none**. Frontend, build configurations, environment files, PWA files: **none**.
Left untouched on purpose: every H001, H002 and H003 file; all workflows; the dashboard application; the legacy engines; `hotel_maintenance_tickets` and `hotel_reviews` (batch 3).

## 3. Business rules decided (owner, 2026-11-29)

- Scope: **exactly the seven tables**; `hotel_maintenance_tickets` and `hotel_reviews` stay in batch 3.
- **No `log_statement`**: it would be a production configuration change and would log guest personal data. The dynamic evidence is the failed-insert statements that PostgreSQL already logs during the day of watching.
- `create_prereservation` stays independent of H004 (batch 3).
- The iCal sync and any other non-n8n client are **prerequisites to apply**, not to writing the files: they are listed as an unresolved checklist in the runbook.
- **Hard precondition:** H002 and H003 applied.
- The day of watching is **one full business day with real hotel activity**; apply on a weekday morning.
- The first real web lead is **not** a prerequisite of H004: the public form is not active yet; the first lead is a requirement to activate the form. Batch 2 closes after the next-day checks.
- Open questions: the answers to the iCal / other-clients checklist; whether a real writer exists that omits the column (the checklist and the day of watching are what answer it).

## 4. How to test (throwaway database only; never against real hotel data)

Run in throwaway local PostgreSQL 15.4 containers (loopback, no volumes, removed afterwards), from the proposals folder, with `PGOPTIONS='-c h004.sandbox=yes'`. The session reply of the day reports the results and the file hashes. Cases covered by `H004_tests.sql`: the guard refuses without the setting; before H004 an insert without `id_company` gets company 1 on all seven tables; dry run and rehearsal leave nothing behind; `apply` together with `rehearse` aborts; each precondition aborts (H003 not applied, H002 constraint missing, nullable column, default other than 1, trigger, rewrite rule, missing foreign key, missing index) and leaves the database unchanged; apply drops the seven defaults and keeps `NOT NULL`, structure and data; after apply an insert without `id_company` fails with `not_null_violation` on `id_company` on all seven tables, and explicit inserts still work; apply twice is a no-op; the rollback (dry run, rehearsal, apply, twice) restores the same default expressions and structure and touches no row, and refuses a default other than 1 and a nullable column; partial states; apply, rollback, apply, rollback ends where it started.
Standard cases that are **not applicable** to this change (DDL only, no application input): values with quotes, commas, leading zeros, `data:[{}]`, HTTP 200 with `error:true`, numerics as strings, dates around midnight, role-based menu visibility. Cross-tenant attempts: the change adds no cross-tenant path; **not verified against the live gateway** (no live system was touched). Policy check below.

## 5. Rollback

`H004_rollback.sql` (dry run first, then `-v apply=true`) restores `DEFAULT 1`; repository: revert the pull request. Rows written between H004 and its rollback keep the company they were written with. **Order of rollbacks: H004, then H003, then H002.** `H002_rollback.sql` must not be run while H004 is applied: it restores nullability, and without the default an omitted `id_company` would then be stored as `NULL` silently.

## 6. Known gaps and risks, pending work

- A writer that omits `id_company` and is not visible to the repository or to the workflow listing (an iCal sync, a cron job, a BI tool or a script) would start failing after H004. The runbook asks for written confirmation first and watches the database log for a full business day. **Through n8n a failed insert can reach the user as an empty HTTP 200**, so the check is in the database log, not on screen.
- The log lines of a failed insert carry the row values (possible personal data): the runbook says to count them and never to paste them.
- The listing of the live workflow nodes comes from owner-run read-only queries of 2026-11-28, which predate batch 2: the runbook repeats it the day before and at `T-30`.
- Not verified: the live n8n workflows and database objects (this session touched no live system); the exact production image (the throwaway containers used the image of the local database container, a pgvector image of the same family; its digest is not known to be the production one).
- Not verified: the H004 tests ran in throwaway containers from a local image whose id differs from the production image id (checked by the owner); the PostgreSQL build string is identical (PostgreSQL 15.4, Debian 15.4-2.pgdg120+1). The tests are development evidence only; the rehearsal on the exact production image (with the image-id check of the runbook) is what counts before the apply.
- Pending: batch 3 (the `X-Tenant-ID` check, the stray booking decision, composite foreign keys, `hotel_reviews`, the pre-reservation function, the membership foreign key action), retiring the legacy CRUD engines, applying the allowlist guard to `H001_tests.sql`.
- Pending pull request: this one (database proposal files and documents only; no workflow file).

## 7. Objects in the live system but not in the repo

Identified (owner-reported results of read-only queries, 2026-11-28; this session did not re-check them): a live database function for pre-reservations and a scheduled workflow that cancels expired pending bookings (an `UPDATE` only), neither of which has an export in the repository. Both are listed in the runbook's prerequisite checklist to be re-read before applying. Checked in this session: repository only (workflow JSON exports, SQL files, application code, tests and fixtures).

## 8. Mismatches with ARCHITECTURE.md, CLAUDE.md and schema docs (list only)

- No statement in `ARCHITECTURE.md` or the dashboard `CLAUDE.md` describes the column defaults, so none is contradicted. The H002 and H003 files and runbooks say that no default is removed: that was true for those batches and stays true; H004 is the separate change they refer to.
- The proposals README row of `H003_RUNBOOK.md` and the batch 2 record describe H004 as "separate and later": consistent with this record.
- Documents that mention the default as a safety net, if any, were not found by keyword search; a full read of every schema document was **not done**.

## Applied (by the owner, 2026-11-29)

Owner-reported; this session did not touch any live system.

- **Applied** at 21:53 UTC (15:53 local, a Sunday). The apply printed `H004 COMMITTED`; the state check reported `applied` with defaults 0/7 and NOT NULL 7/7; the row fingerprint printed by the script was unchanged.
- **Before the apply:** a fresh full backup, and the whole of runbook sections 6 and 7 on a restored copy of that backup on the exact production image (image ids equal), including the rollback and a second rollback. All of it was clean, with identical row fingerprints before the apply, after it and after the rollback. On production, the state check, dry run and rehearsal were clean right before the apply. A final backup was taken minutes before the apply.
- **Prerequisites P1 to P7 were met.** The live writers that insert into the seven tables are the public booking engine (sends the company explicitly), the v5 CRUD engine (always injects the tenant column from the verified token, fail-closed, discarding any client value) and the function `create_prereservation` (both INSERTs send the company). No triggers, rules or views are involved; the legacy engines are fenced at the edge; no writer outside n8n exists (owner confirmed).
- **Owner decision (recorded as such):** two process preconditions of runbook section 2 (batch 2 closed; a weekday morning) were waived by the owner because he is the only user. The interim batch 2 checks at about 11 hours were clean. The day of watching is replaced by the code verification of the writers plus the post-checks.
- **Post-checks:** the seven tables refuse an insert without `id_company`; an insert with an explicit company works; nothing was left behind; counts and fingerprint equal the pre-apply baseline. **First look (about 5 minutes after the apply):** no null-company error in the database log, no other database error apart from the known n8n insights noise, no n8n error execution, rows per company equal to the baseline.
- **Still pending:** the watching of section 9 (the owner is unavailable on 2026-11-30; he runs the same three checks, measured since the apply, when he returns) and the batch 2 closure.
- **Rollback** remains the H004 rollback script. Order: H004, H003, H002.
- Not recorded: the exact duration of the apply, and the tenant-level row counts (kept privately).

## Policy check (visual MVP and project rules)

- No UI, mock, service worker, manifest, money, IVA/ISH or CFDI file changed (`git status` shows only files under `database/proposals/` and `docs/changes/`).
- The SQL is DDL with no external input and no interpolation; there is no parameterised application query in this change.
- Production safety: nothing destructive against any live system; every script has a dry run, a rehearsal that ends in `ROLLBACK`, a backup step in the runbook and a rollback. No row is read for change or written.
