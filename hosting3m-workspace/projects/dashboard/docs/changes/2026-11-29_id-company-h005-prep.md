# Change record: H005 preparation, composite foreign keys that bind a child row to a parent of the same company (batch 3, step 1)

Date: 2026-11-29. Branch: `feat/id-company-h005-composite-fks` (local; not committed, not pushed, no PR). Base: `develop` after the H004 preparation.

## 1. Goal and context

H002 and H003 are applied in production and H004 is prepared (owner-reported; see the earlier records). Every hotel table has `id_company NOT NULL` with a foreign key to `companys`, but nothing in the database stops a child row from pointing to a parent of **another** company: the existing single-column foreign keys check only that the parent exists. One historical booking of that kind exists in production (owner-reported); the owner decided to leave it as it is. This session wrote the H005 proposal files, their tests and runbook; nothing was applied.

## 2. What changed

Status of every item: **file only, not applied** (nothing applied in LOCAL, DEV or PRODUCTION; the files were exercised only in throwaway local PostgreSQL 15.4 containers).

All files are in `hosting3m-workspace/projects/dashboard/database/proposals/` unless stated:
- `H005_composite_company_fks.sql` (new): adds five `UNIQUE (id, id_company)` on the parents (`hotel_expenses`, `hotel_guests`, `hotel_maintenance_tickets`, `hotel_room_inspections`, `hotel_rooms`) and eight composite foreign keys `(child column, id_company)` → parent `(id, id_company)` (bookings→rooms, bookings→guests, inspections→rooms, assets→rooms, tickets→rooms, tickets→inspections, tickets→expenses, expenses→tickets). **Seven are created valid in the same transaction; only bookings→rooms is created `NOT VALID` and is never validated.** Dry run by default (it prints the cross-company count of every foreign key), `rehearse=true` ends in `ROLLBACK`, `apply=true` commits. One transaction, `lock_timeout` 5 s, `statement_timeout` 30 s, the seven tables locked first in one statement; preconditions re-checked inside the transaction and fail-closed (H002 and H003 applied; parents have `PRIMARY KEY (id)`; every child column has its valid single-column foreign key; any object with an H005 name is absent or exactly as expected, including its validation state). **The apply and the rehearsal refuse to run unless `-v allow_bookings_room=<n>` is passed explicitly and the live count of bookings whose room belongs to another company equals it; any other cross-company count aborts.** Idempotent; a data fingerprint and a structure fingerprint (without the created objects) are compared before the end.
- `H005_rollback.sql` (new): drops only the eight composite foreign keys and the five unique constraints, identified by name and definition; refuses to drop a unique constraint that another foreign key depends on; never touches a row, the single-column foreign keys or the defaults; idempotent.
- `H005_state_check.sql` (new): read-only, `-v expect=before|applied|rolled_back` (and `partial` is reported); prints the unique constraints present (of 5), the composite foreign keys present (of 8), how many are validated, and whether the validation state is the expected one (**7 validated, 1 not validated, the bookings→rooms one**).
- `H005_tests.sql` (new): part 1 runs in one transaction on a disposable database, guarded by the allowlist setting `h005.sandbox`, and ends in `ROLLBACK`; part 2 commits its own fixture rows to prove the behaviour of the historical booking on committed rows and needs an extra setting (`h005.sandbox_commit`); it removes its fixture rows by id.
- `H005_RUNBOOK.md` (new): the procedure, including the **prerequisite checklist** (a fresh live catalog listing, the per-foreign-key cross-company violation query, repeated at the `T-30` row of the clock, a re-check of the writers), the **mandatory restored-copy rehearsal on the exact production image** with the same image-id check line as H004, the **post-checks inside `BEGIN ... ROLLBACK`**, a check of the historical booking on the **restored copy only**, the **day-of-watching pattern** (foreign key violation lines with the new constraint names, counted and never pasted; n8n error executions; writes per company; the historical booking still reachable and untouched) and the rollback.
- `README.md` (changed): five H005 rows.
- `docs/changes/2026-11-29_id-company-h005-prep.md` (new): this record.

DB changes (migrations, tables, columns, functions, triggers): **none applied**; H005, if later applied, adds five unique constraints and eight foreign keys. n8n workflows and MCP tools: **none**. Frontend, build configurations, environment files, PWA files: **none**.
Left untouched on purpose: every H001 to H004 file; all workflows; the dashboard application; the legacy engines; `hotel_expenses.room_id` (no foreign key today; a batch 3 candidate); supporting indexes on the child columns; `hotel_reviews`; the single-column foreign keys (they stay); the historical booking (never deleted or edited).

## 3. Business rules decided (owner, 2026-11-29)

- **Seven of the eight composite foreign keys are created valid in the same transaction** (the tables have at most about 1.5 thousand rows and the owner's live check shows zero cross-company rows for them). **Only bookings→rooms is `NOT VALID` and it is never validated while the known historical cross-company booking exists.** There is no separate validate script.
- The **historical booking is never deleted or edited** (no data change).
- `hotel_expenses.room_id` stays out of H005 (a batch 3 candidate); no supporting indexes on child columns in H005.
- One transaction with plain `ADD CONSTRAINT UNIQUE (id, id_company)` on the five parents (no concurrent index build).
- **The apply must refuse to run unless the expected allowance is passed explicitly and equals the live count**; any other cross-company count aborts. The dry run prints the counts per foreign key.
- Order: **H004 first, then H005**, each with its own day of watching. **Rollback order: H005, H004, H003, H002.**
- The existing single-column foreign keys stay. A `NULL` child column still passes (`MATCH SIMPLE`); the three cancelled bookings without a room keep passing.
- Open questions: when to start the H004 day of watching, which decides when H005 can be scheduled; whether the owner will ever fix the historical booking (the constraint would then be validated by a reviewed, separate decision, not by these scripts).

## 4. How to test (throwaway database only; never against real hotel data)

Run in throwaway local PostgreSQL 15.4 containers (loopback, no volumes, removed afterwards), from the proposals folder, with `PGOPTIONS='-c h005.sandbox=yes'` (and `-c h005.sandbox_commit=yes` for part 2). **The containers used a local image whose id differs from the production image id; the PostgreSQL build string is identical: the tests are development evidence only.** The session reply of the day reports the results and the file hashes. Part 1 covers: the guard; the "before" state; dry run (with and without the allowance) and rehearsal leave nothing behind; `apply` together with `rehearse` aborts; the allowance (missing, too high, zero, non-numeric, a new cross-company row in another relationship, a second cross-company booking); each structural precondition aborts (H003 not applied, H002 constraint missing, nullable column, missing single-column foreign key, an H005 name with another definition, an H005 foreign key in the wrong validation state) and leaves the database unchanged; the apply creates 5 + 8 objects, seven valid and one not valid, leaves the existing structure and data unchanged and keeps the single-column foreign keys; same-company parents and `NULL` parents are accepted on all eight relationships; a parent of another company is refused with `23503` and the composite constraint name on all eight, for inserts and for key-changing updates; a change of the historical-shaped booking to a cross-company key fails and its `VALIDATE` is refused; the **v5 auto-registration metadata path** (`information_schema.key_column_usage`, the query of the `Get` node) with the composite keys present: the set of columns and every distinct row stay the same, only duplicate rows appear for the key columns, and a column without a foreign key is still returned once; a second apply is a no-op; the apply from a partial state; the rollback (dry run, rehearsal, apply, twice) restores the starting structure and touches no row; the rollback refuses a dependent foreign key of another origin and a changed definition; apply, rollback, apply, rollback ends where it started. **Part 2** runs on committed rows: an update of the historical-shaped booking that leaves `room_id` and `id_company` unchanged succeeds (plain update and the insert-as-upsert path of the v5 engine), a change to a cross-company room fails, `VALIDATE` is refused, the booking stays present and the constraint stays not valid. (A single transaction cannot prove the unchanged-key update, because PostgreSQL re-checks a foreign key for a row inserted by the current transaction.)
Standard cases that are **not applicable** to this change (DDL only, no application input): values with quotes, commas, leading zeros, `data:[{}]`, HTTP 200 with `error:true`, numerics as strings, dates around midnight, role-based menu visibility. Cross-tenant attempts: tested at database level as above; **not verified against the live gateway** (no live system was touched).

## 5. Rollback

`H005_rollback.sql` (dry run first, then `-v apply=true`) drops the thirteen objects of H005 only; repository: revert the pull request. **Order of rollbacks: H005, then H004, then H003, then H002.** After the rollback a row may again point to a parent of another company, as before H005.

## 6. Known gaps and risks, pending work

- A writer that links a parent of another company (a list of another company, a stale id, an automation) starts to fail with `23503` after H005. Through n8n a database error can reach the user as an empty HTTP 200 or `error: true`, so the runbook watches the database log for a full business day and never asks to paste the lines. The listing of the live writers comes from owner-run queries that predate H005: the runbook repeats them and re-checks the counts at `T-30`.
- The bookings→rooms constraint stays **not validated**: new and changed keys are enforced, existing rows are not scanned, so that table has no validated guarantee of same-company rooms.
- The composite keys add duplicate rows to the metadata query of the v5 auto-registration path; in the v5 export no node connects to that query. Not checked in other engine versions.
- Not verified: the live catalog after H002 and H003 (the earlier listings predate them); the live writers; the exact production image (the throwaway containers used a local image whose id differs from the production image id, checked by the owner; the PostgreSQL build string is identical, PostgreSQL 15.4, Debian 15.4-2.pgdg120+1).
- Pending: H004 itself (apply and day of watching), batch 3 remaining items (the `X-Tenant-ID` check, `hotel_expenses.room_id`, `hotel_reviews`, the pre-reservation function, the membership foreign key action), retiring the legacy CRUD engines, applying the allowlist guard to `H001_tests.sql`.
- Pending pull request: this one (database proposal files and documents only; no workflow file).

## 7. Objects in the live system but not in the repo

Identified (owner-reported results of read-only queries, earlier today and on 2026-11-28; this session did not re-check them): the live foreign key and index names of the hotel tables (the repository does not contain the table definitions; the proposals read the catalog by definition, not by name), a live function for pre-reservations and a scheduled workflow that cancels expired pending bookings, neither of which has an export in the repository. The runbook's prerequisite P1 re-reads the catalog before applying. Checked in this session: repository only (SQL files, workflow JSON exports, application code, tests and fixtures) plus the owner's earlier read-only results.

## 8. Mismatches with ARCHITECTURE.md, CLAUDE.md and schema docs (list only)

- No statement in `ARCHITECTURE.md` or the dashboard `CLAUDE.md` describes parent-child integrity between companies, so none is contradicted. The batch 1 record and the H002 runbook say that the foreign keys do not stop a row from pointing to a parent of another company: H005 is the change they refer to.
- A full read of every schema document was **not done**.

## Applied (by the owner, 2026-11-30, in the evening)

Owner-reported; this session did not touch any live system.

- **Applied** in production in one transaction, with the allowance of exactly one known cross-company booking: **five** `UNIQUE (id, id_company)` and **eight** composite foreign keys added, **seven validated** and the bookings-to-rooms one **`NOT VALID` on purpose and never validated** (one historical cross-company booking exists and is never edited or deleted). The row fingerprint of the seven tables was unchanged by the apply; the state check reported `applied`.
- **Evening window = a deviation from the runbook's weekday-morning rule, accepted explicitly by the owner** (reason: more hotel activity expected the next day). Mitigations used: the full method (a backup, a restored-copy rehearsal on the exact production image id, the readiness block twice, the production dry run and rehearsal, the post-apply checks in a second session), the owner present, and the rollback script ready. See section 13 of the runbook for when such a deviation is acceptable.
- **Writers reviewed before the apply (P3):** the room-selection queries of the live public booking engine filter by the company of its own configuration node, and the only live writer of these columns is the already reviewed guest-and-booking upsert node.
- **Post-apply checks passed:** the eight relationships refused a parent of another company with the expected constraint names, same-company parents were accepted, no row stayed behind (checked from a second session), the historical booking was still present, unchanged and still the only cross-company one, no database log line carried the new constraint names, no n8n execution failed since the apply, and a real write through the dashboard succeeded right after the apply.
- **Status: closed 2026-12-01.** The watching day (apply until the evening of 2026-12-01, real activity) passed with no violations, no n8n executions in error and the historical exception unchanged (see section 14 of `H005_RUNBOOK.md`). **Open observation:** no booking arrived through the public booking engine path during that day (all new bookings were direct entries), so that path was validated only by the rehearsal and by the constraints being validated; the next public booking should be checked once with the read-only bookings checks.
- **Rollback** stays available: `H005_rollback.sql` drops only the thirteen objects of H005 (dry run first); order of rollbacks: H005, H004, H003, H002.
- **Next, in the batch 3 plan:** the composite foreign key for `hotel_expenses.room_id` now that H005 is closed, the log-only `X-Tenant-ID` check, and `user_companies` cascade to restrict separately.
- Not recorded: the exact duration of the apply and the per-company counts (kept privately).

## Policy check (visual MVP and project rules)

- No UI, mock, service worker, manifest, money, IVA/ISH or CFDI file changed (`git status` shows only files under `database/proposals/` and `docs/changes/`).
- The SQL is DDL with no external input and no interpolation; there is no parameterised application query in this change.
- Production safety: nothing destructive against any live system; every script has a dry run, a rehearsal that ends in `ROLLBACK`, a backup step in the runbook and a rollback. No row is read for change or written; the historical booking is never touched.
