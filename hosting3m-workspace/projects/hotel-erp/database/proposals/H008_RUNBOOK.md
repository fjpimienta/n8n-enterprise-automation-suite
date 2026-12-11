> ⛔ **DO NOT MERGE TO `main` UNTIL PARTS 1 AND 2 ARE COMPLETE** (database and the checks of this runbook, verified with their state checks).
> `main` is deployed automatically from the hosting panel (automatic mode). This change has no frontend and no n8n workflow change; the frontend does not depend on it.

# H008 runbook: same-company foreign key for `hotel_expenses.room_id`

Status: **proposed, not applied anywhere.** Files: `H008_expenses_room_same_company_fk.sql`, `H008_rollback.sql`, `H008_state_check.sql`.

## 1. Purpose, scope and expected effect

`hotel_expenses.room_id` has no foreign key today, so an expense could point to a room of another company or to a room that does not exist. H008 adds one composite foreign key `hotel_expenses_room_same_company_fkey` `(room_id, id_company)` -> `hotel_rooms (id, id_company)` (`MATCH SIMPLE`, `NO ACTION`, like the eight keys of H005), in two phases:

| Phase | Statement | Lock |
|---|---|---|
| `add` | `ADD CONSTRAINT ... NOT VALID` | `SHARE ROW EXCLUSIVE` on `hotel_expenses` and `hotel_rooms`: writes to both wait for a moment, reads never. From then on every new or changed row is checked. |
| `validate` | `VALIDATE CONSTRAINT` | `SHARE UPDATE EXCLUSIVE` on `hotel_expenses` and `ROW SHARE` on `hotel_rooms`: normal reads and writes continue. |

Nothing else changes: no column, row, index or other constraint. The unique constraint it needs (`hotel_rooms_id_id_company_key`) already exists (H005).

- **A legitimate flow cannot produce a cross-company expense:** the room of an expense comes from the rooms of the active company, and the gateway sets `id_company` from the verified session. The key only refuses anomalies.
- **A `NULL` `room_id` still passes** (expenses that are not tied to a room).
- **Physically deleting a room that still has expenses now fails** (`NO ACTION`); the application only deactivates rooms.
- **If the database ever rejects an expense (error 23503), the gateway answers HTTP 200 with `error:true`, and `createExpense` of the dashboard does not inspect that field, so the user could still see a success message.** Check the database log for `hotel_expenses_room_same_company_fkey` (section 6) instead of relying on the screen.

## 2. Prerequisites (the owner confirms each one)

1. The read-only queries of the preparation record return, per company, 0 expenses with a room that does not exist and 0 whose room belongs to another company, and the column types and constraints are the expected ones (the script checks them and aborts otherwise).
2. A restored copy on the exact production image (as in `H004_RUNBOOK.md`, section 4) is ready: run the whole sequence of section 3 on the copy first, with `CONT` set to the copy.
3. A recent database backup exists, and the definitions of the constraints of both tables are saved privately (outside the repository) before the apply: `pg_get_constraintdef` of every constraint of `hotel_expenses` and `hotel_rooms`.
4. **Clock rule:** apply away from the minutes :00, :15, :30 and :45 (the scheduled pre-reservation cleaner runs then).

```bash
CONT=<DB_CONTAINER>   # production. On the restored copy: the throwaway container
run() { docker exec -i "$CONT" psql -X -v ON_ERROR_STOP=1 -U <DB_USER> -d <DB_NAME> "$@" -f - ; }
```

## 3. Steps (each needs the owner's go-ahead; on the copy first, then production)

1. State check: `run -v expect=before < H008_state_check.sql`. Save the output (the fingerprint block is compared at every step).
2. Dry run of `add`: `run -v phase=add < H008_expenses_room_same_company_fk.sql`. Expect `every precondition holds` and `DRY RUN: rolled back, nothing changed`. It takes no lock.
3. Rehearsal of `add`: `run -v phase=add -v rehearse=true < H008_expenses_room_same_company_fk.sql`. It takes the lock and runs the whole path, then ends in `ROLLBACK`.
4. Apply `add`: `run -v phase=add -v apply=true < H008_expenses_room_same_company_fk.sql`. Expect `*** H008 COMMITTED ***`.
5. State check: `run -v expect=applied_not_valid < H008_state_check.sql`; the fingerprint equals the one of step 1.
6. Dry run and rehearsal of `validate` (same commands with `-v phase=validate`), then apply it: `run -v phase=validate -v apply=true < H008_expenses_room_same_company_fk.sql`. It may be done in the same session or later; it can be repeated.
7. State check: `run -v expect=validated < H008_state_check.sql`; the fingerprint equals the one of step 1.
8. Repeat the apply of both phases: each must say that there is nothing to do.

Any `ABORT` line means nothing was changed: read it before doing anything else.

## 4. Verification (read-only)

- `H008_state_check.sql` at each step (state, counts and fingerprint).
- Normal use of the dashboard: an expense with a room and an expense without a room are both saved (use the test company, not real hotel data).

## 5. Rollback

Rollback order: **H008 first**, then H005 if ever needed (the key depends on the unique constraint H005 created).

1. Dry run: `run < H008_rollback.sql` (expect `ROLLBACK DRY RUN: nothing changed`).
2. Drop: `run -v apply=true < H008_rollback.sql` (expect `*** H008 ROLLBACK COMMITTED ***`). It drops only this named constraint, valid or not valid, and never a row.
3. `run -v expect=rolled_back < H008_state_check.sql`; the fingerprint is still the same. A second rollback says `already rolled back`.

## 6. After the apply (watching)

- The count of database log lines containing `same_company_fkey` since the apply (the same check used for H005; count only, never paste the lines): it must be 0.
- Executions in error of the n8n workflows since the apply: no new workflow in error.
- The owner decides how long to watch; a rejected expense would appear in the first business day of real use.

## 7. Not verified here

- The live definition of `hotel_expenses` (the repository has none): the scripts check the types, nullability, constraints and triggers they assume and abort on any difference.
- The exact image and version of the production database (the restored-copy rehearsal covers it).
- That no writer outside the repository (a cron job, a report tool or a manual script) inserts expenses with a room of another company.
- The scripts were read through but **not run** against any database.
