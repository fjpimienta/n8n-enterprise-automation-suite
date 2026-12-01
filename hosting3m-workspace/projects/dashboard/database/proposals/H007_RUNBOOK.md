# Runbook H007: remove two owner test rows (one booking and the guest it references) from the real hotel tenant

> ✅ **Applied 2026-11-30 (owner-run).** The cleanup was applied in production (dry run, rehearsal, apply; state check `applied`) and the post-check found no `id_company` null errors and no n8n error executions. See section "Applied" of `docs/changes/2026-11-29_h007-owner-test-rows.md` and section 10 below (lessons). **The private export of the two rows and the pre-apply backup are kept until the owner decides, and never before a full vigilance cycle has passed.** The rule of section 2 (P1) stays for any future use of these scripts.
> This runbook changes **only the database** (two `DELETE`, one row each). **No frontend and no n8n workflow depends on this change.** Nothing in this folder is deployed by a build, so merging the files to `main` changes no running system; the apply is a manual step of the owner.
> **The repository holds no row value.** Every identifying value (ids, tenant, name, notes, status, total, fingerprints, file paths) is a placeholder here and a psql variable or an environment variable in the scripts. Placeholders: `<BOOKING_ID>`, `<GUEST_ID>`, `<ID_COMPANY>`, `<GUEST_NAME>`, `<GUEST_NOTES>`, `<BOOKING_STATUS>`, `<BOOKING_TOTAL>`, `<BOOKING_NOTES_PREFIX>`, `<BOOKING_FP>`, `<GUEST_FP>`, `<PRIVATE_DIR>`, `<DB_CONTAINER>`, `<DB_USER>`, `<DB_NAME>`, `<BACKUP_DIR>`, `<THROWAWAY_CONTAINER>`, `<DB_IMAGE>`. Never write a real value in a file of the repository, in a pull request or in a chat.

## 1. Purpose, scope and expected effect

Two rows created by hand as tests sit in the real hotel tenant: one `hotel_bookings` row and the `hotel_guests` row it references. H007 deletes **exactly those two rows** and nothing else: no cascade, no bulk delete, no other table, no other tenant. The booking is deleted first, then the guest, each by id **and** tenant, each with a row count of exactly 1 or the script aborts.

**Expected effect on the counts:** in the tenant `<ID_COMPANY>`, `hotel_bookings` goes down by exactly **1** and `hotel_guests` goes down by exactly **1**; every other tenant, and every other row of both tables, is identical (the script compares a hash of all other rows and the counts per company before ending the transaction). No sequence moves.

| File | What |
|---|---|
| `H007_remove_owner_test_rows.sql` | The cleanup. Dry run by default, `rehearse=true` ends in `ROLLBACK`, `apply=true` commits. One transaction, `lock_timeout` 5 s, `statement_timeout` 30 s. |
| `H007_rollback.sql` | Re-inserts the two rows exactly, with their original ids, from the private export (guest first, then booking). |
| `H007_state_check.sql` | Read-only: `-v expect=before|applied|rolled_back`. Looks only at the two ids. |
| `H007_tests.sql` | Tests, in a throwaway PostgreSQL 15.4 container only (setting `h007.sandbox`). |

## 2. Prerequisites (the owner confirms each one)

- **P1. ORDER RULE: this cleanup MUST run AFTER the next H004 vigilance block** (the block of section 9 of `H004_RUNBOOK.md`, with the `SINCE` of the H004 apply, which also serves as the batch 2 closure check) **has been run and recorded.** The counts of that block are compared with the baseline taken before H004; deleting two rows earlier would change the counts per company and invalidate that comparison. After this cleanup the new expected counts are the baseline **minus 1 booking and minus 1 guest in the tenant `<ID_COMPANY>`** (section 6).
- **P2. Identify the rows privately** (never paste the output anywhere): `<BOOKING_ID>`, `<GUEST_ID>`, `<ID_COMPANY>`, `<GUEST_NAME>`, `<GUEST_NOTES>`, `<BOOKING_STATUS>`, `<BOOKING_TOTAL>`, `<BOOKING_NOTES_PREFIX>` (the first characters of the booking notes).
- **P3. Foreign keys re-read on the live catalog** (read-only; the script re-reads them inside the transaction anyway): nothing references `hotel_bookings`, and the only table that references `hotel_guests` is `hotel_bookings`:
  ```sh
  docker exec -i <DB_CONTAINER> psql -X -U <DB_USER> -d <DB_NAME> -c "SELECT conrelid::regclass AS child, confrelid::regclass AS parent, conname FROM pg_constraint WHERE contype = 'f' AND confrelid IN ('public.hotel_bookings'::regclass, 'public.hotel_guests'::regclass) ORDER BY 2, 1, 3"
  ```
  Expected: only rows whose `child` is `hotel_bookings` and whose `parent` is `hotel_guests`. Anything else: stop.
- **P4. No other booking uses the guest** (the script checks it; check first so there is no surprise): the count of bookings of any company that reference `<GUEST_ID>` is exactly 1 (the test booking).
- **P5. The columns the checks read exist** on the live tables (`hotel_bookings`: `id, id_company, guest_id, status, total_amount, notes`; `hotel_guests`: `id, id_company, full_name, notes`). The repository has no table definition, so this is **not verified**; the script aborts if one is missing.
- **P6. Full backup** of the database, taken right before section 4 (`pg_dump -Fc` to `<BACKUP_DIR>`, outside the repository; keep it where the owner decides, delete only with his permission).

## 3. The private export and the fingerprints (BEFORE any apply; nothing here goes to the repository)

The export is the only way back. The apply **refuses to run** unless each file holds exactly the current row.

```sh
umask 077                                   # files readable only by the owner
export H007_BOOKING_FILE=<PRIVATE_DIR>/booking.json     # a path OUTSIDE the repository
export H007_GUEST_FILE=<PRIVATE_DIR>/guest.json
docker exec -i <DB_CONTAINER> psql -X -At -U <DB_USER> -d <DB_NAME> -v booking_id=<BOOKING_ID> -v id_company=<ID_COMPANY> -f - > "$H007_BOOKING_FILE" <<'SQL'
SELECT to_jsonb(b) FROM public.hotel_bookings b WHERE b.id = :booking_id AND b.id_company = :id_company;
SQL
docker exec -i <DB_CONTAINER> psql -X -At -U <DB_USER> -d <DB_NAME> -v guest_id=<GUEST_ID> -v id_company=<ID_COMPANY> -f - > "$H007_GUEST_FILE" <<'SQL'
SELECT to_jsonb(g) FROM public.hotel_guests g WHERE g.id = :guest_id AND g.id_company = :id_company;
SQL
wc -l "$H007_BOOKING_FILE" "$H007_GUEST_FILE"      # one line each
```

The fingerprints (`<BOOKING_FP>`, `<GUEST_FP>`: `md5(row::text)` of each row), read-only:

```sh
docker exec -i <DB_CONTAINER> psql -X -At -U <DB_USER> -d <DB_NAME> -v booking_id=<BOOKING_ID> -v guest_id=<GUEST_ID> -v id_company=<ID_COMPANY> -f - <<'SQL'
SELECT 'booking_fp=' || md5(b::text) FROM public.hotel_bookings b WHERE b.id = :booking_id AND b.id_company = :id_company;
SELECT 'guest_fp=' || md5(g::text) FROM public.hotel_guests g WHERE g.id = :guest_id AND g.id_company = :id_company;
SQL
```

The scripts run on the machine that holds the private files, so they are run with the client `psql` pointing at the database (`PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` or a connection through the container with the files mounted read-only). Keep the paths **absolute** and the files in a private directory.

## 4. Steps (each needs the owner's go-ahead; on a copy first, then production)

All commands below use the same variables (`ARGS`), shown once:

```sh
ARGS="-X -v ON_ERROR_STOP=1 -v booking_id=<BOOKING_ID> -v guest_id=<GUEST_ID> -v id_company=<ID_COMPANY> -v guest_name=<GUEST_NAME> -v guest_notes=<GUEST_NOTES> -v booking_status=<BOOKING_STATUS> -v booking_total=<BOOKING_TOTAL> -v booking_notes_prefix=<BOOKING_NOTES_PREFIX> -v booking_fp=<BOOKING_FP> -v guest_fp=<GUEST_FP>"
```
(quote the values that contain spaces). **A missing or empty variable aborts the script with exit code 3 and changes nothing.**

1. **Tests in a throwaway container** (never against real data): `PGOPTIONS='-c h007.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H007_tests.sql` in an **empty** disposable PostgreSQL 15.4 database → every line `PASS`, ending with `H007 TESTS FINISHED`.
2. **Restored-copy rehearsal on the exact production image** (as in `H004_RUNBOOK.md`, section 4: restore the P6 dump into a throwaway container started from `<DB_IMAGE>`, with the image-id check line of that runbook): run the dry run, `-v rehearse=true`, `-v apply=true`, `H007_state_check.sql -v expect=applied`, `H007_rollback.sql -v apply=true`, `H007_state_check.sql -v expect=rolled_back`, and compare the fingerprints of both rows with section 3.
3. **Production dry run:** `psql $ARGS -f H007_remove_owner_test_rows.sql` → ends with `*** H007 DRY RUN: rolled back, nothing changed ***` and prints the plan (`bookings 21 -> 20`-style counts). **A dry run takes no table lock: its checks are a snapshot, not a guarantee.**
4. **Production rehearsal:** the same with `-v rehearse=true` → `*** H007 REHEARSAL: the full path ran and was rolled back ***`.
5. **Apply:** the same with `-v apply=true` → `*** H007 COMMITTED ***`. Then `psql -X -v ON_ERROR_STOP=1 -v booking_id=<BOOKING_ID> -v guest_id=<GUEST_ID> -v id_company=<ID_COMPANY> -v expect=applied -f H007_state_check.sql` → `STATE OK: applied`. A second apply says "already applied" and changes nothing.
6. **Vigilance comparison** (section 6).

## 5. What the scripts guard (all re-checked INSIDE the transaction; any failure aborts and changes nothing)

Both rows exist with that id **and** that tenant; the booking references that guest and matches status, total and notes prefix; the guest matches name and notes; both match their fingerprints; both private files equal the current rows; no other booking of the same company references the guest (and, as a read-only guard across companies, no booking of any company); no foreign key references `hotel_bookings`; no foreign key of another table references `hotel_guests`; no trigger and no rule on either table; a tenant that does not match is **not** treated as "already applied"; a partial state aborts. After the deletes the hash of every other row and the counts per company are compared; the only difference allowed is -1 and -1 in the tenant.

Tests that need one `psql` run per mode (run in a committed throwaway database, results in the change record): the end lines of the dry run, rehearsal and apply, the exit code with a missing variable, the rollback with a missing file, and the state check.

## 6. Vigilance comparison after the apply

Run the same three checks as the H004 vigilance block (database log for `null value in column "id_company"`, n8n error executions, rows per company) and compare the counts per company with the **H004 baseline minus 1 booking and minus 1 guest in the tenant `<ID_COMPANY>`**: every other number must be equal to the baseline. Record the new expected counts as the baseline for the next change (H005). No other check is needed: the change touches two rows and no code path.

## 7. Rollback

`H007_rollback.sql` re-inserts the two rows **exactly, with their original ids** (so no sequence moves), from the private export of section 3: the guest first, then the booking. It refuses (changes nothing) if a file is missing or empty, if either id already exists, if the files do not carry the ids and tenant given as variables, or if a restored row does not match its fingerprint.

```sh
export H007_BOOKING_FILE=<PRIVATE_DIR>/booking.json H007_GUEST_FILE=<PRIVATE_DIR>/guest.json
psql -X -v ON_ERROR_STOP=1 -v booking_id=<BOOKING_ID> -v guest_id=<GUEST_ID> -v id_company=<ID_COMPANY> -v booking_fp=<BOOKING_FP> -v guest_fp=<GUEST_FP> -f H007_rollback.sql                 # dry run
... -v rehearse=true -f H007_rollback.sql      # rehearsal
... -v apply=true -f H007_rollback.sql         # apply; then H007_state_check.sql -v expect=rolled_back
```
Order of rollbacks if ever needed: H007 (rows) first, then H005, H004, H003, H002 (structure). Keep the private export and the P6 dump until the owner decides; **never delete the export before the cleanup has been verified for a full vigilance cycle**.

## 8. What not to do

- Do not run it before section 2, P1. Do not run it with values copied from a chat or from a file of the repository.
- Do not edit the scripts to delete "one more row". They are written for exactly one booking and one guest.
- Do not run `H007_tests.sql` anywhere but an empty disposable database.
- Do not paste any row value, backup content or fingerprint in a pull request, an issue or a chat.

## 9. Known limits

- The live column names are **not verified** (the repository has no table definition); the script aborts if one is missing.
- A trigger or rule on either table makes the script abort on purpose (a delete could have side effects); the owner decides.
- The dry run takes no lock; the rehearsal and the apply take `ACCESS EXCLUSIVE` locks on both tables for the duration of the transaction (a few milliseconds on tables of this size) and give up after 5 s if a table is busy.
- The exactness of the restore depends on the export being taken with the command of section 3 (a JSON of the row); a file edited by hand fails the fingerprint check.

## 10. Lessons from the first application (2026-11-30)

- **No restored-copy rehearsal on the exact production image was run** (section 4, step 2). Only two test rows were deleted, and the guards were a full backup, the private export, and a transactional dry run and rehearsal on production. The rollback script was exercised **only on synthetic tables**, not against the real rows. Skip that stage only when the owner accepts it, as recorded here; the default for any larger cleanup stays the restored-copy rehearsal.
- **Read the exact values before passing them as variables.** The first dry run aborted on purpose ("Nothing was changed") because the guest notes had a trailing space: the guard compares the exact string. Check the length and the hex of each text value (`length(x)`, `encode(convert_to(x, 'UTF8'), 'hex')`, read-only) and pass exactly what the database holds, including leading and trailing spaces.
- **When the database port is not published**, the client `psql` cannot reach the database from the machine that holds the private files. Run the scripts **inside the database container**: copy the two private JSON files and the SQL files into it with `docker cp` (into a private directory such as `/tmp/<DIR>`), pass the paths with `docker exec -e H007_BOOKING_FILE=<PATH_IN_CONTAINER> -e H007_GUEST_FILE=<PATH_IN_CONTAINER>`, feed each script on standard input (`docker exec -i ... psql ... -f - < <SCRIPT>.sql`) and pass the variables with `-v`. Remove the copies from the container when the cleanup is verified, but keep the originals outside the container as described above.
