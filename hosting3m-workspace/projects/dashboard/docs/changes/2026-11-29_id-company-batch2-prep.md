# Change record: batch 2 preparation of the `id_company` hardening (workflow statement and H003)

Date: 2026-11-29. Branch: `chore/id-company-batch2-prep` (local; not committed, not pushed, no PR). Base: the latest `develop` at the start of the session (it already contains H002 and its documentation).

## 1. Goal and context

Batch 1 (H002) is applied in production: `id_company` is `NOT NULL` on five hotel tables, with foreign keys and per-company unique constraints next to the three old global ones (room number, e-mail, document id). Batch 2 removes the global ones in two steps that the owner will run **back to back**: (1) the guest upsert of the public booking engine conflicts per company, (2) the three global unique constraints are dropped (H003). Removing the default of `id_company` is a separate later change (H004) and is **not** part of this work. This session prepared the files only: **nothing was imported into n8n, nothing was applied to any database, and no live system was contacted**. The facts about the live instance (workflow node hashes, which workflows are active, the legacy engines being restricted at the edge, no web booking traffic yet) were reported by the owner and are not re-verified here.

## 2. What changed

Status of every item **at preparation time**: file only, not applied (the files were exercised only in throwaway local containers). **Applied in production by the owner on 2026-11-29: see section 9, which supersedes this line.**

The files belong to two sets that are meant to be **two separate pull requests**: **Set A (workflow: the JSON and its runbook)** and **Set B (database: the H003 files, the README rows and the H003 runbook)**. **Set B was merged into `develop` as #1192** (squash; `develop` was at `77d7c665` at that moment). **Set A was merged into `develop` as #1194** (`develop` at `1c21faf9`), so the link from the H003 runbook to the workflow runbook now has a target (see the order rule in section 3).

### Set A: workflow change (`workflows/08-public-booking-engine/v4/`)
- `v4_public_booking_engine.json` (modified): **one line changed**: in the node `Upsert Guest & Book` the conflict target `ON CONFLICT (email)` became `ON CONFLICT (id_company, email)`. No other node, parameter or connection changed (checked: 1 insertion, 1 deletion; the file still parses). The md5 of that node's query text changes from the value the owner reported live to `e855db5f45873023613762d9955ff2e5`. The other three nodes the owner compared (`Check Availability SQL`, `Get Specific Room SQL`, `Validate Email Format`) have the same md5 in the repo as the values reported live: no difference.
- `RUNBOOK_on-conflict-per-company.md` (new): the runbook of the workflow change: the exact change; the **mandatory real-node test on an inactive copy** (the engine **always runs as one hotel test tenant**; the "e-mail that exists in another company" comes from **one labelled seed guest in a NEW labelled QA tenant** (a prerequisite "Create the QA tenant": a read-only guard, the tenant statement, a read-only trigger check on `companys`, then the seed guest; each statement given exactly, run once by the owner, on a restored copy first; no existing tenant other than the hotel test tenant may hold test data); synthetic `@example.invalid` e-mails; values with commas, quotes, an empty phone and SQL-looking text; ten cases with the expected result before and after step 2; the synthetic rows are labelled and never deleted); the **list of every node of the workflow with an effect outside the database** (only the e-mail node; it must be disabled in the copy; no HTTP, messaging or other-system node exists in the export); the exact commands to compute the md5 of the `Upsert Guest & Book` query from the **downloaded workflow JSON** (Python and `jq`, which is the proof of what is published) and, as supporting evidence only, from the n8n database (with the caveat that the row may hold a saved draft); and the n8n 2.x import procedure of the root `CLAUDE.md`.

### Set B: database proposals and documents (`hosting3m-workspace/projects/dashboard/`)
- `database/proposals/H003_drop_global_guest_room_uniques.sql` (new): drops **only** the three global unique constraints. Dry run by default, `rehearse=true` ends in `ROLLBACK`, `apply=true` commits; one transaction with `lock_timeout` and `statement_timeout`; locks taken before the preconditions are read; fail-closed preconditions inside the transaction (the three per-company constraints exist with the expected definitions; each global constraint is present as expected or already absent; no foreign key depends on a global index); idempotent; row fingerprint of the two tables unchanged.
- `database/proposals/H003_rollback.sql` (new): recreates the three global constraints **only if** a duplicate check inside the transaction returns zero for each; otherwise it aborts, changes nothing and tells the owner to decide. It never deletes, merges or renumbers a row.
- `database/proposals/H003_state_check.sql` (new): read-only state (`before`, `partial`, `applied`).
- `database/proposals/H003_tests.sql` (new): tests for a disposable database only, guarded by an explicit setting (allowlist `h003.sandbox`, the same pattern as `H002_tests.sql`); they end in `ROLLBACK`.
- `database/proposals/H003_RUNBOOK.md` (new): the procedure, including **the combined sequence of steps 1 and 2 as one unit with a clock** (the QA tenant and seed guest on a restored copy first, then in production right after and before phase 1 of the real-node test, the day before; backup and restored-copy cycle first, with a read-only description of the two tables to confirm the columns the post-check statements use; the merge of the workflow JSON just before `T-30`; dry run and rehearsal of H003 before touching the workflow; then the workflow change and its verification; the H003 apply within minutes; state check; post-checks that end in `ROLLBACK`; **phase 2 of the real-node test at `T+12`**, which is the real verification of the live behaviour after both steps; what to do if step 1 or step 2 fails; and what to watch the next day).
- `database/proposals/README.md` (modified, 5 rows added): the five H003 files.
- `docs/changes/2026-11-29_id-company-batch2-prep.md` (this file; it describes both sets).

### Database, workflows, other categories
- **DB changes (migrations, tables, columns, functions, triggers): none applied.** H003, if later applied, drops three unique constraints. **The QA tenant creation is the only new write to `companys`** (one labelled row, created once by the owner, never deleted); the seed guest is one labelled row in `hotel_guests`. Both are data writes, not schema changes, and are described in `workflows/08-public-booking-engine/v4/RUNBOOK_on-conflict-per-company.md` (separate branch).
- **n8n workflows: one export file changed in the repo (one statement); the live workflow was not touched.** MCP tools: none.
- **Frontend, build configurations, environment files, PWA files: none.**
- **Left untouched on purpose:** the `DEFAULT` of `id_company` (H004 is separate); every H002 file; the other versions of the booking engine; all other workflows; `ci.yml`; the dashboard application; the legacy engines.

## 3. Business rules decided

Decided by the owner (approvals of 2026-11-28 and 2026-11-29):
- Steps 1 and 2 are executed **back to back** (minutes apart, each with its own verification); the day of watching comes **after both**. Reason: between them an e-mail that already exists in another company would fail with a duplicate-key error and the public form would show "received" with an empty 200.
- The **real-node test on an inactive copy** of the workflow is mandatory (test tenant, synthetic `@example.invalid` e-mails, values with commas and quotes). **Phase 1** (before step 2) runs in the test tenant the day before the sequence; **phase 2** (after step 2) runs only in the sandbox beforehand ("not run in production") and in the test tenant at `T+12` of the sequence.
- **Order rule (owner, 2026-11-29):** the workflow JSON is merged into `develop` **only on the day of the sequence, just before `T-30`**, and **no release of `develop` to `main` may happen before the workflow runbook's step 8 is verified live**; if a release is needed earlier for something else, the JSON change must not be in `develop`. The database pull request (Set B) was merged earlier (#1192); the workflow pull request (Set A) waits.
- **QA tenant (owner decision, 2026-11-29):** it does not exist and is created as a NEW labelled tenant `[TEST] QA Seed` (inactive, no rooms, no users), once by the owner, after a read-only guard (count `0` before, `1` after; if already `1` reuse its id; if more than `1` stop and ask). Order: guard, tenant and seed on a restored copy first; trigger check on `companys` on the copy (any row: stop and ask); only then the guard and the tenant statement in production; then the seed guest. **No existing tenant other than the hotel test tenant may hold test data**, because they belong to real clients. The tenant and the seed guest are never deleted. The statements live in the workflow runbook, referred to here by path only.
- Numbering: **H003** drops the three global unique constraints; **H004** (later) drops the default.
- **Nothing is applied before the owner finishes the day of watching of batch 1.**
- Rollback of H003 recreates the global constraints only when no duplicate exists; it never deletes or merges rows.

Open questions: which e-mails or room numbers (if any) will exist in two companies after step 2 and what to do about them (a decision the owner takes if the rollback aborts); when the public booking form is enabled.

## 4. How to test (throwaway database only; never against real hotel data)

Run (in a disposable PostgreSQL with H002 applied or in an empty one; the tests build a minimal stand-in and apply H002 themselves): `PGOPTIONS='-c h003.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H003_tests.sql`. Without the setting they refuse to run.

Verified in this session in throwaway PostgreSQL 15.4 containers (all passed in the development runs; the final full run and its file hashes are reported in the session reply):
- the 23 tests of `H003_tests.sql`: guard; dry run changes nothing; rehearsal runs the full path and rolls back; apply and rehearse together abort; preconditions fail closed (missing per-company constraint, global-named constraint with another definition, foreign key depending on a global index); apply drops exactly the three constraints and leaves rows and every other constraint untouched; after the drop the same room number, e-mail and document id coexist in two companies, a duplicate inside one company still fails on the per-company constraint, `NULL` e-mails never collide, `ON CONFLICT (id_company, email)` works and is scoped to its company, `ON CONFLICT (email)` fails; a second apply changes nothing; a partial state is completed; `H002_rollback.sql` refuses to run once a global constraint is gone; the H003 rollback recreates the three constraints without duplicates and aborts, changing nothing, when a cross-company duplicate exists (one case per constraint); rollback and apply alternate.
- the **runbook executed as written** (helper, backup commands, throwaway-container block with the exact image, post-check blocks all extracted from the runbook text; only placeholders substituted): the restore printed exit 0; the full H003 cycle ran on the restored copy and then on the prod-like container in the order of the clock; the post-checks ended in `ROLLBACK`, the second session saw 0 rows, and the row counts and fingerprint were identical before and after.
- **`ON CONFLICT` behaviour**, with H002 applied, using the statements bound as prepared statements (not the n8n node): the current statement attaches a booking of one company to a guest of another company when the e-mail exists there; the new statement before step 2 fails with the global unique constraint for such an e-mail (the hazard that justifies the back-to-back order) and works for a new e-mail; after the real H003 apply the same e-mail creates the company's own guest, the other company's guest is untouched, a repeat in the same company returns the same guest without renaming it, a new e-mail gives the same result as before, values with commas, quotes, an empty phone and SQL-looking text are stored exactly, and the old statement fails with "no unique or exclusion constraint matching the ON CONFLICT specification".
- the allowlist guard: refusal without the setting both on an empty database and on a database shaped like a real one (1500 bookings in one company); the tests pass with the setting.
- **Round 2 of the runbooks (2026-11-29):** the seed statement of the workflow runbook (as written before the QA-tenant prerequisite was added) ran on the restored copy; cases C9 and C10 were simulated with prepared statements (engine as the company with rooms, the seeded e-mail owned by another company): before step 2 the seeded e-mail fails with the global constraint, after the real H003 apply the company gets its own guest, the seeded guest is untouched, and a repeat returns the company's guest; the md5 snippets were run on the repo JSON (`e855db5f45873023613762d9955ff2e5`), on the previous text (`bcf4a9e5e21ec0c0dfe41842c97852ed`) and on a one-element list wrapper, with both Python and `jq`; the database variant of the hash was run against a stand-in `workflow_entity` table; the read-only table descriptions of the clock were run on the restored copy. The throwaway containers used the image of the local database container (a pgvector image, the same family as production; its exact digest is not known to be the production one): this is stated in the session reply together with what that leaves unverified.

Cases of the standard list that are **not applicable** to this change: leading zeros of room numbers beyond plain values, `data:[{}]`, HTTP 200 with `error:true`, numerics arriving as strings, dates around midnight in America/Mexico_City, ADMIN vs non-ADMIN menu visibility (no application layer involved). **Cross-tenant at the database level** is covered (per-company constraints; same value in two companies). **Not verified:** the real-node test on an inactive copy of the workflow (it needs the n8n instance; it is a mandatory step of the runbook, not done in this session), and any cross-tenant attempt through a gateway or the UI.

## 5. Rollback

- **Repository:** revert the pull request(s).
- **Workflow change in n8n (when it is applied):** re-import the live JSON exported before the change, save, publish and verify its hash (the procedure is in the workflow runbook). Valid while step 2 has not been applied; if step 2 was applied, either keep the new statement (the per-company constraint remains) or recreate the global constraint first with the H003 rollback.
- **H003:** `H003_rollback.sql` (dry run by default, `rehearse`, `apply`). It aborts if a duplicate exists; in that case the owner decides. **`H002_rollback.sql` refuses to run while a global constraint is missing**, by design; use the H003 rollback first.
- The real rollbacks were not run on any live system.

## 6. Known gaps and risks, pending work

- **Order hazard (documented, not removable by this change):** step 1 without step 2 fails for an e-mail that already exists in another company, and step 2 without step 1 breaks every web booking. The runbook sequences them with a clock and asks the owner to record, beforehand, how many guests outside the main company have a real e-mail (the owner reported one).
- After step 2 a lookup by e-mail, room number or document id that does not filter by company becomes ambiguous; the legacy engines are restricted at the edge (owner-reported) and the MCP tools are inactive. A security review of the legacy engines was carried out and is tracked privately.
- The removal of the default (H004) cannot be preceded by a list of writers that omit `id_company`: no statement statistics are available on the server. It stays a separate change.
- A scheduled workflow that updates pending reservations is live and has **no export in the repo**; it is a follow-up to bring it in (redacted). The live copy of the legacy engines also differs from their exports (tracked privately).
- **Documents that become obsolete after step 2** (to update only after the owner confirms that step 2 was applied; **not edited now**): comments in `database/proposals/H001_hotel_test_tenant.sql` (the "globally UNIQUE" notes), `H001_tests.sql`, `H001_rollback.sql`, and the corresponding sentence of `H001_RUNBOOK.md` (re-seeding is not supported because of global uniqueness); the sentences of the batch 1 runbook and record that say the global constraints still decide duplicates (historical for batch 1; add a pointer); the paragraph of `workflows/08-public-booking-engine/v4/README.md` that describes `ON CONFLICT (email)`; and the sentence of the root `CLAUDE.md` that says the guest e-mail is globally unique.
- Pending pull requests: **Set B (database) was merged as #1192; Set A (workflow) is pending and merges only on the day of the sequence, just before `T-30`, after updating it with `develop`**; later H004 and its runbook; applying the allowlist guard to `H001_tests.sql` (already listed).
- **Unverified until the copy test of the QA tenant** (the workflow runbook's step (a)/(b), on a restored copy of the real database): whether `company_name` is unique in `companys` (the guard exists because it is not known to be); whether `'Pruebas'` is an accepted `relation_type` value; which columns of `companys` are `NOT NULL` or have defaults beyond the three the statement sets; and whether `companys` has triggers (a returned row means stop and ask). The sandbox schema used to write the runbook is not the production schema.
- Not verified: see sections 4 and 7.

## 7. Objects in the live system but not in the repo

- The scheduled workflow mentioned above (no export in the repo).
- The database function used for pre-reservations exists only in the live database (known from earlier work).
- The live copies of some legacy workflows differ from their exports.
- The live node text of the booking engine matched the repo for the four nodes compared (owner-reported hashes versus hashes computed in this session).
How checked: reading the repo and comparing owner-reported hashes; no live access.

## 8. Mismatches with ARCHITECTURE.md, CLAUDE.md and schema docs

List only (not edited): the root `CLAUDE.md` says the guest e-mail uniqueness is global (true until step 2, then obsolete); `workflows/08-public-booking-engine/v4/README.md` documents `ON CONFLICT (email)` (obsolete once step 1 is imported); the H001 comments and runbook describe global uniqueness. The dashboard `ARCHITECTURE.md` and `CLAUDE.md` (read earlier in the session) do not contradict this change. No schema document exists for the hotel tables.

## Policy check (visual MVP and project rules)

- No UI, mock, service worker, manifest, money, IVA/ISH or CFDI file changed (`git status` shows only the files listed in section 2). A production-build parity run was not needed and was not run (no application source changed).
- The workflow statement stays parameterised (bound values, no interpolation); the new SQL scripts contain no external input. The company of the web bookings still comes from the workflow's own configuration node, not from the visitor.
- Production safety: nothing destructive against any live system; every script has a dry run, a rehearsal that ends in `ROLLBACK`, a backup step in the runbook and a rollback.

## 9. Applied (by the owner, 2026-11-29)

Everything in this section is **owner-reported**: this session did not see production, and the public files carry placeholders only (no real container, database, user, image, host, workflow id or company ids). The details with real names and values are in the owner's private notes. All times are local, America/Mexico_City, 2026-11-29. `<TEST_COMPANY_A>` is the hotel test tenant, `<QA_COMPANY>` is the new labelled QA tenant of the workflow runbook (the seed guest's tenant).

- **Step 1, the workflow, published at 09:53.** The live workflow `v4/Public Booking Engine (B2C)` now uses `ON CONFLICT (id_company, email) DO UPDATE SET email = hotel_guests.email`. The md5 of the `Upsert Guest & Book` query in the file **downloaded after the import** is `e855db5f45873023613762d9955ff2e5`. The previous version (md5 `bcf4a9e5e21ec0c0dfe41842c97852ed`) is kept as the rollback file in the owner's private backups. The workflow id is not recorded in this public file.
- **Step 2, H003, applied at 10:03:35** through the sequence of the runbook (section 8). The pre-H003 dump is kept on the server until batch 2 closes. Global unique constraints dropped: `hotel_rooms_room_number_key`, `hotel_guests_email_unique`, `hotel_guests_doc_id_key`. Per-company unique constraints kept: `(id_company, room_number)`, `(id_company, email)`, `(id_company, doc_id)`. The `DEFAULT` of `id_company` on the 7 tables was **not touched** (H004 is a separate, later change). The post-checks passed. Not recorded: the exact `T0`-to-apply interval, the state-check and fingerprint output lines, and whether the clock rows `T-60` to `T-5` were run exactly as written.
- **Real-node test on the inactive copy, phase 2 (after both steps),** with the copy's `Site Config` set to `<TEST_COMPANY_A>` and the seed guest in `<QA_COMPANY>`; all rows are in those two test tenants:

  | Case | Result |
  |---|---|
  | C1 | New guest and booking created: OK |
  | C2 | Same e-mail reuses the guest, the name is not overwritten, two bookings |
  | C3 | Commas stored exactly |
  | C4 | Quotes intact; phone stored as NULL |
  | C5 | SQL-looking text stored literally |
  | C6 | Upper-case e-mail creates a distinct guest (comparison is case-sensitive) |
  | C7 | Invalid e-mail returns 400; no row written |
  | C8 | Numeric phone and guests stored as text |
  | C9/C10 | The same e-mail as the seed guest of `<QA_COMPANY>` now creates a separate guest in `<TEST_COMPANY_A>`; the seed guest is unchanged |

  Leak checks: **zero test rows outside the two test tenants**, and none in the main company or in any other real company. Not recorded: phase 1 (before step 2) results of the same test; the case table's phase-1 column is not reported.
- **Day of watching, first checks:** the database log after H003 shows only the pre-existing n8n error on `ON CONFLICT` in an n8n internal table (3120 occurrences in the previous 24 hours, the same 30-second pattern; unrelated to this change). No n8n error executions after 10:03. The only real writes since H003 are in `<TEST_COMPANY_A>` (test).

**Still open (not verified):** the **first real lead through the live engine**, and **the repeat of these checks the next day**. Until those are done, batch 2 is not closed.

**Known follow-ups, unchanged:** H004 (removing the `DEFAULT`, separate and later), retiring the legacy CRUD engines, and batch 3.

**Stale statements elsewhere, left as they are:** the header comment of `H003_drop_global_guest_room_uniques.sql` ("not applied anywhere") was deliberately not edited, to keep the SQL file and its hash unchanged; it is outdated. Sections 2 to 8 above describe the state at preparation time (file only, not applied); this section 9 supersedes them.
