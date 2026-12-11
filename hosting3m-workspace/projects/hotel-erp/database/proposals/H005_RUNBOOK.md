# Runbook H005: composite foreign keys that bind a child row to a parent of the SAME company (batch 3, step 1)

> ✅ **Applied 2026-11-30 evening; closed 2026-12-01 after the watching day (owner-run; see section 14).** The five unique constraints and the eight composite foreign keys were added in one transaction (seven validated, the bookings-to-rooms one `NOT VALID` on purpose and never validated), with the allowance of exactly one known cross-company booking; the state check reported `applied` and the post-apply checks of section 7 passed. See section "Applied" of `docs/changes/2026-11-29_id-company-h005-prep.md` and section 13 below (lessons). **The pre-apply backup is kept until an explicit owner decision; the rollback of section 10 stays available.** The rules of sections 2, 8 and 11 stay for any future use of these scripts.
> This runbook changes **only the database** (five `ADD CONSTRAINT ... UNIQUE` and eight `ADD CONSTRAINT ... FOREIGN KEY`). **No frontend and no n8n workflow depends on this change**: writers that already use parents of their own company are not affected, and a writer that links a parent of another company starts to fail (`23503`) instead of succeeding silently. Nothing in this folder is deployed by a build, so merging the files to `main` changes no running system; the apply is a manual step of the owner. Placeholders only: `<DB_CONTAINER>`, `<DB_USER>`, `<DB_NAME>`, `<BACKUP_DIR>`, `<THROWAWAY_CONTAINER>`, `<LOOPBACK>`, `<FREE_PORT>`, `<THROWAWAY_PASSWORD>`, `<DB_IMAGE>`, `<FILE>`, `<MAIN_COMPANY>`, `<TEST_COMPANY_A>`, `<QA_COMPANY>`, `<HISTORICAL_BOOKING_ID>`, `<ALLOWANCE>`. Never write a real host, container, database, user, workflow id, company id, booking id or credential in a file of the repository.

## 1. Purpose and scope

After H002 and H003 each company has its own uniqueness and every `id_company` is `NOT NULL` with a foreign key to `companys`, but nothing stops a child row from pointing to a parent of **another** company: the existing single-column foreign keys only check that the parent **exists**. One such historical booking exists in production (owner-reported; the owner decided to leave it as it is: **it is never deleted or edited**). H005 adds, in one transaction:

| Part | What | Name pattern |
|---|---|---|
| a | five `UNIQUE (id, id_company)` on the parents `hotel_expenses`, `hotel_guests`, `hotel_maintenance_tickets`, `hotel_room_inspections`, `hotel_rooms` (foreign-key targets; they cannot fail, `id` is already unique) | `<table>_id_id_company_key` |
| b | eight composite foreign keys `(child column, id_company)` → parent `(id, id_company)`, `MATCH SIMPLE`, `NO ACTION` | `<child>_<relationship>_same_company_fkey` |

| Child column | Parent | Created |
|---|---|---|
| `hotel_bookings (room_id, id_company)` | `hotel_rooms` | **`NOT VALID`, and NEVER validated while the historical booking exists** |
| `hotel_bookings (guest_id, id_company)` | `hotel_guests` | valid |
| `hotel_room_inspections (room_id, id_company)` | `hotel_rooms` | valid |
| `hotel_assets (current_room_id, id_company)` | `hotel_rooms` | valid |
| `hotel_maintenance_tickets (room_id, id_company)` | `hotel_rooms` | valid |
| `hotel_maintenance_tickets (inspection_id, id_company)` | `hotel_room_inspections` | valid |
| `hotel_maintenance_tickets (expense_id, id_company)` | `hotel_expenses` | valid |
| `hotel_expenses (maintenance_ticket_id, id_company)` | `hotel_maintenance_tickets` | valid |

**The existing single-column foreign keys stay** (while the bookings-room constraint is not valid they are the only validated proof that the parent exists, and the rollback is a plain drop of what H005 added). A `NULL` child column still passes (`MATCH SIMPLE`): bookings without a room or guest are not affected.

**Out of scope:** `hotel_expenses.room_id` (it has no foreign key today: a batch 3 candidate), supporting indexes on the child columns (none today either), `hotel_reviews` (no `id_company`), the `VALIDATE` of the not-valid constraint (there is **no** validate script: it is never validated while the historical booking exists), any workflow or function.

**What changes for writers (intended):** an `INSERT`, or an `UPDATE` that changes the key columns, whose parent belongs to another company fails with SQLSTATE `23503` and a constraint name that contains `same_company_fkey`. A not-valid constraint is checked only when its key columns change: **an update of the historical booking that leaves `room_id` and `id_company` unchanged keeps working** (proved by the tests on committed rows and by the check on the restored copy, section 7). **Through n8n a database error can reach the user as an empty HTTP 200 or `error: true`**, so failures are read in the database log, not on screen.

**Locks:** the script takes `ACCESS EXCLUSIVE` on the seven tables in one statement (alphabetical order) before reading any precondition, for the few milliseconds the work takes (the largest table has about 1.5 thousand rows, owner-reported). `lock_timeout = 5s` makes it give up instead of waiting.

## 2. Prerequisites (the owner confirms each one; the checklist is unresolved until every line is signed)

**Hard preconditions** (also checked by the script inside the transaction): **H002 applied** and **H003 applied**. **Process preconditions:** H004 applied and its day of watching finished and clean (each batch has its own day of watching, so the failure signatures stay apart: `23502` for an omitted `id_company`, `23503` for a parent of another company); a **weekday morning** outside check-in and check-out times, with real hotel activity expected all day (the day of watching is **one full business day** with real activity).

| # | Item | How | Owner sign-off (date) |
|---|---|---|---|
| P1 | **Fresh listing of the live catalog:** every foreign key that involves the seven hotel tables (name, definition, validated flag), every unique constraint and index on `(id, id_company)`, and every foreign key from **another** table that points at these tables. No object named like H005's may exist, except as the script expects. | queries 1 and 3 below | |
| P2 | **The cross-company violation counts per foreign key.** Expected: exactly `<ALLOWANCE>` for bookings-room (the historical booking) and `0` for the other seven. **Repeated at the `T-30` row of the clock**, because a new link of this kind between P2 and the apply would make the apply abort. | query 2 below | |
| P3 | **Re-check the writers** that set a room, guest, inspection, expense or ticket id: the live node listing of the H004 prerequisite P1 (query text and active flags) read again for every node that writes these columns, the dashboard services, the public booking engine, and the live function for pre-reservations (confirm it has no active caller). Every writer must take its ids from lists of the same company, otherwise it will start to fail after H005. | owner's reading | |
| P4 | **Confirm the historical booking** is the one the owner decided to leave: its id (read-only, query 4) is written down outside the repository, and nobody edits it. | query 4 | |
| P5 | **A restored copy on the exact production image** (the image-id check of section 4, step 3, printed `IMAGE IDS EQUAL`) is ready, and queries 1 and 2 return on the copy the same as on production. | section 4 | |

Query 1 (read-only; hotel database): the foreign keys and unique constraints of the seven tables, with their validation state.

```sql
SELECT c.conrelid::regclass::text AS tbl, c.conname, c.contype, c.convalidated AS validated, pg_get_constraintdef(c.oid) AS definition
  FROM pg_constraint c
 WHERE c.conrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_expenses','public.hotel_guests','public.hotel_maintenance_tickets','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
   AND c.contype IN ('f','u')
 ORDER BY 1, 3, 2;
```

Query 2 (read-only): children whose parent belongs to another company, per relationship. **Expected: `bookings.room_id → rooms` = `<ALLOWANCE>`, every other row `0`.**

```sql
SELECT 'bookings.room_id → rooms' AS relationship, count(*) AS cross_company FROM hotel_bookings c JOIN hotel_rooms p ON p.id = c.room_id WHERE c.id_company <> p.id_company
UNION ALL SELECT 'bookings.guest_id → guests', count(*) FROM hotel_bookings c JOIN hotel_guests p ON p.id = c.guest_id WHERE c.id_company <> p.id_company
UNION ALL SELECT 'inspections.room_id → rooms', count(*) FROM hotel_room_inspections c JOIN hotel_rooms p ON p.id = c.room_id WHERE c.id_company <> p.id_company
UNION ALL SELECT 'assets.current_room_id → rooms', count(*) FROM hotel_assets c JOIN hotel_rooms p ON p.id = c.current_room_id WHERE c.id_company <> p.id_company
UNION ALL SELECT 'tickets.room_id → rooms', count(*) FROM hotel_maintenance_tickets c JOIN hotel_rooms p ON p.id = c.room_id WHERE c.id_company <> p.id_company
UNION ALL SELECT 'tickets.inspection_id → inspections', count(*) FROM hotel_maintenance_tickets c JOIN hotel_room_inspections p ON p.id = c.inspection_id WHERE c.id_company <> p.id_company
UNION ALL SELECT 'tickets.expense_id → expenses', count(*) FROM hotel_maintenance_tickets c JOIN hotel_expenses p ON p.id = c.expense_id WHERE c.id_company <> p.id_company
UNION ALL SELECT 'expenses.maintenance_ticket_id → tickets', count(*) FROM hotel_expenses c JOIN hotel_maintenance_tickets p ON p.id = c.maintenance_ticket_id WHERE c.id_company <> p.id_company;
```

Query 3 (read-only): foreign keys from **any** table that point at the five parents (anything not created by H005 depends on the parents' keys, and the rollback refuses to drop a unique constraint that another foreign key needs).

```sql
SELECT c.conrelid::regclass::text AS referencing_table, c.conname, pg_get_constraintdef(c.oid) AS definition
  FROM pg_constraint c
 WHERE c.contype = 'f' AND c.confrelid = ANY (ARRAY['public.hotel_expenses','public.hotel_guests','public.hotel_maintenance_tickets','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
 ORDER BY 1, 2;
```

Query 4 (read-only; ids only, **no names, no personal data**): the cross-company booking(s). Write the id down outside the repository; **never edit or delete the row**.

```sql
SELECT c.id AS booking_id, c.id_company AS booking_company, p.id_company AS room_company FROM hotel_bookings c JOIN hotel_rooms p ON p.id = c.room_id WHERE c.id_company <> p.id_company ORDER BY c.id;
```

## 3. Passing the options

```bash
CONT=<DB_CONTAINER>   # production. For the steps on the restored copy set CONT=<THROWAWAY_CONTAINER> instead
run_h005() {   # usage: run_h005 <sql-file> [psql options such as -v allow_bookings_room=<n> -v rehearse=true or -v apply=true]
  f="$1"; shift
  echo ">>> TARGET=$CONT"
  docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 "$@" -f - < "$f"
}
```
Every call prints `>>> TARGET=...`, the container it is about to hit: set `CONT` to the copy for the steps on the copy and to production only for the real run (the same commands run on both). The default is a dry run, which **prints the cross-company count of every foreign key** and needs no allowance. `-v rehearse=true` runs the whole path and ends in `ROLLBACK`, `-v apply=true` commits, and **both need `-v allow_bookings_room=<ALLOWANCE>`**: the script refuses to run unless that number is passed explicitly **and** the live count of bookings whose room belongs to another company equals it; any other cross-company count (more or fewer, in this relationship or in any other) aborts and changes nothing. Rehearsal and apply cannot be combined.

## 4. Backup of the whole database (mandatory; take it right before the sequence of section 8)
1. `docker exec <DB_CONTAINER> pg_dump -U <DB_USER> -Fc <DB_NAME> > <BACKUP_DIR>/<DB_NAME>_preH005_$(date +%F_%H%M).dump` (a path outside the repository; the dump holds real data and personal data of guests: keep it only where the owner decides and delete it only with the owner's explicit permission).
2. Check it is not empty and is readable: `ls -lh` on the file and `docker exec -i <DB_CONTAINER> pg_restore --list < <BACKUP_DIR>/<FILE>.dump | head`.
3. **Restore it in a throwaway container. This restored-copy rehearsal is MANDATORY before the production apply, and it must run on the EXACT production image.** It proves the dump is restorable and it is where sections 6 and 7 are rehearsed. The container has its own name, is published on the loopback address only, has **no volumes** (a memory filesystem holds the data directory), is removed when it stops (`--rm`), and runs the **exact image of the production container**, which you read (read-only) with `docker inspect --format '{{.Config.Image}}' <DB_CONTAINER>` and use as `<DB_IMAGE>`. The database role of the copy must be named like the production one, so the dump restores without edits.

```bash
docker run -d --name <THROWAWAY_CONTAINER> --rm -p <LOOPBACK>:<FREE_PORT>:5432 --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=<DB_USER> -e POSTGRES_PASSWORD=<THROWAWAY_PASSWORD> -e POSTGRES_DB=<DB_NAME> <DB_IMAGE>
until docker exec <THROWAWAY_CONTAINER> pg_isready -h 127.0.0.1 -U <DB_USER> -d <DB_NAME>; do sleep 1; done
test "$(docker inspect --format '{{.Image}}' <DB_CONTAINER>)" = "$(docker inspect --format '{{.Image}}' <THROWAWAY_CONTAINER>)" && echo "IMAGE IDS EQUAL" || { echo "IMAGE IDS DIFFER: STOP, nothing is restored and no rehearsal counts"; docker stop <THROWAWAY_CONTAINER>; }
docker exec -i <THROWAWAY_CONTAINER> pg_restore --no-privileges -U <DB_USER> -d <DB_NAME> < <BACKUP_DIR>/<FILE>.dump; echo "pg_restore exit=$?"
docker exec <THROWAWAY_CONTAINER> psql -X -U <DB_USER> -d <DB_NAME> -Atc "select count(*) from hotel_rooms"
```

   The readiness check uses TCP (`-h 127.0.0.1`) because the image first starts a temporary server that listens only on the local socket. `--no-privileges` is there because the dump carries grants to a role that exists only in production; **the check line right after the readiness loop compares the image id of the throwaway container with the image id of the production container (both read-only with `docker inspect`) and must print `IMAGE IDS EQUAL`; if it prints `IMAGE IDS DIFFER` it stops the throwaway container, so the restore below fails by itself: STOP, find why the image reference differs (a moved tag, another registry, a rebuilt image) and start again with the exact production image. A rehearsal on a different image does not count.** **The restore must print `pg_restore exit=0`**, otherwise stop and fix the throwaway container (never production). `<THROWAWAY_PASSWORD>` is any throwaway value for this loopback-only container. Compare a few row counts with production and **remove the container afterwards** (`docker stop <THROWAWAY_CONTAINER>`; `--rm` deletes it).
4. **Run the whole of section 6 and section 7 (state check, dry run, rehearsal, apply, state check, post-checks, the historical-booking check, rollback, second rollback) on the restored copy first**, with `CONT` set to the copy. A failure there is a runbook fix, not a production problem. Also run queries 1 and 2 of section 2 on the copy (P5). Do not run `H005_tests.sql` on it, and **never set the sandbox settings `h005.sandbox` or `h005.sandbox_commit` on any session of this procedure**: the tests refuse to run without them (an allowlist), and the second part of the tests commits fixture rows, so they exist only for disposable sandboxes.
5. Never restore a dump over the production database as part of this procedure (see section 11).

## 5. How the checks work
- One transaction, `READ COMMITTED`, `lock_timeout = 5s`, `statement_timeout = 30s`. In rehearsal and apply the script takes `ACCESS EXCLUSIVE` on the seven tables (one statement, fixed order) **before** reading any precondition.
- Preconditions (fail-closed, inside the transaction): H002 applied (per-company uniques, `NOT NULL` on every `id_company` used) and H003 applied (no global unique); the parents have `PRIMARY KEY (id)`; every child column has its existing **valid** single-column foreign key to the expected parent; any object with a name created here is absent or exactly as expected (same definition, same validation state); **and the allowance**: the count of cross-company rows is `<ALLOWANCE>` for bookings-room and exactly `0` for the other seven.
- The change: the five unique constraints first, then the eight foreign keys (seven valid, the bookings-room one `NOT VALID`). The script never runs a `VALIDATE`.
- After the change, still inside the transaction: all thirteen objects exist as expected with the expected validation state, and two fingerprints equal the ones taken after the locks: an md5 over every row of the seven tables, and an md5 over their columns, constraints and indexes **without** the objects created here.
- Idempotent: if everything is already applied the script prints `H005: already applied, nothing changed` and ends the transaction without any change (no `COMMITTED` line); from a partial state it adds only what is missing.

## 6. H005 on its own (each step needs the owner's go-ahead; on the copy first, then production)
1. **State check:** `run_h005 H005_state_check.sql -v expect=before`. It must print `STATE OK: before` with `unique=0/5 composite_fk=0/8`.
2. **Dry run, without the allowance first:** `run_h005 H005_composite_company_fks.sql`. It prints `H005 count: <relationship> cross-company rows = N` for all eight relationships (expected: `bookings_room` = `<ALLOWANCE>`, the others `0`) and ends with `H005 DRY RUN: rolled back, nothing changed`. Any `ABORT:` line means a guard failed: stop and investigate; nothing was changed. Then repeat it **with** `-v allow_bookings_room=<ALLOWANCE>`: it must say `H005 allowance matches` and `plan: 5 of 5 unique constraints and 8 of 8 composite foreign keys to add (7 valid, 1 not valid)`.
3. **Rehearsal:** `run_h005 H005_composite_company_fks.sql -v allow_bookings_room=<ALLOWANCE> -v rehearse=true`. It ends in `ROLLBACK` (`REHEARSAL`) and prints that the row fingerprint is unchanged.
4. **Apply (MUTATES the database):** `run_h005 H005_composite_company_fks.sql -v allow_bookings_room=<ALLOWANCE> -v apply=true`. The last lines must say `5 unique constraint(s) and 8 composite foreign key(s) added (the bookings-room one NOT VALID, on purpose)` and `*** H005 COMMITTED ***`.
5. **State check:** `-v expect=applied` must print `STATE OK: applied` with `unique=5/5 composite_fk=8/8 validated=7/8 not_validated=1` and `validation=as expected`. **"Not validated" for the bookings-room constraint is the expected state, not a defect.** `validation=DIFFERENT FROM EXPECTED` means a different set of constraints is (not) validated: stop and report.
6. **Post-checks** (section 7).
7. **Rollback, on the copy:** `run_h005 H005_rollback.sql` (dry run), then `-v apply=true`, then `-v expect=rolled_back` on the state check; a second rollback prints `H005 rollback: none of the H005 objects exists, nothing changed`.

## 7. Post-checks (nothing may be left in the database)
Every check is either read-only or runs inside **one `BEGIN ... ROLLBACK` block that is never committed**. **Never replace the `ROLLBACK` with `COMMIT`**, and add no cleanup statement: nothing is written. `<TEST_COMPANY_A>` is the hotel test tenant and `<QA_COMPANY>` the QA tenant of the workflow runbook; the rows use explicit negative ids and are created only inside the rolled-back transaction.

1. **Before:** write down the row counts, the row fingerprint and the rows per company (read-only):

```bash
counts_h005() {   # read-only; takes its target from $CONT like run_h005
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
counts_h005
```

```bash
counts_by_company() {   # read-only; takes its target from $CONT
  echo ">>> TARGET=$CONT"
  docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT t, id_company, n FROM (
  SELECT 'hotel_assets' AS t, id_company, count(*) AS n FROM hotel_assets GROUP BY id_company
  UNION ALL SELECT 'hotel_bookings', id_company, count(*) FROM hotel_bookings GROUP BY id_company
  UNION ALL SELECT 'hotel_expenses', id_company, count(*) FROM hotel_expenses GROUP BY id_company
  UNION ALL SELECT 'hotel_guests', id_company, count(*) FROM hotel_guests GROUP BY id_company
  UNION ALL SELECT 'hotel_maintenance_tickets', id_company, count(*) FROM hotel_maintenance_tickets GROUP BY id_company
  UNION ALL SELECT 'hotel_room_inspections', id_company, count(*) FROM hotel_room_inspections GROUP BY id_company
  UNION ALL SELECT 'hotel_rooms', id_company, count(*) FROM hotel_rooms GROUP BY id_company) q ORDER BY t, id_company;
SQL
}
counts_by_company
```

2. **Database checks, rolled back** (after the apply). For each of the eight relationships: a parent of **another** company is refused with `foreign_key_violation` **and the expected constraint name**, a parent of the **same** company is accepted, and a `NULL` parent column still passes. **Paste and run this block as ONE block through standard input, exactly as shown, never line by line**: if the connection drops before the `ROLLBACK`, the server rolls the open transaction back by itself and nothing is kept.

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
SET LOCAL lock_timeout = '5s';
INSERT INTO hotel_rooms (id, room_number, type, price_night, id_company) VALUES (-999991, 'H5PC-A', 'X', 1, <TEST_COMPANY_A>), (-999992, 'H5PC-B', 'X', 1, <QA_COMPANY>);
INSERT INTO hotel_guests (id, full_name, id_company) VALUES (-999991, 'H5PC', <TEST_COMPANY_A>), (-999992, 'H5PC', <QA_COMPANY>);
INSERT INTO hotel_room_inspections (id, room_id, checklist_data, id_company) VALUES (-999991, -999991, '{}', <TEST_COMPANY_A>), (-999992, -999992, '{}', <QA_COMPANY>);
INSERT INTO hotel_expenses (id, description, amount, category, id_company) VALUES (-999991, 'H5PC', 1, 'X', <TEST_COMPANY_A>), (-999992, 'H5PC', 1, 'X', <QA_COMPANY>);
INSERT INTO hotel_maintenance_tickets (id, room_id, id_company) VALUES (-999991, -999991, <TEST_COMPANY_A>), (-999992, -999992, <QA_COMPANY>);
CREATE FUNCTION pg_temp.h5_refused(p_label text, p_sql text, p_constraint text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v_state text; v_con text;
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_con = CONSTRAINT_NAME;
        IF v_state = '23503' AND v_con = p_constraint THEN RAISE NOTICE 'OK: % refused (%)', p_label, v_con; RETURN; END IF;
        RAISE EXCEPTION 'FAIL: % failed with % / %, expected 23503 / %', p_label, v_state, v_con, p_constraint;
    END;
    RAISE EXCEPTION 'FAIL: % was accepted, it had to be refused', p_label;
END $f$;
SELECT pg_temp.h5_refused('booking in company A with a room of company B', 'INSERT INTO hotel_bookings (id, room_id, guest_id, check_in, check_out, id_company) VALUES (-999991, -999992, -999991, now(), now(), <TEST_COMPANY_A>)', 'hotel_bookings_room_same_company_fkey');
SELECT pg_temp.h5_refused('booking in company A with a guest of company B', 'INSERT INTO hotel_bookings (id, room_id, guest_id, check_in, check_out, id_company) VALUES (-999992, -999991, -999992, now(), now(), <TEST_COMPANY_A>)', 'hotel_bookings_guest_same_company_fkey');
SELECT pg_temp.h5_refused('inspection in company A with a room of company B', 'INSERT INTO hotel_room_inspections (id, room_id, checklist_data, id_company) VALUES (-999993, -999992, ''{}'', <TEST_COMPANY_A>)', 'hotel_room_inspections_room_same_company_fkey');
SELECT pg_temp.h5_refused('asset in company A with a room of company B', 'INSERT INTO hotel_assets (id, name, current_room_id, id_company) VALUES (-999991, ''H5PC'', -999992, <TEST_COMPANY_A>)', 'hotel_assets_room_same_company_fkey');
SELECT pg_temp.h5_refused('ticket in company A with a room of company B', 'INSERT INTO hotel_maintenance_tickets (id, room_id, id_company) VALUES (-999993, -999992, <TEST_COMPANY_A>)', 'hotel_maintenance_tickets_room_same_company_fkey');
SELECT pg_temp.h5_refused('ticket in company A with an inspection of company B', 'INSERT INTO hotel_maintenance_tickets (id, room_id, inspection_id, id_company) VALUES (-999994, -999991, -999992, <TEST_COMPANY_A>)', 'hotel_maintenance_tickets_inspection_same_company_fkey');
SELECT pg_temp.h5_refused('ticket in company A with an expense of company B', 'INSERT INTO hotel_maintenance_tickets (id, room_id, expense_id, id_company) VALUES (-999995, -999991, -999992, <TEST_COMPANY_A>)', 'hotel_maintenance_tickets_expense_same_company_fkey');
SELECT pg_temp.h5_refused('expense in company A with a ticket of company B', 'INSERT INTO hotel_expenses (id, description, amount, category, maintenance_ticket_id, id_company) VALUES (-999993, ''H5PC'', 1, ''X'', -999992, <TEST_COMPANY_A>)', 'hotel_expenses_ticket_same_company_fkey');
INSERT INTO hotel_bookings (id, room_id, guest_id, check_in, check_out, id_company) VALUES (-999993, -999991, -999991, now(), now(), <TEST_COMPANY_A>);
INSERT INTO hotel_bookings (id, room_id, guest_id, check_in, check_out, id_company) VALUES (-999994, NULL, NULL, now(), now(), <TEST_COMPANY_A>);
INSERT INTO hotel_room_inspections (id, room_id, checklist_data, id_company) VALUES (-999994, -999991, '{}', <TEST_COMPANY_A>);
INSERT INTO hotel_assets (id, name, current_room_id, id_company) VALUES (-999992, 'H5PC', -999991, <TEST_COMPANY_A>);
INSERT INTO hotel_maintenance_tickets (id, room_id, inspection_id, expense_id, id_company) VALUES (-999996, -999991, -999991, -999991, <TEST_COMPANY_A>);
INSERT INTO hotel_expenses (id, description, amount, category, maintenance_ticket_id, id_company) VALUES (-999994, 'H5PC', 1, 'X', -999991, <TEST_COMPANY_A>);
DO $$ BEGIN RAISE NOTICE 'OK: same-company parents are accepted on all eight relationships, and a NULL parent still passes'; END $$;
ROLLBACK;
SQL
```

3. **Prove that nothing stayed.** From a second session, this must print `0`:

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -At -c "SELECT (SELECT count(*) FROM hotel_rooms WHERE room_number LIKE 'H5PC-%') + (SELECT count(*) FROM hotel_guests WHERE full_name = 'H5PC') + (SELECT count(*) FROM hotel_expenses WHERE description = 'H5PC') + (SELECT count(*) FROM hotel_assets WHERE name = 'H5PC')"
```

4. **The historical booking, read-only on production:** it is still there, and still the same cross-company row (query 4 of section 2 prints its id and the two companies). **Never run a statement that edits it on production.**

5. **The historical booking on the RESTORED COPY ONLY (never on production):** after the apply on the copy, an update that leaves `room_id` and `id_company` unchanged must still succeed, and a change of its room to another room of the same company as the room must fail. The block ends in `ROLLBACK`. Replace `<HISTORICAL_BOOKING_ID>` with the id written down in P4.

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
SET LOCAL lock_timeout = '5s';
UPDATE hotel_bookings SET check_out = check_out WHERE id = <HISTORICAL_BOOKING_ID> RETURNING id, room_id, id_company;
DO $$ BEGIN RAISE NOTICE 'OK: an update that leaves room_id and id_company unchanged succeeds on the historical booking'; END $$;
DO $$
DECLARE v_state text; v_con text;
BEGIN
    BEGIN
        UPDATE hotel_bookings b SET room_id = (SELECT min(r.id) FROM hotel_rooms r WHERE r.id_company = (SELECT r2.id_company FROM hotel_rooms r2 WHERE r2.id = b.room_id) AND r.id <> b.room_id) WHERE b.id = <HISTORICAL_BOOKING_ID>;
        RAISE EXCEPTION 'FAIL: the change of the historical booking to another room of the other company was accepted';
    EXCEPTION WHEN foreign_key_violation THEN
        GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME;
        RAISE NOTICE 'OK: changing the room of the historical booking to a room of another company is refused (%)', v_con;
    END;
END $$;
ROLLBACK;
SQL
```

6. **After:** run `counts_h005` again and `counts_by_company`. **The owner confirms that the row counts and the fingerprint equal the ones written down in step 1** (on production, with real activity, rows may have been added legitimately between the two readings: then compare them with the activity of the hotel; on the copy they must be identical).

## 8. The clock: the sequence on one weekday morning, with the restored-copy rehearsal
Times are minutes from `T0`, the moment of the apply. Do not start unless every point of section 2 is confirmed and signed.

| When | Action | Check |
|---|---|---|
| The day before | Checklist P1 to P4 (section 2) answered and signed; the owner chooses the weekday morning and a quiet window outside check-in and check-out times; `<ALLOWANCE>` written down from query 2 | Sign-off column filled in |
| `T-90` | **Backup** (section 4, steps 1 to 3) and **the whole of sections 6 and 7 on the restored copy, MANDATORY and on the exact production image (`IMAGE IDS EQUAL`)**, including the historical-booking check of section 7, step 5, the rollback and the second rollback; queries 1 and 2 on the copy (P5) | `pg_restore exit=0`; copy cycle clean; the copy's counts equal production's |
| `T-30` | **Repeat P2 (query 2) and P3** on production: the counts per foreign key and a re-read of the writers' listing. Any count different from `<ALLOWANCE>` / `0` means **stop** | Counts unchanged |
| `T-15` | **On production, state check, dry run (without and with the allowance) and rehearsal** (section 6, steps 1 to 3) | `STATE OK: before`; `allowance matches`; `DRY RUN` and `REHEARSAL` end lines; no `ABORT:` |
| `T-5` | Write down `counts_h005`, `counts_by_company`, the count of `same_company_fkey` in the database log of the last 24 hours (section 9, count only) and the error executions of n8n of the last 24 hours | Recorded |
| **`T0`** | **Apply** (section 6, step 4, with `-v allow_bookings_room=<ALLOWANCE>`) | `*** H005 COMMITTED ***` |
| `T+1` | **State check** (`-v expect=applied`) | `STATE OK: applied`; `validated=7/8`; `validation=as expected` |
| `T+3` | **Post-checks** (section 7, steps 2 to 4 and 6) | `OK:` on all eight relationships; `0` from the second session; the historical booking still there |
| `T+10` | First look at section 9 (database log and n8n error executions since `T0`) and `counts_by_company` against `T-5` | Only the expected company moved; no `same_company_fkey` violation from a real writer |
| Every 2 hours until the end of the business day | The same checks of section 9 | Recorded |
| The next morning | The same checks for the whole day since `T0` | Zero real failures: H005 stays. Otherwise section 10. |

**If the apply fails (`T0`):** if it printed `ABORT:` or `lock timeout`, **nothing was changed**: read the message, fix the cause or retry later. An `unexpected cross-company rows` message means the data is not what the checklist recorded: **do not fix data to make it pass**; the owner decides.
**If a real writer fails after `T0`:** run the rollback (section 10) **first**, investigate second: every minute with a failing writer is a lost booking or record. The failed statement wrote nothing, so the business re-enters what was lost (the log tells which table and when).

## 9. The day of watching (one full business day with real hotel activity)
The evidence is the **failed statements that PostgreSQL logs by itself**; no logging setting is changed (do **not** set `log_statement`: it would put guest personal data in the log). Four checks, at every point of the clock:

1. **The database log: foreign key violations with a new constraint name.** Count only:

```bash
docker logs --since 24h <DB_CONTAINER> 2>&1 | grep -c 'same_company_fkey'
```

   A count above the `T-5` baseline (which is `0`: nothing violated these constraints before they existed) is a writer that links a parent of another company: find out **which table** (the constraint name in the line says which relationship) and roll back (section 10) if it is a real writer. **The lines around it (`DETAIL: Key (...)=(...)` and `STATEMENT:`) carry ids and the statement text, which can include personal data: do not copy, paste or share them anywhere; read them only on the server, and report only the constraint name, the statement kind and the time.** The older violations of the foreign keys to `companys` have other names and are not counted here.
2. **n8n error executions** since `T0`: in the n8n editor, Executions, status Error, grouped by workflow, since `T0`; compare with the `T-5` baseline. A new workflow in error, or a spike in the public booking engine, the v5/CRUD engine or the scheduled cleaner, is a candidate. The Global Error Handler alert is a second signal.
3. **Writes per company:** `counts_by_company` (section 7, step 1) now against `T-5`: the only increases must be in the main company (real activity) and in the test tenants. A drop of the expected activity (a writer that no longer writes) is a finding too.
4. **The historical booking:** still reachable (query 4 of section 2 prints its id) and **untouched**; nobody edited or deleted it.

Also note that the public form is not enabled yet: the absence of web bookings is expected.

## 10. Rollback of H005 (drops only objects named like H005's; never touches a row)
1. Dump again if hours have passed, then dry run: `run_h005 H005_rollback.sql`.
2. **MUTATES (database):** `run_h005 H005_rollback.sql -v apply=true`. It drops the eight composite foreign keys and then the five unique constraints, identified by their exact names **and** definitions: an object with one of these names but another definition aborts the script; a unique constraint that **another** foreign key depends on is not dropped (the script aborts and changes nothing). The existing single-column foreign keys, the per-company unique constraints and the defaults are not touched.
3. `-v expect=rolled_back` on the state check must print `STATE OK: rolled_back`.
- After the rollback a row may again point to a parent of another company (as before H005). **Rollback order across batches: H005, then H004, then H003, then H002.**

## 11. What not to do
- **Never validate `hotel_bookings_room_same_company_fkey`** (no `VALIDATE CONSTRAINT`, by hand or in a script) while the historical booking exists: it would fail, and it is the reason the constraint is `NOT VALID`.
- **Never delete or edit the historical booking**, from this procedure or any other, on production. The checks that update it run on the restored copy only.
- **A dump is never restored over the production database.** Restoring a full dump would erase every real booking, payment and check-in made since the backup.
- **Do not apply before every line of the prerequisite checklist is signed, before H004's day of watching is clean, on a Friday afternoon or before a day without staff.**
- **Do not fix data to make a guard pass.** Rows are never deleted, merged, reassigned or renumbered from this procedure.
- **Do not change any logging setting for this**, and **never paste a database log line of a failed statement anywhere**.
- **Never run `H005_tests.sql` on the production database, and never set the sandbox settings `h005.sandbox` / `h005.sandbox_commit` on a production session.**
- **Do not combine with other changes** (workflow imports, H004, rollbacks of earlier batches): H005 has its own day of watching.

## 12. Known limits
- The script adds constraints; it does not know which writers exist. The prerequisite checklist and the day of watching are the owner's.
- The bookings-room constraint is **not validated, on purpose**: new and changed keys are enforced, but existing rows are not scanned, so the table has no validated guarantee of same-company rooms. It stays so while the historical booking exists.
- `hotel_expenses.room_id` has no foreign key and no composite one (a batch 3 candidate); the child columns have no supporting indexes beyond what exists (the existing single-column foreign keys have the same gap, and the tables are small).
- The composite foreign keys add rows to `information_schema.key_column_usage`. The one query of the v5 export that reads it (node `Get`, auto-registration of an unregistered model) then returns **duplicate rows** for the key columns (16 more rows over the seven child tables in the tests) while the set of columns and every distinct row stay the same; in the v5 export no node connects to that query. Other engine versions were not checked.
- `H002_state_check.sql`, `H003_state_check.sql` and `H004_state_check.sql` do not look at these objects, so they keep working.
- A writer that catches database errors and answers success would hide a `23503` from its caller: the database log is the evidence, not the answer of the writer.

## 13. Lessons from the first application (2026-11-30)

- **The window rule and when a deviation is acceptable.** This runbook asks for a **weekday morning** with real activity expected all day. H005 was applied in the **evening** because more hotel activity was expected the next day; the owner accepted that deviation explicitly. It is acceptable only when **all** of these hold: the owner is present; the **whole method** was run (backup, restored-copy rehearsal on the exact production image id, the readiness block at `T-30` and again just before, the production dry run and rehearsal, the post-apply checks in a second session); the rollback script is ready and its trigger is written down; the reason is recorded; the **watching day is still done in full on a business day with real activity** (the evening apply only moves the start of it); and nothing else is changed the same day. It is **not** acceptable on a Friday evening, before a day without staff, or when any step of the method was skipped.
- **What was exercised and what was not.** The post-apply checks passed (the eight relationships refused with the expected constraint names, same-company parents accepted, no leftover rows, the historical booking unchanged and still the only cross-company one, no log line with the constraint names, no n8n error execution), and a real write through the dashboard succeeded right after the apply. The **public booking engine path (non-direct bookings) has not yet been exercised by a real booking** after the apply: the first real one is the proof for that writer, and the watching day must include it or an equivalent check.
- **The status stayed "applied, watching day pending"** until the checks of section 9 had run for the whole business day; it was then recorded as closed (section 14).

## 14. Closure (2026-12-01)

- **The watching day** on production ran from the apply until the evening of 2026-12-01, with periodic read-only checks: the state check, the validation state of the constraints, a scan of the database log for violations of the composite constraints (counts only), the n8n executions in error, the bookings integrity query and the per-table write sanity check.
- **Result:** no violations, no n8n executions in error, the pre-existing historical exception unchanged, and real hotel writes (bookings, guests and expenses) passed with the new constraints active.
- **Status: closed 2026-12-01.** The items of the batch 3 plan that waited for H005 are unblocked (one change at a time, each with its own runbook).
- **Open observation:** during the watching day no booking arrived through the public booking engine path (all new bookings were direct entries). That path was validated only by the rehearsal and by the constraints being validated, not by live traffic. **The next public booking should be checked once** with the read-only bookings checks of section 9.
- **Rollback stays available:** the rollback script is kept, and the dump taken before the apply is retained until an explicit owner decision.
