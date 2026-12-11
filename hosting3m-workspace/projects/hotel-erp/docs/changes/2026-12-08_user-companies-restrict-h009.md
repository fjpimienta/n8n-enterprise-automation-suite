# Change record: `user_companies` foreign keys prepared for `ON DELETE RESTRICT` (H009)

Date: 2026-12-08. Database proposal files and documentation; **applied in production the same day (section 9)**.

## 1. Goal and context

Batch 3, item 6 of `2026-11-29_hardening-batch3-plan.md`: both foreign keys of `public.user_companies` (to `users(email)` and to `companys(id_company)`) are `ON DELETE CASCADE`, so deleting a user or a company would silently remove memberships. H009 prepares the switch to `ON DELETE RESTRICT`. The live cattle ERP uses the table, so the change has its own runbook and its own day.

## 2. What changed

Status of every item when the files were written: file only (no production database, VPS or n8n instance was touched by the assistant). Application status: section 9.

- `database/proposals/H009_user_companies_fk_restrict.sql` (new): one phase, one transaction, one `ALTER TABLE` that drops and re-adds both keys with `ON DELETE RESTRICT`. Modes: dry run (default), `rehearse=true` (ends in `ROLLBACK`), `apply=true`, `selftest=true` (always `ROLLBACK`, meant to run after the apply). Names, `ON UPDATE`, `MATCH` and deferrability are read from the catalog. Preconditions are re-checked inside the transaction, fail-closed. A backup table of the two definitions and an md5 fingerprint of the three tables are used.
- `database/proposals/H009_rollback.sql` (new): the exact inverse, from the backup table.
- `database/proposals/H009_state_check.sql` (new): read-only state (`before`, `applied`, `unexpected`) and fingerprint.
- `database/proposals/H009_RUNBOOK.md` (new): procedure, clock rule, rollback, reviewed delete scripts and the residual-risk note.
- `database/proposals/README.md` (changed): four H009 rows.
- `docs/changes/2026-11-29_hardening-batch3-plan.md` (changed): status of item 6.
- `docs/changes/2026-12-08_user-companies-restrict-h009.md` (new): this record.

DB changes: none applied. Workflows, MCP tools, frontend, infrastructure and configuration: none. Left untouched on purpose: every migration, workflow export, test script and the other `CASCADE` keys.

## 3. Business rules decided

- Memberships are never deleted by the application; they are deactivated (migration 073). The database should refuse a delete that would remove them (owner, 2026-12).
- Only the two keys of `user_companies` change. The other `CASCADE` keys that start at `companys` (including the one from `users.tenant_id`) are a known residual risk, out of scope here.
- Open: the date of the apply; the review of the other `CASCADE` keys.

## 4. How to test

Throwaway database or restored copy only; never the production data. The H009 files were exercised on a throwaway local PostgreSQL 16 with a fictional schema of the same shape (30 memberships, 15 users, 5 companies, a serial `id` on `users`):
- dry run and rehearsal leave the keys as `CASCADE` and create no backup table; `apply=true` plus `rehearse=true` aborts; `selftest` before the apply aborts;
- apply: both keys `RESTRICT`, validated, fingerprint unchanged; apply again: `already applied`;
- selftest: deleting the user with a membership and the company with a membership both fail with `23503` on the right key; deleting the membership first lets both be deleted; nothing persists (the `users` serial advanced by 1, since sequences are not rolled back);
- rollback: dry run, apply, second run (`already rolled back`), re-apply with the existing backup;
- aborts: one key `CASCADE` and one `RESTRICT`; a trigger on `companys`; the fictional id already present; a third foreign key; a key that is not validated.

Not applicable here: dates around midnight, quoting and comma cases, `data:[{}]`, `error:true` responses, ADMIN against non-ADMIN menus, and demo-configuration checks (no frontend, no gateway change). Cross-tenant attempts: not applicable.

## 5. Rollback

`H009_rollback.sql` (section 5 of the runbook). Before an apply, nothing needs reverting (files only).

## 6. Known gaps and risks

- Not run on the production image; the restored-copy rehearsal in the runbook covers it.
- Whether the production tables own sequences, and the live definitions, are read by the scripts from the catalog and not verified here.
- Three cleanup scripts delete companies or users without naming `user_companies` (see the runbook, section 6); not run.
- The other `CASCADE` keys to `companys` remain (runbook, section 1).

## 7. Objects in the live database but not in the repository

The two keys of `user_companies` (and the table definition itself) have no migration in the repository. They are read from the catalog at run time; no name is hard-coded. Checked by searching the repository for definitions of the table (none found).

## 8. Mismatches with `ARCHITECTURE.md`, `CLAUDE.md` and the schema docs

None found for this change (those documents do not describe these keys). The batch 3 plan row for item 6 was updated.

## 9. Applied

H009 was applied in production on 2026-12-08 at about 14:48 (Mexico City time) and verified (owner-reported). Facts:

- Rehearsal and apply ran on the production PostgreSQL 15.4, in this order: state check, dry run, rehearsal, apply, state check, selftest.
- Before the apply: 30 memberships, 0 orphans, 0 non-internal triggers on the three tables.
- After the apply: both keys are `ON DELETE RESTRICT` and validated; the fingerprint of `user_companies`, `users` and `companys` is unchanged; the backup table holds the 2 recorded definitions.
- Selftest T1 to T4 passed and consumed 0 sequence positions.
- After the apply: 0 database log lines naming the two keys, and 0 SQLSTATE 23503 lines in the n8n log.
- **No rehearsal on a restored copy was done, on purpose:** the table has 30 rows, the lock is held for milliseconds, and the script re-checks every precondition and ends the rehearsal in `ROLLBACK`. The runbook's prerequisite 2 (restored copy) was therefore not followed; this is a decision, not an omission.
- Still open, as a separate change: `users_tenant_id_fkey` and the other `CASCADE` keys that start at `companys` (runbook, section 1). The three cleanup scripts of runbook section 6 were not run.
- The backup table is kept. Rollback remains `H009_rollback.sql`.
