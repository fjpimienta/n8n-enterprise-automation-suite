# Runbook H004: drop the `DEFAULT 1` of `id_company` on the seven hotel tables (batch 2, step 3)

> ✅ **Applied on 2026-11-29 (owner-reported); see the change record `docs/changes/2026-11-29_id-company-h004-prep.md`.** The SQL files are unchanged. The banner below is the original text, written before the apply; it is kept as history.

> ⛔ **PROPOSAL, NOT APPLIED. NOTHING IN THIS RUNBOOK IS RUN BEFORE BATCH 2 IS CLOSED (THE NEXT-DAY CHECKS OF STEPS 1 AND 2 PASSED), THE PREREQUISITE CHECKLIST OF SECTION 2 IS COMPLETE AND SIGNED OFF BY THE OWNER, AND THE OWNER APPROVES EACH STEP BEFORE IT IS RUN.**
> This runbook changes **only the database** (one `ALTER TABLE ... DROP DEFAULT` per table). **No frontend and no n8n workflow depends on this change**: the dashboard and the hotel site reach the hotel tables through `v5/CRUD`, which writes the company from the verified token, and through the public booking engine, which sends `id_company` explicitly. Nothing in this folder is deployed by a build, so merging the files to `main` changes no running system; the apply is a manual step of the owner. Placeholders only: `<DB_CONTAINER>`, `<DB_USER>`, `<DB_NAME>`, `<BACKUP_DIR>`, `<THROWAWAY_CONTAINER>`, `<LOOPBACK>`, `<FREE_PORT>`, `<THROWAWAY_PASSWORD>`, `<DB_IMAGE>`, `<FILE>`, `<N8N_DB_NAME>`, `<MAIN_COMPANY>`, `<TEST_COMPANY_A>`, `<T0>`. Never write a real host, container, database, user, workflow id, company id or credential in a file of the repository.

## 1. Purpose and scope

After H002 and H003 the seven hotel tables below carry `id_company integer NOT NULL DEFAULT 1` (`hotel_expenses` and `hotel_capital_injections` were already `NOT NULL`; H002 made the other five so). The default is the last place where a writer that **forgets** to send `id_company` is silently placed in the main company. H004 removes it, so that such a writer **fails loudly** instead.

| Table | `id_company` after H002/H003, before H004 | After H004 |
|---|---|---|
| `hotel_assets`, `hotel_bookings`, `hotel_guests`, `hotel_room_inspections`, `hotel_rooms` | `NOT NULL DEFAULT 1` (NOT NULL by H002) | `NOT NULL`, no default |
| `hotel_expenses`, `hotel_capital_injections` | `NOT NULL DEFAULT 1` (already so before H002) | `NOT NULL`, no default |

**Out of scope (batch 3):** `hotel_maintenance_tickets` (already `NOT NULL` with no default) and `hotel_reviews` (no `id_company` column), the `create_prereservation` function, composite foreign keys, the legacy CRUD engines.

**What changes for writers (intended):** an `INSERT` that omits `id_company` used to receive company 1 silently; afterwards it fails with SQLSTATE `23502` (`null value in column "id_company" violates not-null constraint`) on all seven tables. Writers that send `id_company` explicitly are not affected, and an `UPDATE` is not affected at all. The database cannot know whether a forgotten writer exists: that is the purpose of the prerequisite checklist of section 2 and of the day of watching of section 9. **Through n8n the failure can reach the user as an empty HTTP 200 or `error: true`**, so it is read in the database log, not in the screen.

**Reversible in seconds:** `H004_rollback.sql` restores `DEFAULT 1`. The lost writes of a failing writer are not recovered by it (the failed `INSERT` wrote nothing): the rollback only stops new failures.

## 2. Prerequisites (the owner confirms each one; the checklist is unresolved until every line is signed)

**Hard preconditions** (also checked by the script inside the transaction, fail-closed): **H002 applied** and **H003 applied**. The state check of section 6 prints them (`not_null=7/7`, `per_company_unique=3/3`, `global_unique=0/3`).

**Process preconditions:**
1. **Batch 2 is closed:** the next-day checks of steps 1 and 2 passed (database log, n8n error executions, writes per company). The first real web lead is **not** a prerequisite: the public form is not active yet (it is a requirement to activate the form, not for H004).
2. **A weekday morning**, with real hotel activity expected all day: the day of watching (section 9) is **one full business day** with real activity, so do not apply on a Friday afternoon, a weekend or before a day without staff.
3. **The pre-H003 dump is kept until the owner decides to delete it** (deleting it needs the owner's explicit permission). H004 takes its own backup (section 4) and does not depend on it.

**Prerequisite checklist (unresolved until signed; nothing here runs against production data except read-only queries that return names, not data):**

| # | Item | How | Owner sign-off (date) |
|---|---|---|---|
| P1 | **Fresh listing of every live n8n workflow node that mentions the seven tables or `create_prereservation`, with its statement text and its `active` flag.** Every `INSERT` must send `id_company`; `UPDATE`-only nodes do not matter. Compare with the listing of the day before (P1 is repeated at `T-30` of section 8). Run it against the **n8n database** (not the hotel database). | query 1 below | |
| P2 | **Re-run the function, view, trigger and rule checks** on the hotel database (hidden dependents). Every function that inserts into one of the seven tables must send `id_company` (a function with a literal company, such as `create_prereservation`, is explicit and not affected by H004). | query 2 below | |
| P3 | **Defaults and nullability as the script expects** (all seven: `NOT NULL`, default `1`). | query 3 below | |
| P4 | **Confirm in writing that no non-n8n client inserts into the seven tables:** the iCal sync (or any calendar import), any cron job, any BI or reporting tool with write access, any script or tool used by hand, any restore or migration job. Name each one or write "none". | owner's answer | |
| P5 | **Current value of the `Site Config` node of the live public booking engine**: it must be an explicit number of an existing company (the engine sends it as `id_company`). Write down only "explicit and valid"; do not copy the number into a file of the repository. | read in the n8n editor | |
| P6 | **The edge fence of the legacy CRUD engines is still active.** After H004 an insert through them that omits `id_company` fails with `23502` instead of defaulting to company 1: that needs no action, but the fence is still the control. | owner's check | |
| P7 | **A restored copy on the exact production image** (the image-id check of section 4, step 3, printed `IMAGE IDS EQUAL`) is ready and the prerequisite queries 2 and 3 return the same on the copy as on production. | section 4 | |

Query 1 (read-only; run against `<N8N_DB_NAME>`; the output is workflow names, node names, active flags and statement text, no credentials, but treat the statement text as internal and do not paste it into a file of the repository):

```sql
SELECT w.name AS workflow, w.active, n->>'name' AS node, n->>'type' AS node_type,
       coalesce(n->'parameters'->>'query', n->'parameters'->>'jsCode', '') AS statement
FROM workflow_entity w, jsonb_array_elements(w.nodes::jsonb) n
WHERE coalesce(n->'parameters'->>'query', n->'parameters'->>'jsCode', '')
      ~* '(hotel_(assets|bookings|capital_injections|expenses|guests|room_inspections|rooms)|create_prereservation)'
ORDER BY w.active DESC, w.name, node;
```

Query 2 (read-only; hotel database): triggers, rules, views and functions that could depend on the default or write to the tables.

```sql
SELECT 'trigger' AS kind, tgrelid::regclass::text AS object, tgname AS name
  FROM pg_trigger WHERE NOT tgisinternal AND tgrelid::regclass::text IN ('hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms')
UNION ALL
SELECT 'rule', ev_class::regclass::text, rulename
  FROM pg_rewrite WHERE ev_class::regclass::text IN ('hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms')
UNION ALL
SELECT 'view', schemaname || '.' || viewname, ''
  FROM pg_views WHERE schemaname NOT IN ('pg_catalog','information_schema')
   AND definition ~* '(hotel_(assets|bookings|capital_injections|expenses|guests|room_inspections|rooms))'
UNION ALL
SELECT 'function', n.nspname || '.' || p.proname, pg_get_function_identity_arguments(p.oid)
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND p.prokind IN ('f','p')
   AND p.prosrc ~* '(hotel_(assets|bookings|capital_injections|expenses|guests|room_inspections|rooms))'
ORDER BY 1, 2, 3;
```

Query 3 (read-only; hotel database):

```sql
SELECT table_name, is_nullable, column_default FROM information_schema.columns
 WHERE table_schema = 'public' AND column_name = 'id_company'
   AND table_name IN ('hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms')
 ORDER BY table_name;
```

Expected: seven rows, `is_nullable = NO`, `column_default = 1`. Any trigger or rule row means **stop and ask** (the script also aborts on them). A function that inserts without `id_company` means **stop and fix it first**.

## 3. Passing the options

```bash
CONT=<DB_CONTAINER>   # production. For the steps on the restored copy set CONT=<THROWAWAY_CONTAINER> instead
run_h004() {   # usage: run_h004 <sql-file> [psql options such as -v rehearse=true or -v apply=true]
  f="$1"; shift
  echo ">>> TARGET=$CONT"
  docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 "$@" -f - < "$f"
}
```
Every call prints `>>> TARGET=...`, the container it is about to hit: set `CONT` to the copy for the steps on the copy and to production only for the real run (the same commands run on both). The default is a dry run. `-v rehearse=true` runs the whole path and ends in `ROLLBACK`. `-v apply=true` commits. The two cannot be combined (the script aborts).

## 4. Backup of the whole database (mandatory; take it right before the sequence of section 8)
1. `docker exec <DB_CONTAINER> pg_dump -U <DB_USER> -Fc <DB_NAME> > <BACKUP_DIR>/<DB_NAME>_preH004_$(date +%F_%H%M).dump` (a path outside the repository; the dump holds real data and personal data of guests: keep it only where the owner decides and delete it only with the owner's explicit permission).
2. Check it is not empty and is readable: `ls -lh` on the file and `docker exec -i <DB_CONTAINER> pg_restore --list < <BACKUP_DIR>/<FILE>.dump | head`.
3. **Restore it in a throwaway container. This restored-copy rehearsal is MANDATORY before the production apply, and it must run on the EXACT production image.** It proves the dump is restorable and it is where sections 6 and 7 are rehearsed. The container has its own name, is published on the loopback address only, has **no volumes** (a memory filesystem holds the data directory), is removed when it stops (`--rm`), and runs the **exact image of the production container**, which you read (read-only) with `docker inspect --format '{{.Config.Image}}' <DB_CONTAINER>` and use as `<DB_IMAGE>` (the production image carries extensions that the stock image lacks). The database role of the copy must be named like the production one, so the dump restores without edits.

```bash
docker run -d --name <THROWAWAY_CONTAINER> --rm -p <LOOPBACK>:<FREE_PORT>:5432 --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=<DB_USER> -e POSTGRES_PASSWORD=<THROWAWAY_PASSWORD> -e POSTGRES_DB=<DB_NAME> <DB_IMAGE>
until docker exec <THROWAWAY_CONTAINER> pg_isready -h 127.0.0.1 -U <DB_USER> -d <DB_NAME>; do sleep 1; done
test "$(docker inspect --format '{{.Image}}' <DB_CONTAINER>)" = "$(docker inspect --format '{{.Image}}' <THROWAWAY_CONTAINER>)" && echo "IMAGE IDS EQUAL" || { echo "IMAGE IDS DIFFER: STOP, nothing is restored and no rehearsal counts"; docker stop <THROWAWAY_CONTAINER>; }
docker exec -i <THROWAWAY_CONTAINER> pg_restore --no-privileges -U <DB_USER> -d <DB_NAME> < <BACKUP_DIR>/<FILE>.dump; echo "pg_restore exit=$?"
docker exec <THROWAWAY_CONTAINER> psql -X -U <DB_USER> -d <DB_NAME> -Atc "select count(*) from hotel_rooms"
```

   The readiness check uses TCP (`-h 127.0.0.1`) because the image first starts a temporary server that listens only on the local socket. `--no-privileges` is there because the dump carries grants to a role that exists only in production; **the check line right after the readiness loop compares the image id of the throwaway container with the image id of the production container (both read-only with `docker inspect`) and must print `IMAGE IDS EQUAL`; if it prints `IMAGE IDS DIFFER` it stops the throwaway container, so the restore below fails by itself: STOP, find why the image reference differs (a moved tag, another registry, a rebuilt image) and start again with the exact production image. A rehearsal on a different image does not count.** **The restore must print `pg_restore exit=0`**, otherwise stop and fix the throwaway container (never production). `<THROWAWAY_PASSWORD>` is any throwaway value for this loopback-only container. Compare a few row counts with production and **remove the container afterwards** (`docker stop <THROWAWAY_CONTAINER>`; `--rm` deletes it).
4. **Run the whole of section 6 and section 7 (state check, dry run, rehearsal, apply, state check, post-checks, rollback, second rollback) on the restored copy first**, with `CONT` set to the copy. A failure there is a runbook fix, not a production problem. Also run queries 2 and 3 of section 2 on the copy (P7). Do not run `H004_tests.sql` on it, and **never set the sandbox setting `h004.sandbox` on any session of this procedure**: the tests refuse to run without it (an allowlist) and it exists only for disposable sandboxes.
5. Never restore a dump over the production database as part of this procedure (see section 11).

## 5. How the checks work
- One transaction, `READ COMMITTED`, `lock_timeout = 5s`, `statement_timeout = 30s`. In rehearsal and apply the script takes `ACCESS EXCLUSIVE` on the seven tables (one statement, alphabetical order) **before** reading any precondition.
- Preconditions (fail-closed, inside the transaction): H002 applied (per-company unique constraints, the five indexes, a validated foreign key to `companys` per table, `NOT NULL` per column) and H003 applied (no global unique constraint); per table, `id_company` is `integer`, not an identity or generated column, its default is exactly `1` or already absent (any other default aborts), and the table has no trigger and no rewrite rule.
- The change is `ALTER TABLE ... ALTER COLUMN id_company DROP DEFAULT` (metadata only; no row is rewritten and the sequence of no id is touched).
- After the change, still inside the transaction: no default is left, `NOT NULL` is intact, and two fingerprints equal the ones taken after the locks: an md5 over every row of the seven tables, and an md5 over their columns (without defaults), constraints and indexes. If anything differs the script aborts and the transaction rolls back.
- Idempotent: if the seven defaults are already absent the script prints `H004: already applied, nothing changed` and ends the transaction without any change (no `COMMITTED` line). From a partial state it drops the remaining ones.

## 6. H004 on its own (each step needs the owner's go-ahead; on the copy first, then production)
1. **State check:** `run_h004 H004_state_check.sql -v expect=before`. It must print `STATE OK: before` with `defaults=7/7 (other than 1: 0) not_null=7/7 per_company_unique=3/3 global_unique=0/3`.
2. **Dry run:** `run_h004 H004_drop_id_company_defaults.sql`. It must end with `H004 DRY RUN: rolled back, nothing changed` and `7 object change(s) would be made`. Any `ABORT:` line means a guard failed: stop and investigate; nothing was changed.
3. **Rehearsal:** `run_h004 H004_drop_id_company_defaults.sql -v rehearse=true`. It ends in `ROLLBACK` (`REHEARSAL`) and prints that the row fingerprint is unchanged.
4. **Apply (MUTATES the database):** `run_h004 H004_drop_id_company_defaults.sql -v apply=true`. The last lines must say `7 default(s) dropped; the fingerprint ... is unchanged` and `*** H004 COMMITTED ***`.
5. **State check:** `-v expect=applied` must print `STATE OK: applied` with `defaults=0/7`.
6. **Post-checks** (section 7).
7. **Rollback, on the copy:** `run_h004 H004_rollback.sql` (dry run), then `-v apply=true`, then `-v expect=rolled_back` on the state check; a second rollback prints `H004 rollback: the defaults already exist, nothing changed`.

## 7. Post-checks (nothing may be left in the database)
Every check is either read-only or runs inside **one `BEGIN ... ROLLBACK` block that is never committed**. **Never replace the `ROLLBACK` with `COMMIT`**, and add no cleanup statement: nothing is written. `<TEST_COMPANY_A>` is the hotel test tenant; the rows use explicit negative ids and short values.

1. **Before:** write down the row counts and the row fingerprint (read-only):

```bash
counts_h004() {   # read-only; takes its target from $CONT like run_h004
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
counts_h004
```

   And the **rows per company** of the seven tables (read-only), which is the "writes per company" evidence of the day of watching (write it down now, and again at each point of section 9):

```bash
counts_by_company() {   # read-only; takes its target from $CONT
  echo ">>> TARGET=$CONT"
  docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT t, id_company, n FROM (
  SELECT 'hotel_assets' AS t, id_company, count(*) AS n FROM hotel_assets GROUP BY id_company
  UNION ALL SELECT 'hotel_bookings', id_company, count(*) FROM hotel_bookings GROUP BY id_company
  UNION ALL SELECT 'hotel_capital_injections', id_company, count(*) FROM hotel_capital_injections GROUP BY id_company
  UNION ALL SELECT 'hotel_expenses', id_company, count(*) FROM hotel_expenses GROUP BY id_company
  UNION ALL SELECT 'hotel_guests', id_company, count(*) FROM hotel_guests GROUP BY id_company
  UNION ALL SELECT 'hotel_room_inspections', id_company, count(*) FROM hotel_room_inspections GROUP BY id_company
  UNION ALL SELECT 'hotel_rooms', id_company, count(*) FROM hotel_rooms GROUP BY id_company) q ORDER BY t, id_company;
SQL
}
counts_by_company
```

2. **Database checks, rolled back** (after the apply). They show that an insert that omits `id_company` is now refused on **every one of the seven tables** with `not_null_violation`, and that an insert that sends it still works. **Paste and run this block as ONE block through standard input, exactly as shown, never line by line**: if the connection drops before the `ROLLBACK`, the server rolls the open transaction back by itself and nothing is kept.

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN
  BEGIN INSERT INTO hotel_assets (id, name) VALUES (-999991, 'H4PC'); RAISE EXCEPTION 'FAIL: hotel_assets accepted an insert without id_company';
  EXCEPTION WHEN not_null_violation THEN RAISE NOTICE 'OK: hotel_assets refuses an insert without id_company'; END;
  BEGIN INSERT INTO hotel_bookings (id, check_in, check_out) VALUES (-999991, now(), now()); RAISE EXCEPTION 'FAIL: hotel_bookings accepted an insert without id_company';
  EXCEPTION WHEN not_null_violation THEN RAISE NOTICE 'OK: hotel_bookings refuses an insert without id_company'; END;
  BEGIN INSERT INTO hotel_capital_injections (id, amount, description) VALUES (-999991, 1, 'H4PC'); RAISE EXCEPTION 'FAIL: hotel_capital_injections accepted an insert without id_company';
  EXCEPTION WHEN not_null_violation THEN RAISE NOTICE 'OK: hotel_capital_injections refuses an insert without id_company'; END;
  BEGIN INSERT INTO hotel_expenses (id, description, amount, category) VALUES (-999991, 'H4PC', 1, 'X'); RAISE EXCEPTION 'FAIL: hotel_expenses accepted an insert without id_company';
  EXCEPTION WHEN not_null_violation THEN RAISE NOTICE 'OK: hotel_expenses refuses an insert without id_company'; END;
  BEGIN INSERT INTO hotel_guests (id, full_name) VALUES (-999991, 'H4PC'); RAISE EXCEPTION 'FAIL: hotel_guests accepted an insert without id_company';
  EXCEPTION WHEN not_null_violation THEN RAISE NOTICE 'OK: hotel_guests refuses an insert without id_company'; END;
  BEGIN INSERT INTO hotel_room_inspections (id, room_id, checklist_data) VALUES (-999991, (SELECT min(id) FROM hotel_rooms), '{}'); RAISE EXCEPTION 'FAIL: hotel_room_inspections accepted an insert without id_company';
  EXCEPTION WHEN not_null_violation THEN RAISE NOTICE 'OK: hotel_room_inspections refuses an insert without id_company'; END;
  BEGIN INSERT INTO hotel_rooms (id, room_number, type, price_night) VALUES (-999991, 'H4PC-A', 'X', 1); RAISE EXCEPTION 'FAIL: hotel_rooms accepted an insert without id_company';
  EXCEPTION WHEN not_null_violation THEN RAISE NOTICE 'OK: hotel_rooms refuses an insert without id_company'; END;
END $$;
INSERT INTO hotel_expenses (id, description, amount, category, id_company) VALUES (-999992, 'H4PC explicit', 1, 'X', <TEST_COMPANY_A>) RETURNING id, id_company;
ROLLBACK;
SQL
```

3. **Prove that nothing stayed.** From a second session, this must print `0`:

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -At -c "SELECT (SELECT count(*) FROM hotel_expenses WHERE description LIKE 'H4PC%') + (SELECT count(*) FROM hotel_rooms WHERE room_number LIKE 'H4PC-%') + (SELECT count(*) FROM hotel_assets WHERE name = 'H4PC')"
```

4. **After:** run `counts_h004` again. **The owner confirms that the row counts and the fingerprint equal the ones written down in step 1** (on production, with real activity, rows may have been added legitimately between the two readings: then compare the counts with the activity of the hotel and use `counts_by_company` to see where they went; on the copy they must be identical).

## 8. The clock: the sequence on one weekday morning, with the restored-copy rehearsal
Times are minutes from `T0`, the moment of the apply. Do not start unless every point of section 2 is confirmed and signed.

| When | Action | Check |
|---|---|---|
| The day before | Prerequisite checklist P1 to P6 (section 2) answered and signed; the owner chooses the weekday morning and a quiet window outside check-in and check-out times | Sign-off column filled in |
| `T-90` | **Backup** (section 4, steps 1 to 3) and **the whole of section 6 and section 7 on the restored copy, MANDATORY and on the exact production image (`IMAGE IDS EQUAL`)**, including the rollback and the second rollback; queries 2 and 3 of section 2 on the copy (P7) | `pg_restore exit=0`; copy cycle clean; the copy's counts equal production's |
| `T-30` | **Repeat P1** (fresh listing of the live nodes with statement text and `active` flags) and compare it with the day before: a new or changed node that inserts into one of the seven tables without `id_company` means **stop** | Listing equal, or understood |
| `T-15` | **On production, state check, dry run and rehearsal** (section 6, steps 1 to 3) | `STATE OK: before`; `DRY RUN` and `REHEARSAL` end lines; no `ABORT:` |
| `T-5` | Write down `counts_h004`, `counts_by_company`, the count of `null value in column "id_company"` in the database log of the last 24 hours (section 9, count only) and the error executions of n8n of the last 24 hours | Recorded |
| **`T0`** | **Apply** (section 6, step 4) | `*** H004 COMMITTED ***` |
| `T+1` | **State check** (`-v expect=applied`) | `STATE OK: applied` |
| `T+3` | **Post-checks** (section 7, steps 2 to 4) | `OK:` on all seven tables; `0` from the second session; counts equal |
| `T+10` | First look at section 9 (database log and n8n error executions since `T0`) and `counts_by_company` against `T-5` | Only the expected company moved; no `23502` from a real writer |
| Every 2 hours until the end of the business day | The same three checks of section 9 | Recorded |
| The next morning | The same three checks for the whole day since `T0` | Zero real failures: H004 stays. Otherwise section 10. |

**If the apply fails (`T0`):** if it printed `ABORT:` or `lock timeout`, **nothing was changed**: read the message, fix the cause or retry later. A trigger or rule on a table, a default other than `1` or a nullable column means the database is not what the runbook assumes: stop and ask.
**If a real writer fails after `T0`:** run the rollback (section 10) **first**, investigate second: every minute with a failing writer is a lost booking or record. The failed insert wrote nothing, so the business re-enters what was lost (the log tells which table and when).

## 9. The day of watching (one full business day with real hotel activity)
The evidence that no writer depends on the default is the **failed inserts that PostgreSQL logs by itself**; no logging setting is changed (do **not** set `log_statement`: it would put guest personal data in the log and it is a production configuration change). Three checks, at every point of the clock:

1. **The database log: `null value in column "id_company"`.** Count only:

```bash
docker logs --since 24h <DB_CONTAINER> 2>&1 | grep -c 'null value in column "id_company"'
```

   A count above the `T-5` baseline (which is `0`, since the columns are `NOT NULL` and every writer was explicit) is a failing writer: find out **which table and which statement kind** (the line before it names the relation) and roll back (section 10) if it is a real writer. **The log lines that follow (`DETAIL: Failing row contains (...)` and `STATEMENT:`) carry the values of the row, which can be a guest's personal data: do not copy, paste or share them anywhere; read them only on the server, and report only the table name, the statement kind and the time.** Also search for `violates foreign key constraint` (unrelated to this step, but still part of the watching of batch 1).
2. **n8n error executions** since `T0`: in the n8n editor, Executions, status Error, grouped by workflow, since `T0`; compare with the `T-5` baseline. A new workflow in error, or a spike in the public booking engine, the v5/CRUD engine or the scheduled cleaner, is a candidate. The Global Error Handler alert is a second signal.
3. **Writes per company:** `counts_by_company` (section 7, step 1) now against `T-5`: the only increases must be in the main company (real activity) and in the test tenants. A write in a company where nobody should be working, or a **drop** of the expected activity (a writer that no longer writes), is a finding.

Also note that the public form is not enabled yet: the absence of web bookings is expected.

## 10. Rollback of H004 (restores the default; never touches a row)
1. Dump again if hours have passed, then dry run: `run_h004 H004_rollback.sql`.
2. **MUTATES (database):** `run_h004 H004_rollback.sql -v apply=true`. It restores `DEFAULT 1` on the seven columns, after a check inside the transaction that every column is `NOT NULL` and that no default other than `1` exists; otherwise it aborts and changes nothing.
3. `-v expect=rolled_back` on the state check must print `STATE OK: rolled_back` with `defaults=7/7`.
- Rows written between H004 and its rollback keep the company they were written with.
- After the rollback a writer that omits `id_company` receives company 1 again: that is the behaviour before H004, not a fix; the forgotten writer must still be found and corrected before H004 is tried again.

## 11. What not to do
- **A dump is never restored over the production database.** Restoring a full dump would erase every real booking, payment and check-in made since the backup.
- **Do not apply before every line of the prerequisite checklist is signed, on a Friday afternoon or before a day without staff.**
- **Do not change any logging setting for this** (`log_statement` would log personal data); the failed inserts are already in the log.
- **Never paste a database log line of a failed insert anywhere**: it carries the row values.
- **Do not fix data to make a guard pass.** Rows are never deleted, merged or renumbered from this procedure.
- **Never run `H004_tests.sql` on the production database, and never set the sandbox setting `h004.sandbox` on a production session.**
- **Never run `H002_rollback.sql` while H004 is applied.** It restores nullability, and without the default an omitted `id_company` would then be stored as `NULL` silently. Roll back H004 first (section 10), and H003 before H002 as already required.
- **Do not combine with other changes** (workflow imports, H002/H003 rollbacks, batch 3): H004 has its own day of watching.

## 12. Known limits
- The script drops defaults; it does not know which writers exist. The prerequisite checklist and the day of watching are the owner's.
- The checks of section 2 read the n8n workflows and the database objects; they cannot see a client outside n8n that connects with its own credentials (P4 is the owner's written answer).
- `create_prereservation` is a live function that is not in the repository; the owner reports that it sends the company explicitly, so H004 does not affect it. Its own review is a separate item of batch 3.
- The legacy CRUD engines are fenced at the edge (owner-reported). After H004 an insert through them on a hotel model that omits `id_company` fails instead of landing in company 1.
- `H002_state_check.sql` and `H003_state_check.sql` only report the number of defaults and do not use it to decide their state, so they keep working after H004 (they will print `defaults=0/7`).
- `H002_rollback.sql` and `H003_rollback.sql` do not restore the default; use `H004_rollback.sql` for that. The order of the rollbacks is H004, then H003, then H002.

## 13. Lessons from the first run

- In scripts sent as `ssh ... 'bash -s'`, never use `docker exec -i` without a stdin redirect: it reads the rest of the script and swallows it (the first run stopped midway for this reason). Use `-c` without `-i`.
- In n8n 2.x the `active` column of `workflow_entity` is unreliable. A workflow is live only if it has an active version and registered webhooks: check `activeVersionId` and the `webhook_entity` table. Query 1 of section 2 should print that flag too.
- Compare the live row count with the backup before the apply: a real writer can add rows between the backup and the apply, so take a final backup right before the apply.
