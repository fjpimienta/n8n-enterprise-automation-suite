# Change record: `id_company` constraints on the hotel tables, batch 1 (proposal H002)

Date: 2026-11-28. Branch: `chore/dashboard-id-company-constraints`. The proposal was merged into `develop` through pull request #1190 (squash commit `fba9a326`) and applied in production by the owner on 2026-11-28 (section 9). Base of the original work: the latest `develop` at the start of the session.

## 1. Goal and context

Batch 1 of a plan to harden the tenant column (`id_company`) of the hotel tables. This batch is **additive only**: no existing valid write is affected, but writes that send a `NULL` or a non-existent `id_company` start failing, which is the purpose (the owner's live data and 14-day error baseline say no writer does either today). It was prepared as hand-applied proposal files in `projects/dashboard/database/proposals/`, in the same style as H001. **In this session nothing was applied to any live system, and no live system was contacted**: the only database used was a throwaway local PostgreSQL 15.4 container (loopback only, no volumes, removed afterwards). *(Update: the owner applied the batch in production afterwards, see section 9.)* The facts about the live database come from read-only preflight checks that the owner ran and reported (2026-11-28); they were not re-verified by this session.

## 2. What changed

Status of every item when written: **file only, not applied**; the files were exercised only in the throwaway container. *(Superseded: applied in production by the owner on 2026-11-28, see section 9; the SQL files were not changed by that.)*

### Files in the repository (all under `hosting3m-workspace/projects/dashboard/database/proposals/`)
- `H002_id_company_constraints.sql` (new): the batch, in four parts: (a) `SET NOT NULL` on `id_company` for five tables; (b) a plain index on `id_company` where missing (five tables); (c) a foreign key to the companies table, `ON UPDATE RESTRICT ON DELETE RESTRICT`, added `NOT VALID` and then validated, on the seven tables that lack one; (d) per-company unique constraints next to the existing global ones: `(id_company, room_number)` on rooms, `(id_company, email)` and `(id_company, doc_id)` on guests. Dry run by default, `rehearse=true` runs the full path and ends in `ROLLBACK`, `apply=true` commits; one transaction with `lock_timeout` 5 s and `statement_timeout` 30 s; fixed lock order taken before any precondition is read; preconditions re-checked inside the transaction and fail-closed (no `NULL`, no orphan, no per-company duplicate, expected existing objects present with the expected definitions, any object it would create absent or exactly as expected); idempotent; a data fingerprint taken after the locks and compared before the end.
- `H002_rollback.sql` (new): drops exactly the objects the batch creates (only if their definition is exactly the expected one) and makes `id_company` nullable again on the five tables. It never deletes or modifies a row. It refuses to run if one of the three global unique constraints is missing.
- `H002_state_check.sql` (new): read-only; reports which of the four parts are applied (`before`, `partial`, `applied`) and that the objects the batch must not touch are still present.
- `H002_tests.sql` (new): tests that run only in a disposable database, in one transaction ending in `ROLLBACK`. The guard is a fail-closed **allowlist**: the tests run only when the session carries an explicit setting (`h002.sandbox=yes`, for example through `PGOPTIONS`); otherwise they abort with `REFUSING TO RUN` before doing anything. The production procedure never sets it, and the runbook says so. The file names no database. It builds a minimal stand-in structure when the hotel tables are absent.
- `H002_RUNBOOK.md` (new): the manual procedure for the owner (whole-database backup, restore listing, restore in a throwaway container with the container command written out literally, state check, rehearsal, apply, state check, post-checks, what to watch for a day, rollback, what not to do). Placeholders only. The database post-checks never leave a write: they run inside one block that ends in `ROLLBACK` (an insert that omits the company would land in the default tenant, which is why it is rolled back; the row uses an explicit negative id so no sequence value is consumed), there is no cleanup statement, and the owner confirms that row counts and a row fingerprint are identical before and after.
- `README.md` (existing file of the folder, 5 lines added): the five new files in its table.

### Database
- **Migrations / tables / columns / functions / triggers: applied in production by the owner on 2026-11-28 (section 9).** The batch adds: 5 `NOT NULL` flags, 5 indexes, 7 foreign keys and 3 unique constraints (20 object changes). It does **not** drop any object, remove any default, or modify any row.
- Left untouched on purpose: the `DEFAULT` of `id_company`; the three global unique constraints; the existing foreign key and index of the maintenance tickets table; `hotel_reviews`; every stored function; composite foreign keys (a later batch).

### n8n workflows, MCP tools, gateway, frontend, infra/config
**None changed.** No workflow, MCP tool, gateway (v5 or v6), frontend file, build configuration, environment file, service worker or manifest was touched. Left untouched on purpose: the public booking engine (its guest upsert keeps `ON CONFLICT (email)`, which keeps working because the global constraint stays), the scheduled cleaner of expired pending bookings, the v5 CRUD engine, the dashboard.

## 3. Business rules decided

Decided by the owner (Gate 1 approval for batch 1 only, 2026-11-28):
- Strict fail-closed isolation by company is the goal; production data is never deleted or reassigned by these steps; a company is only ever deactivated, never deleted.
- Batch 1 is additive and affects no existing valid write; writes with a `NULL` or non-existent `id_company` start failing, which is intended. Later batches (each a separate change with its own runbook): batch 2 = a workflow change to `ON CONFLICT (id_company, email)`, then dropping the global unique constraints, then removing the `DEFAULT` separately with a day of observation between steps; batch 3 = a log-only check of the company header against the one in the session, composite foreign keys, the decision about `hotel_reviews`, the decision about `create_prereservation`, notes for v6.
- The scheduled cleaner of expired pending bookings is global by design; a per-tenant policy is a later decision.

Open questions (unresolved): what to do with the one existing cross-company reference reported by the preflight (not touched; tracked privately); the future status of a pending pre-reservation; whether reviews are public; whether to change the cascade rule of the membership table.

## 4. How to test (throwaway database only; never against real hotel data)

Run: `PGOPTIONS='-c h002.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H002_tests.sql` in a disposable PostgreSQL (the hotel tables are optional: the file builds a minimal stand-in). Without the setting it refuses (checked, including against a database shaped like a real one: hotel tables with more than a hundred bookings). Result in this session: all tests passed (a) in an empty throwaway database and (b) in a prepared sandbox, including against a database where the batch was already applied. The demo configuration is not involved (no application code changed).

Cases covered (all passed): guard refuses the production database name; dry run changes nothing; rehearsal runs the full path and leaves nothing behind; apply and rehearse together abort; each precondition aborts with the right message and changes nothing (`NULL` id, orphan id, per-company duplicate, missing global constraint, same-name object with another definition, a second foreign key under another name); a foreign key left `NOT VALID` by an interrupted run is validated and the batch completes; after apply the data fingerprint, global constraints, existing indexes, the tickets foreign key and the defaults are unchanged; an insert with `NULL` `id_company` fails on the five tables; an insert with a non-existent company fails on each of the seven foreign keys; a company with rows in any of the seven tables can be neither deleted nor renumbered; with the global constraints in place a duplicate across companies still fails on the global constraint (uniqueness behaves as before) and `ON CONFLICT (email)` still works; with the global constraints dropped inside a savepoint (simulating a later batch) the same room number, e-mail and document id can exist in two companies, twice inside one company fails on the new constraint, `NULL` e-mails and document ids do not collide, and `ON CONFLICT (id_company, email)` acts only inside its company; a second apply changes nothing (same object ids); rollback restores the structure exactly (same object ids, nullability restored) without removing a row; a second rollback is a no-op; the batch applies again after a rollback; the rollback refuses to run when a global constraint is missing and refuses to drop a same-named object with another definition.

Message fix: applying on an already-applied database now ends the transaction without a commit and prints `H002: already applied, nothing changed` (and the rollback prints `H002 rollback: nothing to roll back, nothing changed`).

Also run in the sandbox container (outputs reviewed in the session): state check in each state (before, applied, rolled back, partial), dry run, rehearsal ending in `ROLLBACK`, apply (`COMMITTED`), idempotent re-apply, rollback dry run, rollback rehearsal, rollback apply, rollback with nothing to do, apply from a partial state, a busy table (the apply gave up after about 5 s with a lock timeout and changed nothing). A mutation check (foreign keys created with a cascade rule) was caught by the script's own post-condition.

Cases from the standard list that are **not applicable** to this change: quotes/commas/`"null"` text in application values, leading zeros of room numbers (the tests use plain markers only), `data:[{}]`, HTTP 200 with `error:true`, numerics as strings, dates around midnight in America/Mexico_City, ADMIN vs non-ADMIN menu visibility (no application layer involved). Cross-tenant attempts are covered only at the database level (foreign keys, uniqueness); at the gateway or UI level: not verified.

## 5. Rollback

`H002_rollback.sql` (dry run by default, `rehearse`, `apply`), tested in the throwaway container: it drops exactly the objects the batch created, restores nullability, never touches a row, and is idempotent. If a later batch already dropped a global unique constraint, the rollback refuses to run: roll that batch back first. If a workflow already uses `ON CONFLICT (id_company, email)`, that workflow must be rolled back before this script (not detectable in the database). The real rollback has not been run on any live system. In the repository, the change is reverted by reverting the pull request.

## 6. Known gaps and risks

- *(Superseded, see section 9: the batch has been applied by the owner.)* Behaviour under production traffic over a full day is not verified yet (the day of watching is pending); only a simulated concurrent lock was tried by this session.
- The runbook was executed as written (the helper function, the backup commands, the throwaway-container commands and the post-check blocks all taken from the runbook text, the `.sql` files sent over standard input) in a fresh throwaway PostgreSQL 15.4 container, against a prepared sandbox and against a restored dump of it. The restore needed no `--no-owner`; with a role that exists only in the source (a read-only role with grants), `pg_restore` prints `role ... does not exist` messages for the grants, harmless in the copy, and `--no-privileges` silences them (both variants were run). The only substitution was filling the placeholders of the runbook with the sandbox container, user and database names; the runbook contains no remote-access wrapper. It was **not** executed on any server, and the post-checks that need the application (using the dashboard, a test booking, reading the workflow error log) were not run: not verified.
- Batch 1 does not stop a row of one company from pointing to a room or guest of another company: the foreign keys check only that the company exists. Composite foreign keys are a later batch and need a decision about the existing cross-company reference first.
- Pending later work: the workflow change and the removal of the global constraints and of the default (batch 2), the items of batch 3, and the decisions listed in section 3. Each needs its own change and runbook.
- Follow-up (not done here, H001 files were deliberately not touched): apply the same allowlist guard to `H001_tests.sql`, whose guard is a denylist that names a real database.
- The creation of the indexes and the foreign keys takes short locks on the hotel tables and on the companies table, which other products also use: the runbook asks for a low-traffic window; `lock_timeout` makes the apply fail safe without changes (checked with a simulated busy table, on the final files).
- A security-related analysis behind this plan is tracked privately.

## 7. Objects in the live system but not in the repo

Known: the hotel tables themselves, their constraints and indexes, and a database function used for pre-reservations exist only in the live database (the repo has no `CREATE TABLE` for them). This batch assumes the structure that the owner's read-only checks reported (constraint and index names and definitions); the script verifies those names and definitions inside the transaction and aborts if they differ. The workflows that write to the hotel tables were listed by the owner from the live system; this session did not read the live system, so that list is "reported, not verified". How checked: reading the repo and the private notes only.

## 8. Mismatches with ARCHITECTURE.md, CLAUDE.md and schema docs

- Dashboard `ARCHITECTURE.md` and `CLAUDE.md` (read in full earlier in the session): no contradiction. They already say that the hotel gateway gives no per-company isolation guarantee and that database row-level security must not be assumed.
- Root `CLAUDE.md` says the guest e-mail uniqueness is global: still true after batch 1; it becomes stale after batch 2 (list only).
- No schema document for the hotel tables exists in the repo (inferred from the absence of table definitions found by the earlier readiness work; not re-searched in full this session).
- README and CHANGELOG of the dashboard: nothing became incorrect, so they were not changed (the `proposals` README, a folder-level file, was extended).

## Policy check (visual MVP and project rules)

- No application, UI, mock, service worker or manifest file changed (in the original session `git status` showed only new files and the one README in the `proposals` folder); money, IVA, ISH and CFDI logic untouched. A production-build parity run was not needed and was not run (no source under `src/` changed).
- SQL is proposal-only and runs only by hand after approval; it contains no value from a request or from a model (fixed names, no interpolation of external input); the dynamic names are built with identifier quoting. Not tested with the real n8n node (no workflow involved).
- Tenant and user identity: not handled by these files.

## 9. Applied (by the owner, 2026-11-28)

Everything in this section is **owner-reported**: this session did not see production, and the public files carry placeholders only (no real container, database, user, image or company names). The details with real names are in the owner's private notes.

- **Merged into `develop` through pull request #1190 (squash commit `fba9a326`)** and **applied in production on 2026-11-28 by the owner, following the runbook** (backup, restore test, state check, dry run, rehearsal, apply, state check, post-checks). The four SQL files were not changed by the application.
- **Dry run on a restored copy first, then production:** the rehearsal, the apply and the state check in production matched the dry run on the restored copy exactly: 20 object changes; state applied (not-null 5/5, indexes 5/5, foreign keys 7/7 with none not valid, per-company unique 3/3); global unique constraints 3/3; tickets foreign key 1/1; defaults 7/7.
- **Row fingerprint** of the eight hotel tables: identical before the apply, after the apply and after the post-checks. The post-checks ended in `ROLLBACK`; the second session saw 0 rows.
- **The restored copy matched production row counts.** The full cycle (dry run, rehearsal, apply, post-checks, rollback, second rollback) was run on the restored copy first.
- **Error baseline** of the hotel writers: zero in the last 24 hours at apply time (the runbook asks for the 14-day view as well; the 24-hour figure is what was reported).

**Runbook corrections made after the application, to match what was actually run** (documentation only):
1. The post-check room numbers are short (`H2PC-A`, `H2PC-B`): the real column is `varchar(10)`, so the earlier values failed with `value too long`.
2. The throwaway container runs the exact image of the production container (read with `docker inspect`), not a generic image tag: the production image may carry extensions that the stock image lacks.
3. `pg_restore` uses `--no-privileges` (grants to a role that exists only in production) and the runbook says the restore must print exit 0.
4. Section 6 must also be run on the restored copy first, after the apply on the copy; a failure there is a runbook fix, not a production problem.
5. `run_h002` and `counts_h002` take their target from `$CONT` and print `>>> TARGET=...` on every call, so the same commands run on the copy and on production.
6. The status line of the runbook and the proposals README now say it was applied.

**Not verified:** the **day of watching** (the two messages `null value in column "id_company"` and `violates foreign key constraint` in the error log of the hotel writers over a full day, including a check-in and a check-out period): the result is not known yet. Application-level checks (using the dashboard, a test booking through the public form) were not reported: not verified. The header comments of the four SQL files still say "not applied anywhere" because the files were deliberately left unchanged (hash-checked) after the application.

**Still pending (later batches, each its own change with its own runbook):** batch 2 (the workflow change to `ON CONFLICT (id_company, email)`, then dropping the global unique constraints, then removing the `DEFAULT` separately with a day of watching between); the decisions of batch 3 listed in section 3; applying the same allowlist guard to `H001_tests.sql`.

