# Runbook H002: `id_company` constraints on the hotel tables, batch 1 (production database)

> ✅ **APPLIED IN PRODUCTION on 2026-11-28 by the owner, following this runbook (batch 1). The day of watching (section 6, steps 7 and 8) is pending.** Anything run again (a re-run, a rollback, the same procedure on a copy) still needs the owner's approval of each step.
> This change touches **only the database structure**, and only additively: it adds constraints and indexes next to the existing ones and makes `id_company` `NOT NULL` where it was nullable. It drops nothing, removes no default, rewrites no row, and **needs no change in any n8n workflow, stored function, gateway or frontend file**. Merging the pull request deploys nothing (the `proposals` folder is not part of any build); there is no deploy order between layers and nothing depends on a release. Placeholders: `<DB_CONTAINER>`, `<DB_IMAGE>`, `<DB_NAME>`, `<DB_USER>`, `<BACKUP_DIR>`, `<FILE>`, `<THROWAWAY_CONTAINER>`, `<THROWAWAY_PASSWORD>`, `<LOOPBACK>`, `<FREE_PORT>`. Fill them in the shell, never in a file in the repository.

## 1. Purpose and scope

Batch 1 of the hardening of the tenant column of the hotel tables (rooms, guests, bookings, assets, inspections, expenses, capital injections, maintenance tickets). Four parts, all in one transaction:

| Part | What | Tables |
|---|---|---|
| a | `SET NOT NULL` on `id_company` | assets, bookings, guests, room inspections, rooms |
| b | plain index on `id_company` (`idx_<table>_company`) where missing | assets, bookings, capital injections, expenses, room inspections |
| c | foreign key to the companies table, `ON UPDATE RESTRICT ON DELETE RESTRICT`, added `NOT VALID` and then validated | assets, bookings, capital injections, expenses, guests, room inspections, rooms (maintenance tickets already has one) |
| d | per-company unique constraints **next to** the global ones: `(id_company, room_number)` on rooms, `(id_company, email)` and `(id_company, doc_id)` on guests | rooms, guests |

**Not in this batch:** removing the `DEFAULT` of `id_company`, dropping the global unique constraints, any workflow or function change, composite foreign keys, `hotel_reviews`, gateway changes. Those are later batches, each with its own runbook.

**What changes for live writers: no existing valid write is affected, but writes that send a `NULL` or a non-existent `id_company` start failing, which is the purpose of the batch.** An insert that works today works the same: the default stays, the global unique constraints still decide duplicates, and every existing row already satisfies the new constraints (the script proves it inside the transaction before changing anything). What does change, intentionally: an insert with an explicit `NULL` for `id_company` on the five tables, or with a company that does not exist (any of the seven tables), now fails; and a company that has hotel rows can no longer be deleted or renumbered. The live data and the 14-day error baseline reported by the owner say that no writer sends either today; the day of watching in section 6 is how that is confirmed.

## 2. Prerequisites

- Shell on the VPS with Docker access to the database container, and this folder copied there (outside any web root).
- A quiet hour, **outside check-in and check-out times**, in a **low-traffic window**. Creating the indexes and adding the foreign keys take short locks on the hotel tables **and on the companies table, which other products of the platform also use**. The script holds `ACCESS EXCLUSIVE` locks on the eight hotel tables (and `SHARE ROW EXCLUSIVE` on the companies table, which does not block reads) for well under a second, because the tables are tiny, and `lock_timeout` of 5 seconds makes it **fail safe**: if a table is busy it gives up with `canceling statement due to lock timeout` and **changes nothing**. If that happens, just retry later.
- The previous read-only checks (owner-run, 2026-11-28) found: no `NULL` `id_company`, no orphan `id_company`, no per-company duplicate, PostgreSQL 15.4, no views, policies or triggers on these tables, and only the application role and a read-only backup role with privileges on them. The script re-checks all of this inside the transaction; this list is only the reason to expect a clean run.
- Baseline of workflow errors for the hotel writers (public booking engine, the scheduled cleaner of expired pending bookings, the v5 CRUD engine): **zero in the previous 14 days** (owner-reported). Write down the current count before applying.

## 3. Backup of the whole database (mandatory; take it right before applying)
1. `docker exec <DB_CONTAINER> pg_dump -U <DB_USER> -Fc <DB_NAME> > <BACKUP_DIR>/<DB_NAME>_preH002_$(date +%F_%H%M).dump` (a path outside the repository; the dump holds real data).
2. Check it is not empty and is readable: `ls -lh` on the file and `docker exec -i <DB_CONTAINER> pg_restore --list < <BACKUP_DIR>/<FILE>.dump | head`.
3. **Restore it once in a throwaway container before the first apply**, to prove it is restorable. The container has its own name, is published on the loopback address only, has **no volumes** (a memory filesystem holds the data directory), is removed when it stops (`--rm`), and runs the **exact image of the production container**, which you read (read-only) with `docker inspect --format '{{.Config.Image}}' <DB_CONTAINER>` and use as `<DB_IMAGE>`. The production image may carry extensions that the stock image lacks, and a generic `postgres:<tag>` can make the restore fail. The database role of the container is the production role, so the dump's owners exist:

```bash
docker run -d --name <THROWAWAY_CONTAINER> --rm -p <LOOPBACK>:<FREE_PORT>:5432 --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=<DB_USER> -e POSTGRES_PASSWORD=<THROWAWAY_PASSWORD> -e POSTGRES_DB=<DB_NAME> <DB_IMAGE>
until docker exec <THROWAWAY_CONTAINER> pg_isready -h 127.0.0.1 -U <DB_USER> -d <DB_NAME>; do sleep 1; done
docker exec -i <THROWAWAY_CONTAINER> pg_restore --no-privileges -U <DB_USER> -d <DB_NAME> < <BACKUP_DIR>/<FILE>.dump; echo "pg_restore exit=$?"
docker exec <THROWAWAY_CONTAINER> psql -X -U <DB_USER> -d <DB_NAME> -Atc "select count(*) from hotel_rooms"
```

   The readiness check uses TCP (`-h 127.0.0.1`) because the image first starts a temporary server that listens only on the local socket, and a check over the socket could pass too early. `--no-privileges` is there because the dump carries grants to a role that exists only in production (for example the read-only backup role) and restoring them into the copy fails with `role "..." does not exist`; the copy does not need those grants. **The restore must print `pg_restore exit=0`**: if it does not, stop and fix the throwaway container (never production) before going on. The restore needs no `--no-owner`. `<THROWAWAY_PASSWORD>` is any throwaway value for this loopback-only container (never a real password). Compare a few row counts with production, and **remove the container afterwards** (`docker stop <THROWAWAY_CONTAINER>`): it holds real data. Never touch any other container.
4. **Run sections 5.2 to 5.6 against the restored copy first** (state check, dry run, rehearsal, and, because it is a copy, the apply and the state check), **then section 6 (the post-checks) on the same copy, after the apply on the copy**, because they exercise the real table definitions (for example the length of a column). Then run the rollback on the copy (section 8), and the rollback a second time (it must report nothing to roll back). **A failure of section 6 on the copy is a runbook fix, not a production problem**: fix the runbook and repeat the whole procedure on a fresh copy. Do not run `H002_tests.sql` on it, and **never set the sandbox setting `h002.sandbox` on any session of this procedure**: the tests refuse to run without it, by design (it is an allowlist), and it exists only for disposable sandboxes.
5. Never restore a dump over the production database as part of this procedure (see section 9).

## 4. Passing the options
The scripts take no secrets. The mode is a psql variable, read from the command line:

```bash
CONT=<DB_CONTAINER>   # production. For the steps on the restored copy set CONT=<THROWAWAY_CONTAINER> instead
run_h002() {   # usage: run_h002 <sql-file> [psql options such as -v rehearse=true or -v apply=true]
  f="$1"; shift
  echo ">>> TARGET=$CONT"
  docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 "$@" -f - < "$f"
}
```
Every call prints `>>> TARGET=...`, the container it is about to hit, so you can always see whether it is the copy or production: set `CONT` to the copy for the steps on the copy and to production only for the real run (the same commands run on both). The default is a dry run. `-v rehearse=true` runs the whole path and ends in `ROLLBACK`. `-v apply=true` commits. The two cannot be combined (the script aborts).

## 5. Order (each step needs the owner's go-ahead)
1. **Backup and restore test** (section 3).
2. **State check:** `run_h002 H002_state_check.sql -v expect=before`. It must print `STATE OK: before` and `defaults=7/7`, `global_unique=3/3`, `tickets_fk=1/1`. Write the line down.
3. **Dry run:** `run_h002 H002_id_company_constraints.sql`. It must end with `H002 DRY RUN: rolled back, nothing changed` and print a plan of 20 object changes (5 + 5 + 7 + 3). Any `ABORT:` line means a guard failed (a `NULL` or orphan `id_company`, a duplicate, or a structure that differs from the one assumed): **stop and investigate; nothing was changed**. The dry run takes no table lock, so it is a snapshot; the locked check happens in the next two steps.
4. **Rehearsal:** `run_h002 H002_id_company_constraints.sql -v rehearse=true`. It takes the locks, runs the full apply path and ends in `ROLLBACK` (the last line says `REHEARSAL`). Check that it prints `fingerprint of every row ... is unchanged`.
5. **Apply (MUTATES the database):** `run_h002 H002_id_company_constraints.sql -v apply=true`. The last lines must say `H002: 20 object change(s) made; the fingerprint of every row ... is unchanged` and `*** H002 COMMITTED ***`. If it says `canceling statement due to lock timeout`, a table was busy: nothing was changed; wait for a quieter moment and repeat from step 3.
6. **State check:** `-v expect=applied` must print `STATE OK: applied` with `a_not_null=5/5 b_indexes=5/5 c_fks=7/7 (not valid 0) d_unique=3/3`, and still `global_unique=3/3`, `tickets_fk=1/1`, `defaults=7/7`.
7. **Post-checks** (section 6).

The script is idempotent: running the apply again after it succeeded prints `H002: already applied, nothing changed` and ends the transaction without any change (no `COMMITTED` line); running it after an interrupted attempt finishes only what is missing (a foreign key left `NOT VALID` is validated).

## 6. Post-checks and what to watch for a day

> Nothing in this section may leave a write in the live database. Every check is either read-only or runs inside **one `BEGIN ... ROLLBACK` block that is never committed**. There is no cleanup `DELETE`, because nothing is written. **Never replace the `ROLLBACK` with `COMMIT`.**

1. **Before the post-checks** (with `CONT` set as in section 4: the copy first, production for the real run), write down the row counts and the row fingerprint (read-only, one md5 over every row of the eight hotel tables):

```bash
counts_h002() {   # read-only; takes its target from $CONT like run_h002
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
counts_h002
```

2. **Database checks, rolled back.** They show that a `NULL` company is now refused and that an insert that omits the company still works (the default is still there). **That second insert would land in the default tenant, which is the hotel itself: that is exactly why the whole block ends in `ROLLBACK`.** The row gets an explicit negative id, so no sequence value is consumed and the table is left exactly as it was. The `room_number` column is short (`varchar(10)`), which is why the test values are short (`H2PC-A`, `H2PC-B`): a longer value fails with `value too long` before the check even starts. **Paste and run this block as ONE block through standard input, exactly as shown, never line by line** (a line-by-line session could be dropped half way): if the connection drops before the `ROLLBACK`, the server rolls the open transaction back by itself, and nothing is kept:

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN
  BEGIN
    INSERT INTO hotel_rooms (id, room_number, type, price_night, id_company) VALUES (-999999, 'H2PC-A', 'X', 1, NULL);
    RAISE EXCEPTION 'FAIL: a NULL id_company was accepted';
  EXCEPTION WHEN not_null_violation THEN RAISE NOTICE 'OK: a NULL id_company is refused';
  END;
END $$;
INSERT INTO hotel_rooms (id, room_number, type, price_night) VALUES (-999999, 'H2PC-B', 'X', 1) RETURNING id, room_number, id_company;
ROLLBACK;
SQL
```

3. **Prove that nothing stayed.** From a second session, this must print `0`:

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -At -c "SELECT count(*) FROM hotel_rooms WHERE room_number LIKE 'H2PC-%'"
```

4. **After the post-checks**, run `counts_h002` again. **The owner confirms that the row counts and the fingerprint equal the ones written down in step 1.** If they differ in any way, stop and report; do not clean up by hand.

5. Open the dashboard with an account of the hotel and use it normally (room rack, a reservation, a guest): nothing should look different. Do **not** switch company in the interface (the hotel gateway pins the company at login).
6. Make a test booking through the public booking form only if you normally do; it passes the company explicitly and its guest insert still uses `ON CONFLICT (email)`, which keeps working because the global constraint remains.
7. **For the next day (including a check-in and a check-out period), the owner checks the automation error log of the hotel writers** (the public booking engine, the scheduled cleaner of expired pending bookings and the v5 CRUD engine) and **specifically searches it for the two messages a hardened column produces**: `null value in column "id_company"` (SQLSTATE 23502) and `violates foreign key constraint` (23503, naming one of the `..._id_company_fkey` constraints). Compare with the baseline of section 2 (zero errors in the previous 14 days). None is expected, because the default stays and every existing company exists.
8. **If one of the two messages appears: do not roll back automatically.** First read which writer sent it (the workflow and node in the error log, and the statement it tried). A writer that sends a `NULL` or a non-existent company was silently relying on something the hardening now refuses, and that needs a decision. The rollback script (section 8) is available and safe: it drops only what this batch created and touches no row, so it can be run at any time once you have decided, or at once if the failing writer cannot wait.

## 7. How the checks work
- One transaction, `READ COMMITTED`, with `lock_timeout = 5s` and `statement_timeout = 30s`. In rehearsal and apply the script first takes `SHARE ROW EXCLUSIVE` on the companies table (which the foreign keys need; readers are not blocked) and then `ACCESS EXCLUSIVE` on the eight hotel tables in alphabetical order, in one statement, **before** reading any precondition: while the locks are held no writer can add a `NULL` or an orphan between the check and the change, and a fixed order cannot form a lock cycle with itself.
- Preconditions (fail-closed, inside the transaction): no `NULL` `id_company`, no orphan `id_company`, no per-company duplicate, the three global unique constraints and the tickets foreign key present with the expected definitions, and every object the batch creates either absent or already exactly as expected.
- After the changes, still inside the transaction: every object exists as expected, the global constraints are unchanged, and a fingerprint (md5 over every row of the eight hotel tables) equals the one taken after the locks. If anything differs the script aborts and the transaction rolls back.
- `H002_state_check.sql` is read-only and reports the four parts separately (`partial` if only some are applied).

## 8. Rollback (drops only what the batch created; never touches a row)
1. Dump again if hours have passed, then dry run: `run_h002 H002_rollback.sql`.
2. **MUTATES (database):** `run_h002 H002_rollback.sql -v apply=true`. It drops the three per-company unique constraints, the seven foreign keys and the five indexes, makes `id_company` nullable again on the five tables, and compares the same row fingerprint. It refuses to drop any object that is not exactly the one this batch creates.
3. `-v expect=rolled_back` on the state check must print `STATE OK: rolled_back`. Running the rollback again prints `H002 rollback: nothing to roll back, nothing changed`.
- **The rollback refuses to run if one of the three global unique constraints is missing**: that means a later batch dropped it, and removing the per-company ones would leave no uniqueness at all. Roll the later batch back first.
- **Order warning (not detectable in the database):** if a later workflow change already uses `ON CONFLICT (id_company, email)`, roll that workflow back **before** this script, or its guest insert fails once the per-company constraint is gone.

## 9. What not to do
- **A dump is never restored over the production database.** Restoring a full dump would erase every real booking, payment and check-in made since the backup.
- **A company is never deleted.** Memberships cascade on company delete; after this batch a company with hotel rows cannot be deleted at all, which is intended. Deactivate instead.
- **Do not fix data to make a guard pass.** If a guard aborts because of a `NULL` or orphan `id_company` or a duplicate, the fix is a separate, reviewed step with its own backup and rehearsal. Never delete or reassign rows from this procedure.
- **Do not combine batches.** Dropping the global unique constraints and removing the default are later batches; each needs its own runbook, a workflow change before it where noted, and a day of watching in between.
- **Never run `H002_tests.sql` on the production database, and never set the sandbox setting `h002.sandbox` on a production session.** The tests refuse to run unless that setting is present (an allowlist: any session without it is refused); it is meant for a disposable sandbox only.

## 10. Known limits
- Batch 1 does **not** stop a row of one company from pointing to a room or guest of another company: the foreign keys check only that the company exists. That needs composite foreign keys (a later batch) and a prior decision about the one existing cross-company link, which is not touched here.
- `hotel_reviews` has no tenant column and is not part of this batch.
- The dry run takes no lock; only the rehearsal and the apply take it.
