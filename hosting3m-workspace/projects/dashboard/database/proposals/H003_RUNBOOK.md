# Runbook H003: drop the three global unique constraints (batch 2, step 2) and its sequencing with the workflow change (step 1)

> ✅ **APPLIED IN PRODUCTION BY THE OWNER ON 2026-11-29 (owner-reported; steps 1 and 2, see section 9 of `docs/changes/2026-11-29_id-company-batch2-prep.md`).** The text below is the procedure as prepared and followed; the day of watching is still open. Keep it for the rollback section and for later batches.
> The database part of this change (`H003_*.sql`) drops **only** the three global unique constraints that H002 left next to the per-company ones: `UNIQUE (room_number)` on rooms, `UNIQUE (email)` and `UNIQUE (doc_id)` on guests. It drops no other object, removes no default, and rewrites no row. **It must not be applied before the public booking engine uses `ON CONFLICT (id_company, email)` (step 1, section 8 and `workflows/08-public-booking-engine/v4/RUNBOOK_on-conflict-per-company.md`).** Merging the pull request deploys nothing (the `proposals` folder is not part of any build). Placeholders: `<DB_CONTAINER>`, `<DB_IMAGE>`, `<DB_NAME>`, `<DB_USER>`, `<BACKUP_DIR>`, `<FILE>`, `<THROWAWAY_CONTAINER>`, `<THROWAWAY_PASSWORD>`, `<LOOPBACK>`, `<FREE_PORT>`, `<TEST_COMPANY_A>`, `<QA_COMPANY>`, `<MAIN_COMPANY>`. Fill them in the shell, never in a file in the repository.

## 1. Purpose and scope

After H002 each company has its own uniqueness (`(id_company, room_number)`, `(id_company, email)`, `(id_company, doc_id)`), but the three **global** constraints still exist, so the same room number, e-mail or document id cannot be used by two companies, and the public booking engine, whose guest upsert uses `ON CONFLICT (email)`, attaches a booking of one company to a guest of another company when the e-mail already exists there. Batch 2 fixes this in two steps that are executed **back to back**:

| Step | What | Files |
|---|---|---|
| 1 | the guest upsert of the public booking engine uses `ON CONFLICT (id_company, email)` | `workflows/08-public-booking-engine/v4/v4_public_booking_engine.json` and its runbook |
| 2 | drop the three global unique constraints | `H003_drop_global_guest_room_uniques.sql`, `H003_rollback.sql`, `H003_state_check.sql`, `H003_tests.sql` |

**Not in this batch:** removing the `DEFAULT` of `id_company` (H004, separate, with its own day of watching), any other workflow, composite foreign keys.

**What changes for writers after step 2 (intended):** the same value can exist in two companies; a writer that still uses `ON CONFLICT (email)`, `ON CONFLICT (doc_id)` or `ON CONFLICT (room_number)` **stops working** (`there is no unique or exclusion constraint matching the ON CONFLICT specification`). The database cannot know whether such a writer exists. In the repo, the only one is the public booking engine; the legacy CRUD engines v3 and v4 also choose `doc_id` or `email` as conflict target for some inserts, and are fenced at the edge (reported by the owner) to the models customers and news_articles.

**Why the order matters:**
- Step 2 **before** step 1: every web booking fails (no arbiter for `ON CONFLICT (email)`), and the visitor sees "received" with an empty 200.
- Step 1 **without** step 2: it works, except when the e-mail already exists in another company: the global constraint then rejects the insert (`duplicate key value violates unique constraint "hotel_guests_email_unique"`), the booking is lost and the visitor sees "received" with an empty 200. That is why the steps are executed minutes apart, and why the owner records, before starting, how many guests outside the main company have a real e-mail (section 8).
- `H002_rollback.sql` **refuses to run** once a global constraint is gone (by design). Use `H003_rollback.sql` first.

## 2. Prerequisites (the owner confirms each one before starting)
1. **The day of watching of batch 1 is finished and clean** (no `null value in column "id_company"` and no `violates foreign key constraint` in the error log of the hotel writers).
2. **Phase 1 of the real-node test passed** on the inactive copy of the workflow (the mandatory test of the workflow runbook, part 1: every case that needs the global constraints still present, run in the test tenant before the sequence). Phase 2 (after step 2) is run in the sandbox beforehand and **in the test tenant at `T+12` of the sequence**, never earlier in production.
2b. **The QA tenant and the seed guest exist** (prerequisite "Create the QA tenant" in `workflows/08-public-booking-engine/v4/RUNBOOK_on-conflict-per-company.md`, part 1; that runbook lives in `workflows/08-public-booking-engine/v4/` on `develop` (merged as #1194) and is referred to by path; its text is not copied here). It is a NEW labelled tenant (`[TEST] QA Seed`, inactive, no rooms, no users) created once by the owner, plus one seed guest that case C9 needs, both tested first on a restored copy. **No existing tenant other than `<TEST_COMPANY_A>` may hold test data** (they belong to real clients).
2c. **ORDER RULE:** the workflow JSON is merged into `develop` **only on the day of the sequence, just before `T-30`**, and **no release of `develop` to `main` may happen before step 8 of the workflow runbook is verified live**. If a release is needed earlier for anything else, the JSON change must not be in `develop`.
3. **Nothing else depends on the global constraints.** Read-only check on the live instance (the result is a list of workflow and node names, no data):
   ```sql
   SELECT w.name, w.active, n->>'name' AS node
   FROM workflow_entity w, jsonb_array_elements(w.nodes::jsonb) n
   WHERE n->'parameters'->>'query' ~* 'on conflict *\((email|doc_id|room_number)\)'
      OR n->'parameters'->>'jsCode' ~* 'effectivePk|on conflict';
   ```
   Every active result must be understood: the legacy engines (v3, v4) must be unable to reach the hotel tables; CRUD-style engines that build `ON CONFLICT (<primary key>)` are not affected.
4. A quiet hour, outside check-in and check-out times, in a low-traffic window. The apply takes `ACCESS EXCLUSIVE` locks on `hotel_guests` and `hotel_rooms` for well under a second and `lock_timeout` of 5 seconds makes it fail safe: if a table is busy it gives up with `canceling statement due to lock timeout` and **changes nothing**; just retry later.
5. Baseline of the error log of the hotel writers (the public booking engine, the scheduled cleaner, the v5 CRUD engine): write the current counts down.

## 3. Passing the options

```bash
CONT=<DB_CONTAINER>   # production. For the steps on the restored copy set CONT=<THROWAWAY_CONTAINER> instead
run_h003() {   # usage: run_h003 <sql-file> [psql options such as -v rehearse=true or -v apply=true]
  f="$1"; shift
  echo ">>> TARGET=$CONT"
  docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 "$@" -f - < "$f"
}
```
Every call prints `>>> TARGET=...`, the container it is about to hit: set `CONT` to the copy for the steps on the copy and to production only for the real run (the same commands run on both). The default is a dry run. `-v rehearse=true` runs the whole path and ends in `ROLLBACK`. `-v apply=true` commits. The two cannot be combined (the script aborts).

## 4. Backup of the whole database (mandatory; take it right before the sequence of section 8)
1. `docker exec <DB_CONTAINER> pg_dump -U <DB_USER> -Fc <DB_NAME> > <BACKUP_DIR>/<DB_NAME>_preH003_$(date +%F_%H%M).dump` (a path outside the repository; the dump holds real data).
2. Check it is not empty and is readable: `ls -lh` on the file and `docker exec -i <DB_CONTAINER> pg_restore --list < <BACKUP_DIR>/<FILE>.dump | head`.
3. **Restore it once in a throwaway container**, to prove it is restorable. The container has its own name, is published on the loopback address only, has **no volumes** (a memory filesystem holds the data directory), is removed when it stops (`--rm`), and runs the **exact image of the production container**, which you read (read-only) with `docker inspect --format '{{.Config.Image}}' <DB_CONTAINER>` and use as `<DB_IMAGE>` (the production image may carry extensions that the stock image lacks). The database role of the container is the production role:

```bash
docker run -d --name <THROWAWAY_CONTAINER> --rm -p <LOOPBACK>:<FREE_PORT>:5432 --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=<DB_USER> -e POSTGRES_PASSWORD=<THROWAWAY_PASSWORD> -e POSTGRES_DB=<DB_NAME> <DB_IMAGE>
until docker exec <THROWAWAY_CONTAINER> pg_isready -h 127.0.0.1 -U <DB_USER> -d <DB_NAME>; do sleep 1; done
docker exec -i <THROWAWAY_CONTAINER> pg_restore --no-privileges -U <DB_USER> -d <DB_NAME> < <BACKUP_DIR>/<FILE>.dump; echo "pg_restore exit=$?"
docker exec <THROWAWAY_CONTAINER> psql -X -U <DB_USER> -d <DB_NAME> -Atc "select count(*) from hotel_rooms"
```

   The readiness check uses TCP (`-h 127.0.0.1`) because the image first starts a temporary server that listens only on the local socket. `--no-privileges` is there because the dump carries grants to a role that exists only in production; **the restore must print `pg_restore exit=0`**, otherwise stop and fix the throwaway container (never production). `<THROWAWAY_PASSWORD>` is any throwaway value for this loopback-only container. Compare a few row counts with production and **remove the container afterwards** (`docker stop <THROWAWAY_CONTAINER>`): it holds real data. Never touch any other container.
4. **Run the whole of section 6 (state check, dry run, rehearsal, apply, state check, post-checks, rollback, second rollback) on the restored copy first**, with `CONT` set to the copy. A failure there is a runbook fix, not a production problem. Do not run `H003_tests.sql` on it, and **never set the sandbox setting `h003.sandbox` on any session of this procedure**: the tests refuse to run without it (an allowlist) and it exists only for disposable sandboxes.
5. Never restore a dump over the production database as part of this procedure (see section 11).

## 5. How the checks work
- One transaction, `READ COMMITTED`, `lock_timeout = 5s`, `statement_timeout = 30s`. In rehearsal and apply the script takes `ACCESS EXCLUSIVE` on `hotel_guests` and `hotel_rooms` (one statement, fixed order) **before** reading any precondition.
- Preconditions (fail-closed, inside the transaction): the three per-company constraints exist exactly as H002 created them; every global constraint is either present with the expected definition or already absent; a constraint with a global name but another definition aborts; no foreign key depends on a global unique index.
- After the drop, still inside the transaction: the globals are gone, the per-company ones are unchanged, and a fingerprint (md5 over every row of `hotel_guests` and `hotel_rooms`) equals the one taken after the locks. If anything differs the script aborts and the transaction rolls back.
- Idempotent: if the three are already absent the script prints `H003: already applied, nothing changed` and ends the transaction without any change (no `COMMITTED` line).

## 6. H003 on its own (each step needs the owner's go-ahead; on the copy first, then production)
1. **State check:** `run_h003 H003_state_check.sql -v expect=before`. It must print `STATE OK: before` with `global_unique=3/3 per_company_unique=3/3`.
2. **Dry run:** `run_h003 H003_drop_global_guest_room_uniques.sql`. It must end with `H003 DRY RUN: rolled back, nothing changed` and `3 object change(s) would be made`. Any `ABORT:` line means a guard failed: stop and investigate; nothing was changed.
3. **Rehearsal:** `run_h003 H003_drop_global_guest_room_uniques.sql -v rehearse=true`. It ends in `ROLLBACK` (`REHEARSAL`) and prints that the row fingerprint is unchanged.
4. **Apply (MUTATES the database):** `run_h003 H003_drop_global_guest_room_uniques.sql -v apply=true`. The last lines must say `3 constraint(s) dropped; the fingerprint ... is unchanged` and `*** H003 COMMITTED ***`.
5. **State check:** `-v expect=applied` must print `STATE OK: applied` with `global_unique=0/3 per_company_unique=3/3 defaults=7/7`.
6. **Post-checks** (section 7).
7. **Rollback, on the copy:** `run_h003 H003_rollback.sql` (dry run), then `-v apply=true`, then `-v expect=rolled_back` on the state check; a second rollback prints `H003 rollback: the global constraints already exist, nothing changed`.

## 7. Post-checks (nothing may be left in the database)
Every check is either read-only or runs inside **one `BEGIN ... ROLLBACK` block that is never committed**. **Never replace the `ROLLBACK` with `COMMIT`**, and add no cleanup statement: nothing is written. `<TEST_COMPANY_A>` is the hotel test tenant and `<QA_COMPANY>` is the id of the new QA tenant of the workflow runbook (the block only reads it inside the rolled-back transaction: it needs no rooms or any row of its own); the rows use explicit negative ids and short `room_number` values (the column is `varchar(10)`).

1. **Before:** write down the row counts and the row fingerprint (read-only):

```bash
counts_h003() {   # read-only; takes its target from $CONT like run_h003
  echo ">>> TARGET=$CONT"
  docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT 'assets=' || (SELECT count(*) FROM hotel_assets) || ' bookings=' || (SELECT count(*) FROM hotel_bookings) || ' capital=' || (SELECT count(*) FROM hotel_capital_injections)
  || ' expenses=' || (SELECT count(*) FROM hotel_expenses) || ' guests=' || (SELECT count(*) FROM hotel_guests) || ' tickets=' || (SELECT count(*) FROM hotel_maintenance_tickets)
  || ' inspections=' || (SELECT count(*) FROM hotel_room_inspections) || ' rooms=' || (SELECT count(*) FROM hotel_rooms)
  || ' fingerprint=' || md5(concat_ws('#',
       (SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM hotel_assets x), (SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM hotel_bookings x),
       (SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM hotel_capital_injections x), (SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM hotel_expenses x),
       (SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM hotel_guests x), (SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM hotel_maintenance_tickets x),
       (SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM hotel_room_inspections x), (SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM hotel_rooms x)));
SQL
}
counts_h003
```

2. **Database checks, rolled back** (after the apply). They show that the same room number and e-mail can now exist in two companies, that a duplicate inside one company is still refused, and that the new conflict target resolves per company. **Paste and run this block as ONE block through standard input, exactly as shown, never line by line**: if the connection drops before the `ROLLBACK`, the server rolls the open transaction back by itself and nothing is kept.

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
SET LOCAL lock_timeout = '5s';
INSERT INTO hotel_rooms (id, room_number, type, price_night, id_company) VALUES (-999991, 'H3PC-A', 'X', 1, <TEST_COMPANY_A>), (-999992, 'H3PC-A', 'X', 1, <QA_COMPANY>);
INSERT INTO hotel_guests (id, full_name, email, id_company) VALUES (-999991, 'H3PC', 'h3pc@example.invalid', <TEST_COMPANY_A>), (-999992, 'H3PC', 'h3pc@example.invalid', <QA_COMPANY>);
DO $$ BEGIN
  BEGIN
    INSERT INTO hotel_rooms (id, room_number, type, price_night, id_company) VALUES (-999993, 'H3PC-A', 'X', 1, <TEST_COMPANY_A>);
    RAISE EXCEPTION 'FAIL: a duplicate room number inside one company was accepted';
  EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'OK: a duplicate inside one company is refused';
  END;
END $$;
INSERT INTO hotel_guests (id, full_name, email, id_company) VALUES (-999994, 'H3PC again', 'h3pc@example.invalid', <TEST_COMPANY_A>)
  ON CONFLICT (id_company, email) DO UPDATE SET email = hotel_guests.email RETURNING id, id_company, full_name;
SELECT count(*) AS guests_with_this_email_across_companies FROM hotel_guests WHERE email = 'h3pc@example.invalid';
ROLLBACK;
SQL
```

3. **Prove that nothing stayed.** From a second session, this must print `0`:

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -At -c "SELECT count(*) FROM hotel_rooms WHERE room_number LIKE 'H3PC-%'"
```

4. **After:** run `counts_h003` again. **The owner confirms that the row counts and the fingerprint equal the ones written down in step 1.** If they differ in any way, stop and report; do not clean up by hand.

## 8. STEPS 1 AND 2 AS ONE UNIT, WITH A CLOCK

The owner runs this sequence with the workflow runbook open (`workflows/08-public-booking-engine/v4/RUNBOOK_on-conflict-per-company.md`; it lives on `develop`, merged as #1194). **Order rule:** the workflow JSON is merged into `develop` only on the day of the sequence, just before `T-30`, and no release of `develop` to `main` may happen before workflow step 8 is verified live. Times are minutes from `T0`, the moment the workflow is published. Do not start unless every point of section 2 is confirmed. **Nothing is applied before the owner finishes the day of watching of batch 1.**

| When | Action | Check |
|---|---|---|
| The day before `T0`, **first part: on a restored copy** | Steps **(a)** and **(b)** of the prerequisite "Create the QA tenant" in `workflows/08-public-booking-engine/v4/RUNBOOK_on-conflict-per-company.md`, on the day of phase 1 of the real-node test, with **their own fresh backup and restore** (section 4, steps 1 to 3): (a) the guard, the tenant statement and the seed guest on the copy; (b) the read-only trigger check on `companys` on the copy (**any returned row: stop and ask**). **Production is not touched before (a) and (b) pass.** | Guard `0` then `1`; seed returned; trigger check `0 rows` |
| The day before `T0`, **second part: in production, right after** | Steps **(c)** and **(d)** of the same prerequisite: the guard and, only if the count is `0`, the tenant statement; then the seed guest with the returned id (`<QA_COMPANY>`). They run **BEFORE phase 1**, because case C9 needs the seed. The QA tenant and the seed guest are **never deleted** | Guard `1`; seed returned |
| The day before `T0`, **then** | The QA tenant and the seed guest already exist. **Phase 1 of the REAL-NODE TEST** on an inactive copy of the workflow, the engine always running as `<TEST_COMPANY_A>`: every case that needs the global constraints still present (C1 to C9; C9 must fail with the global constraint). **Phase 2 only in the sandbox, marked "not run in production"** | Phase-1 column of the case table filled in |
| `T-60` | Read-only counts: guests that exist **outside the main company** with a real (not `@example.invalid`) e-mail: `SELECT count(*) FROM hotel_guests WHERE id_company <> <MAIN_COMPANY> AND email IS NOT NULL AND email NOT LIKE '%@example.invalid';` Write the number down: those e-mails are the ones that would fail between step 1 and step 2 | Number recorded |
| `T-60` | **Backup** (section 4, steps 1 to 3) and **the whole of section 6 and section 7 on the restored copy**. On the restored copy also run, read-only, the two table descriptions of the block below, to confirm the columns that the post-check `INSERT`s of section 7 use. **A failure of those `INSERT`s on the copy is a runbook fix, not a production problem** (the sandbox schema used to write this runbook is not the real one). The restored copy also **re-verifies the seed only** (read-only: the guard returns `1` and the seed guest is present); this does **not** replace the earlier rehearsal, and nothing is created at `T-60`: the QA tenant and the seed guest are never deleted, so on the sequence day they already exist (guard count `1`: reuse the id) | `pg_restore exit=0`; copy cycle clean; columns confirmed |
| Just before `T-30` | **Merge the workflow JSON into `develop`** (CI green). Not earlier (ORDER RULE of section 2). | Merged; no release to `main` planned before workflow step 8 |
| `T-30` | Export the current live workflow JSON (workflow runbook, part 2, step 2) and compare it by hash with `main` | `No differences.` |
| `T-15` | **On production, H003 dry run and rehearsal** (section 6, steps 1 to 3), **before touching the workflow** | `DRY RUN` and `REHEARSAL` end lines; no `ABORT:` |
| `T-5` | Write down the row counts (`counts_h003`) and the number of errors in the log | Recorded |
| **`T0`** | **Step 1:** import the workflow, save, publish (workflow runbook, part 2, steps 5 to 7) | Published |
| `T+2` | **Verify step 1** (workflow runbook, part 2, steps 7 to 9): the md5 computed **from the downloaded workflow JSON** equals `e855db5f45873023613762d9955ff2e5`, and a request with an invalid e-mail answers a clean 400 and writes nothing | Hash equal; 400 clean JSON |
| `T+5` | **Step 2:** `run_h003 H003_drop_global_guest_room_uniques.sql -v apply=true` (section 6, step 4) | `*** H003 COMMITTED ***` |
| `T+6` | **State check** (`-v expect=applied`) | `STATE OK: applied` |
| `T+8` | **Post-checks** (section 7) on production | `0` from the second session; counts and fingerprint identical |
| `T+10` | Write down the time between `T0` and `T+5` | Minutes recorded |
| `T+12` | **Phase 2 of the REAL-NODE TEST** on the inactive copy (engine as `<TEST_COMPANY_A>`; cases C1 to C10 with their **phase-2** expectation, including C9 creating the test tenant's own guest and leaving the seeded guest untouched). **This is the real verification of the live behaviour after both steps.** | Phase-2 column of the case table filled in |

Read-only table descriptions for the `T-60` row (run on the restored copy, `CONT` set to the copy):

```bash
echo ">>> TARGET=$CONT"
docker exec "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -c '\d hotel_guests' -c '\d hotel_rooms'
```

**If step 1 fails its verification (`T+2`):** re-import the exported workflow JSON (the one exported at `T-30`), save, publish, and verify its hash. **Nothing else was changed**: H003 was not applied, the global constraints are intact, and the old statement keeps working. Stop and report.

**If step 2 fails (`T+5` to `T+8`):**
- If the apply printed `ABORT:` or `lock timeout`, nothing was changed: read the message, fix the cause or retry later. The new statement keeps working with the global constraints present, except for an e-mail that exists in another company (it fails with the global constraint until step 2 is applied).
- If the apply committed but something is wrong: run `H003_rollback.sql` (dry run first, then `-v apply=true`). It recreates the three global constraints only if no duplicate exists. **The new workflow statement keeps working after the rollback**, because the per-company constraint remains.
- If the rollback aborts with a duplicate message, **do not delete or merge anything**: the owner decides (the duplicate is the same value used by two companies, which is what step 2 allowed); the per-company constraints keep protecting each company meanwhile.

## 9. What to watch the next day, after both steps
Search the error log of the hotel writers, and compare with the baseline of `T-5`:
- `duplicate key value violates unique constraint "hotel_guests_email_unique"`: it must **disappear**. If it appears after `T+5`, step 2 is not applied (or was rolled back).
- `there is no unique or exclusion constraint matching the ON CONFLICT specification`, **in any workflow**: a writer still depends on a global constraint (the workflow change is not live, or an unknown writer). Do not roll back automatically: read which workflow and node sent it; the rollback script is available and safe once you decide.
- `hotel_guests_company_email_key`, `hotel_guests_company_doc_id_key`, `hotel_rooms_company_room_number_key` violations from the dashboard are normal errors of a user entering a duplicate inside one company.
- `null value in column "id_company"` or `violates foreign key constraint`: unrelated to this step, but still part of the watching of batch 1.
- Count of new web bookings (`notes LIKE 'Web Lead:%'`) against the baseline, and that every guest linked to a new web booking has the same company as the booking.
- The public form is not enabled yet: absence of web bookings is expected until it is.

## 10. Rollback of H003 (recreates only; never touches a row)
1. Dump again if hours have passed, then dry run: `run_h003 H003_rollback.sql`.
2. **MUTATES (database):** `run_h003 H003_rollback.sql -v apply=true`. It recreates the three global constraints **only if** a duplicate check inside the transaction returns zero for each; otherwise it aborts and changes nothing.
3. `-v expect=rolled_back` on the state check must print `STATE OK: rolled_back`.
- If a cross-company duplicate exists, the global constraint cannot be recreated: the owner decides (rename, renumber or deactivate one of the rows by a separate reviewed step). The script never does it.
- After the rollback, `H002_rollback.sql` can run again (it refuses only while a global constraint is missing).

## 11. What not to do
- **A dump is never restored over the production database.** Restoring a full dump would erase every real booking, payment and check-in made since the backup.
- **Do not apply step 2 before step 1 is live and verified**, and do not leave a day between them.
- **Do not fix data to make a guard pass.** Rows are never deleted, merged or renumbered from this procedure.
- **Never run `H003_tests.sql` on the production database, and never set the sandbox setting `h003.sandbox` on a production session.**
- **Do not combine with H004** (removing the `DEFAULT`): it has its own runbook and its own day of watching.

## 12. Known limits
- The script drops constraints; it does not know which workflows exist. The confirmation of section 2, point 3 is the owner's.
- After step 2 the same e-mail can belong to guests of several companies: any lookup by e-mail that does not filter by company (legacy engines, MCP tools by room number) becomes ambiguous. The legacy engines are fenced at the edge; the MCP tools are inactive.
- Case and whitespace variants of an e-mail are different values, as before.
