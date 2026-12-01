# Change record: H007 proposal, cleanup of two owner test rows (one booking and its guest) in the real hotel tenant

Date: 2026-11-29. Branch: `chore/h007-remove-owner-test-rows` (local; not committed, not pushed, no PR). Proposal files and documents only; nothing was applied anywhere.

## 1. Goal and context

Two rows created by the owner as tests exist in the real hotel tenant: one booking and the guest it references. The owner wants them removed in a way that cannot touch any other row, with a verified way back. This session wrote the H007 proposal files, their tests and the runbook, following the method of H004 to H006. No row value, id, name, note or fingerprint is in the repository: all of them are psql variables or environment variables supplied by the owner.

## 2. What changed

Status of every item: **file only, not applied** (nothing was run against LOCAL, DEV or PRODUCTION; the files were exercised only in throwaway PostgreSQL 15.4 containers with synthetic data).

All files are in `hosting3m-workspace/projects/dashboard/database/proposals/` unless stated:
- `H007_remove_owner_test_rows.sql` (new): the cleanup. Ten required variables (the two ids, the tenant, the expected guest name and notes, the expected booking status, total and notes prefix, and one row fingerprint per row) and two required environment variables (the paths of the private backup files). Dry run by default (it takes no table lock, so its checks are a snapshot), `rehearse=true` ends in `ROLLBACK`, `apply=true` commits; one transaction with `lock_timeout` 5 s and `statement_timeout` 30 s. Preconditions re-read inside the transaction, fail-closed: both rows exist with that id **and** tenant and match every expected value and fingerprint; each private backup file equals the current row; no other booking references the guest (same company, and a read-only cross-company guard); no foreign key references `hotel_bookings`; no foreign key of another table references `hotel_guests`; no trigger or rule on either table; a tenant that does not match is not treated as "already applied"; a partial state aborts. Action: delete the booking, then the guest, each with a row count of exactly 1 or abort; never a cascade or a bulk delete. Before the end it compares a hash of all other rows and the counts per company: the only difference allowed is -1 booking and -1 guest in the tenant. Idempotent (a second apply is a no-op).
- `H007_rollback.sql` (new): re-inserts the two rows exactly, with their original ids (no sequence moves), from the private backup files, guest first then booking; refuses if a file is missing or empty, if either id exists, if the files do not match the ids and tenant given, or if a restored row does not match its fingerprint. Dry run, rehearsal and apply modes.
- `H007_state_check.sql` (new): read-only, `-v expect=before|applied|rolled_back`; looks only at the two ids.
- `H007_tests.sql` (new): throwaway database only (allowlist setting `h007.sandbox`, refuses a database that already has the tables); 59 checks.
- `H007_RUNBOOK.md` (new): the procedure with the mandatory production-safety box, the **order rule** (the cleanup must run after the next H004 vigilance block so that the baseline comparison stays valid), the private export commands, the fingerprints, the steps, the expected effect on the counts, the vigilance comparison with the new expected counts and the rollback.
- `README.md` (changed): H007 rows (status: proposal, not applied).
- `docs/changes/2026-11-29_h007-owner-test-rows.md` (new): this record.

DB changes (migrations, tables, columns, functions, triggers): **none applied**; H007, if later applied, deletes two rows. n8n workflows and MCP tools: **none**. Frontend, build configurations, environment files, PWA files: **none**.
Left untouched on purpose: every H001 to H006 file, all workflows, the dashboard application, any row other than the two.

## 3. Business rules decided (owner, 2026-11-29)

- Exactly one booking and the guest it references are removed; no other row, table or tenant.
- Every identifying value is supplied at run time by the owner and kept outside the repository; the repository contains no row value.
- The owner's private export of the two rows is the only way back and must exist before the apply.
- The cleanup runs after the next H004 vigilance block (order rule).
- Open questions: the day to run it (after the H004 vigilance block and the batch 2 closure); whether the backup files should stay on the owner's machine or on the VPS (outside the repository in both cases).

## 4. How to test (throwaway database only; never against real hotel data)

Run in throwaway local PostgreSQL 15.4 containers (loopback, no volumes, removed afterwards). **The local image is not the production image, so these results are development evidence only.**

- `H007_tests.sql` (59 checks, all `PASS`): the sandbox guard; state check `before`; dry run (nothing changes); rehearsal (rows gone inside the transaction, back after `ROLLBACK`); apply together with rehearse aborts; wrong tenant, wrong guest name, wrong guest notes, wrong status, wrong total, wrong notes prefix, a booking that does not reference the expected guest, a wrong booking fingerprint, a wrong guest fingerprint, a missing variable and an empty variable all abort and leave both rows in place; a second booking of the same company, a booking of another company, a foreign key added to `hotel_bookings`, a foreign key of another table on `hotel_guests`, and a trigger all abort; a backup file that is not the current row and a missing backup file abort; a partial state aborts and is reported `partial`; an id under another tenant is reported `unexpected`; the happy path deletes both rows, the tenant counts go down by exactly one each, all other tenants and every other row are identical, no sequence moves, state `applied`; a second apply is a no-op; the rollback aborts with a missing file, with ids that differ from the backup and with a wrong fingerprint (leaving nothing behind), restores both rows byte-identical (same fingerprints, the original ids, no sequence moved, every row of both tables identical to the start), a second rollback is a no-op, a partial state aborts; apply then rollback ends identical to the start.
- **Per-mode runs of the non-embedded scripts** in a committed throwaway database (synthetic data): a missing variable aborts with exit code 3; the dry run, the rehearsal and the apply print their end lines and the counts go 21 to 20 only after the apply; apply together with rehearse is refused; a second apply says "already applied"; the state check reports `before`, `applied`, and `rolled_back` as expected; the rollback with a missing file aborts, its dry run, rehearsal and apply work (counts back to 21 and 21, both fingerprints equal the originals), and a second rollback is a no-op.
- Standard cases **not applicable** (DDL-free data cleanup with no application input): values with quotes and commas are covered by synthetic notes in the tests; leading zeros, `data:[{}]`, HTTP 200 with `error:true`, numerics as strings, dates around midnight, role-based menu visibility are not applicable. Cross-tenant attempts: tested at database level (wrong tenant, other-tenant references); **not verified against the live gateway** (no live system was touched).
- **Not verified:** the live column names (`status`, `total_amount`, `notes` of the booking; `full_name`, `notes` of the guest), the live foreign keys and triggers, the exact production image, and the behaviour on the real rows.

## 5. Rollback

`H007_rollback.sql` from the private export (dry run, rehearsal, `apply=true`), then `H007_state_check.sql -v expect=rolled_back`. Repository: revert the pull request. Order of rollbacks: H007 first, then H005, H004, H003, H002.

## 6. Known gaps and risks, pending work

- The cleanup depends on the private export; if the export is lost before the apply, the script refuses to run. After the apply, the export and the full backup are the only way back.
- The scripts assume the column names above; they abort if a column is missing.
- Deleting the rows changes the counts per company: the vigilance comparison of H004 must be run first, and the new baseline recorded afterwards.
- Pending: the owner chooses the day, produces the private export and the fingerprints, and follows the runbook; the vigilance block of H004 and the batch 2 closure come first.
- Pending pull request: this one (database proposal files and documents only).

## 7. Objects in the live system but not in the repo

The two rows, the live column definitions of `hotel_bookings` and `hotel_guests` (the repository has no table definition), and any trigger or rule on them (none is known; the script aborts if one exists). Checked in this session: repository only plus the owner's description.

## 8. Mismatches with ARCHITECTURE.md, CLAUDE.md and schema docs (list only)

- No statement in `ARCHITECTURE.md` or the dashboard `CLAUDE.md` describes this cleanup; none is contradicted.
- A full read of every schema document was **not done**.

## Applied (by the owner, 2026-11-30)

Owner-reported; this session did not touch any live system.

- **Applied** in production: dry run, rehearsal, apply; the state check reported `applied`. The two owner test rows (one booking and the guest it references) of the real hotel tenant were deleted, the booking first. The tenant counts of both tables went down by exactly one each; every other number was equal to the previous baseline.
- **Post-check (read-only):** no `id_company` null errors in the database log and no n8n error executions since the apply. The only database error in the window was the first dry run, which aborted on purpose and changed nothing.
- **Lessons and deviations from the runbook:**
  1. No restored-copy rehearsal on the exact production image: only two test rows were deleted, and the guards were a full backup, a private export, and a transactional dry run and rehearsal. The rollback was tested only on synthetic tables.
  2. The first dry run aborted on purpose because the guest notes value had a trailing space; the guard compares the exact string. Read the exact values (length and hex) before passing them as variables.
  3. The scripts ran inside the database container, with the private JSON files copied into it and their paths passed with `docker exec -e`, because the database container publishes no port.
- **Files kept** (outside the repository): the full pre-apply backup and the private export of the two rows, until the owner decides and never before a full vigilance cycle.
- **Now verified by the successful run:** the live column names the script reads, and the absence of foreign keys, triggers and rules that would have made it abort. **Still not verified:** the real rollback was never exercised (only on synthetic tables), and the exact production image for a rehearsal.
- Pending: the vigilance of the following days and the new baseline for H005 (the counts after this cleanup).

## Policy check (visual MVP and project rules)

- No UI, mock, service worker, manifest, money, IVA/ISH or CFDI file changed (`git status` shows only files under `database/proposals/` and `docs/changes/`).
- The SQL takes every value from psql variables and environment variables; there is no string concatenation of values into SQL except `format()` with `%s` of integers that were validated against `^[0-9]+$` before use.
- Multi-tenant: every statement that selects or deletes a row carries `id_company`; the only reads by id alone are two documented read-only guards (a cross-company reference count and an "ids exist under another tenant" check) that never select a row for change.
- Production safety: nothing destructive against any live system; every script has a dry run, a rehearsal that ends in `ROLLBACK`, a mandatory private export and a rollback.
