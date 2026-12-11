> ✅ **H009 was applied in production on 2026-12-08 and verified; the steps of this runbook were completed. Merging to `main` is allowed.**
> This change has no frontend and no n8n workflow change, so the automatic deployment of `main` has nothing to deploy for it.

# H009 runbook: `user_companies` foreign keys from `ON DELETE CASCADE` to `ON DELETE RESTRICT`

Status: **applied in production on 2026-12-08** (see `docs/changes/2026-12-08_user-companies-restrict-h009.md`). Files: `H009_user_companies_fk_restrict.sql`, `H009_rollback.sql`, `H009_state_check.sql`.

## 1. Purpose, scope and expected effect

`public.user_companies` has two foreign keys, `user_companies_email_fkey` (`email` -> `users(email)`) and `user_companies_id_company_fkey` (`id_company` -> `companys(id_company)`), both `ON DELETE CASCADE` (owner's read-only check on production, 2026-12). Deleting a user or a company therefore removed its memberships without a word. H009 switches both to `ON DELETE RESTRICT`, in **one** transaction and **one** `ALTER TABLE` statement (both constraints dropped and added again, validated in the same statement): there is no instant without the keys and no instant in which a delete can cascade through a half-changed table. `ON UPDATE NO ACTION`, `MATCH SIMPLE`, not deferrable and the constraint names are read from the catalog and kept.

- **Effect for writers (intended):** deleting a user that still has a membership, or a company that still has one, fails with SQLSTATE `23503` and the name of the key. A user or a company without memberships can still be deleted.
- **The application is not affected:** memberships are deactivated by the `sp_access_*` procedures (migration 073) and the gateways soft-delete; no workflow, procedure or screen of the repository deletes a user, a company or a membership. The only physical deletes of these tables are in test and cleanup scripts (section 6).
- **If the database ever rejects such a delete (error 23503), the gateway answers HTTP 200 with `error:true`** (suite rule): inspect the payload, not the status.
- Nothing else changes: no row, column, index or other constraint.

| Step | Statement | Lock |
|---|---|---|
| apply | `ALTER TABLE user_companies DROP CONSTRAINT ..., DROP CONSTRAINT ..., ADD CONSTRAINT ... ON DELETE RESTRICT, ADD CONSTRAINT ... ON DELETE RESTRICT` | `ACCESS EXCLUSIVE` on `user_companies` (read at every login), `SHARE ROW EXCLUSIVE` on `users` and `companys` (their writes wait; plain reads continue). Held for milliseconds on a table of about thirty rows; `lock_timeout` is 5 s, `statement_timeout` 30 s. |

### Known residual risk (out of scope, not changed here)

H009 changes **only** the two keys of `user_companies`. Other `ON DELETE CASCADE` keys that start at `companys` remain, and deleting a company **without memberships** would still cascade through them:
- `users_tenant_id_fkey` (`users.tenant_id` -> `companys`) cascades from companies to users (owner-confirmed);
- thirteen agro-erp tables with `CASCADE` to `companys(id_company)` (migrations 011, 012, 013 (two), 014, 015, 024, 030 (two), 031, 032, 050, 115) and `agriculture_telemetry`, which keeps `CASCADE` by design.

A company is only deactivated by rule; a physical delete of one needs its own review. Changing those rules is a separate change, because the live cattle ERP uses them.

## 2. Prerequisites (the owner confirms each one)

1. The read-only checks (owner, 2026-12) are still true when the apply day comes: exactly 2 foreign keys on `user_companies`, both `CASCADE` / `ON UPDATE NO ACTION` / `MATCH SIMPLE` / not deferrable / validated; 0 orphans in both directions; 0 non internal triggers on `users`, `companys` and `user_companies`. The script re-checks all of it and aborts otherwise.
2. A restored copy on the exact production image is ready (as in `H004_RUNBOOK.md`, section 4): run the whole sequence of section 3 on the copy first, with `CONT` set to the copy.
3. A recent database backup exists, and the definitions of the constraints of the three tables are saved privately (outside the repository) before the apply: `pg_get_constraintdef` of every constraint of `user_companies`, `users` and `companys`. (The script also keeps the two definitions in `public.h009_user_companies_fk_backup`, which holds no row of any table.)
4. No operator is deleting users or companies at that moment (nobody should be).
5. **Clock rule:** apply away from the minutes :00, :15, :30 and :45 (the scheduled pre-reservation cleaner runs then) **and** more than one minute away from any minute that is a multiple of 5 (the order runner). Pick a minute such as :07 or :13, and avoid the minute before and after any multiple of 5.

## 3. Steps (each needs the owner's go-ahead; on the copy first, then production)

```bash
CONT=<DB_CONTAINER>   # production. On the restored copy: the throwaway container
run() { docker exec -i "$CONT" psql -X -v ON_ERROR_STOP=1 -U <DB_USER> -d <DB_NAME> "$@" -f - ; }
```

1. State check: `run -v expect=before < H009_state_check.sql`. Save the output (the fingerprint block is compared at every step).
2. Dry run: `run < H009_user_companies_fk_restrict.sql`. Expect `every precondition holds`, the statement it would run and `DRY RUN: rolled back, nothing changed`. It takes no lock and creates nothing.
3. Rehearsal: `run -v rehearse=true < H009_user_companies_fk_restrict.sql`. It takes the locks, creates the backup table, runs the `ALTER` and the checks, then ends in `ROLLBACK` (after it, `H009_state_check.sql` still says `before` and `backup_rows=-1`).
4. Apply: `run -v apply=true < H009_user_companies_fk_restrict.sql`. Expect `*** H009 COMMITTED ***`.
5. State check: `run -v expect=applied < H009_state_check.sql`; the fingerprint equals the one of step 1 and `backup_rows=2`.
6. Selftest: `run -v selftest=true < H009_user_companies_fk_restrict.sql`. It creates a fictional company, user and membership inside the transaction (it aborts if that id or e-mail exists), proves T1 to T4 and always ends in `ROLLBACK`. Expect `selftest PASSED (T1-T4)` and `SELFTEST: ran and was rolled back`.
   - **Sequence note:** if a column of `users`, `companys` or `user_companies` owns a sequence, the selftest consumes one value of it that a rollback does not give back (a harmless gap in an id). The script prints how many positions it used. This was measured on a throwaway database with a `serial` id on `users` (1 position per run); whether the production tables own any sequence is **not verified** (the live definitions are not in the repository).
7. Apply again: it must say `already applied`. State check once more with `-v expect=applied`.
8. Normal use of the applications with the test tenants: log in, switch company, list members; deactivate and reactivate a membership through the access screen. Nothing may change.

Any `ABORT` line means nothing was changed: read it before doing anything else.

## 4. Verification (read-only)

- `H009_state_check.sql` at each step (state, counts, orphans and fingerprint).
- Database log lines containing `user_companies_email_fkey` or `user_companies_id_company_fkey` since the apply: count only, never paste the lines. A line would mean something tried to delete a user or a company that still has a membership.

## 5. Rollback

1. Dry run: `run < H009_rollback.sql` (expect `ROLLBACK DRY RUN: nothing changed`).
2. Restore: `run -v apply=true < H009_rollback.sql` (expect `*** H009 ROLLBACK COMMITTED ***`). It recreates `ON DELETE CASCADE` from `public.h009_user_companies_fk_backup` in the same atomic form, checks that both keys equal the recorded definitions and that no row changed. It aborts if the backup table does not exist.
3. `run -v expect=rolled_back < H009_state_check.sql`; the fingerprint is still the same. A second rollback says `already rolled back`.

The backup table is kept after a rollback (a later apply checks it against the keys it finds). Drop it by hand only if H009 is abandoned for good.

## 6. Scripts that delete these tables (reviewed, none relies on `CASCADE`; none was run for this change)

Test and cleanup scripts delete memberships before users and companies (`083_tests.sql`, `099_concurrency_check.sh`, `115_concurrency_check.sh`, the local fixture cleanup, `H002_tests.sql`). Three delete companies or users without naming `user_companies` (`098_concurrency_check.sh`, `H005_tests.sql`, `108_gateway_cleanup.sql`); they create no memberships for those rows, but this was **not verified by running them**. After H009, a script like that would stop with `23503` instead of removing memberships silently, which is the intent. Run each affected script once on the restored copy before relying on it again.

## 7. Not verified here

- The live definitions (the repository has none for these keys): the script reads them from the catalog and aborts on any difference from the expected shape.
- Whether the production tables own sequences, and the exact production image and version (the restored-copy rehearsal covers both).
- That no job outside the repository (a cron job, a report tool or a manual script) deletes users, companies or memberships.
- The scripts were exercised only on a throwaway local PostgreSQL 16 with a fictional schema of the same shape (see `docs/changes/2026-12-08_user-companies-restrict-h009.md`), never on the production image.
