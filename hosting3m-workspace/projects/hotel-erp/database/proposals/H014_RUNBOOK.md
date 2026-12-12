> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

# H014 runbook: period close (months closed through 2026-10-31)

Files: `H014_period_close.sql`, `H014_rollback.sql`, `H014_state_check.sql`, `H014_tests.sql`, `workflows/06-dynamic-crud-engine/v5/v5-crud.json`. Nothing here was run against production; the SQL was tested only in a disposable PostgreSQL 16 container.

## 1. What changes

| Layer | Change |
|---|---|
| Database | Table `hotel_period_closes` (append-only history of CLOSE/REOPEN, `id_company` NOT NULL); functions `hotel_closed_through`, `hotel_period_guard`, `hotel_period_close_row`, `hotel_period_immutable`; three BEFORE triggers `trg_hotel_period_guard` on `hotel_booking_payments` (`paid_at`), `hotel_cash_movements` (`movement_date`) and `hotel_expenses` (`expense_date`); one `crud_models` row (ADMIN only) |
| n8n | `Model Allowlist` and `TENANT_COLUMN` serve `hotel_period_closes` (`Build Query` already passes the verified actor and role through `hotel_set_actor`, from H013) |
| Cloudflare | WAF rule for `crud/v5/` must list the thirteenth model, `hotel_period_closes` |
| Frontend | None in this proposal. The ADMIN screen "Cierre de periodos" (`/dashboard/cierres`) is a later, frontend-only PR: see section 7 |

Rules enforced by the database, for every client including psql: a row dated on or before the closed-through date of ITS company cannot be inserted, changed, moved into that range or deleted (error `PERIOD_CLOSED`); only the ADMIN role can close or reopen; a close moves forward to the last day of a COMPLETED month (Mexico City); a reopen moves backward (or to NULL) and needs a reason of at least 5 characters; every close and reopen is written to `hotel_audit_log` as `PERIOD_CLOSE` / `PERIOD_REOPEN` with old and new date, reason and actor. Dates are compared as calendar days (`expense_date` is a `timestamp without time zone`, nullable in production, default `now()`), so `2026-10-31 23:59` is inside a period closed through 2026-10-31. A row with a NULL date can not be placed in any period: once a company has a closed period it can not be inserted, changed or deleted (`PERIOD_DATE_REQUIRED`), and a date can not be set to NULL. Production check on 2026-12-12 (owner-reported): 799 expenses, all company 1, 0 NULL dates, range 2026-02-01 to 2026-12-11. `hotel_bookings` payment fields are NOT frozen (late collections update `amount_paid` of old bookings); the drift view keeps reporting differences.

## 2. Order (do not reorder)

**Prerequisites:** H010, H011, H012 and H013 applied and verified. H011 and H012 insert collections and entries dated before the cut-off, so they MUST run before the first close.
**Clock rule:** do not apply within a minute of :00, :15, :30 or :45.

0. **Backup:** `pg_dump` outside the repo (`chmod 600`).
1. **State check (use `expect=before` now; `expect=applied` only after step 4):** `psql -X -v ON_ERROR_STOP=1 -v expect=before -f H014_state_check.sql`. Read the GUARDED COLUMNS section: `rows_with_null_date` must be 0 for all three tables (or you decide what to do with those rows before closing); PREREQUISITES must show H013 objects as `t` → `before`. Also `H013_state_check.sql -v expect=applied`.
2. **Dry run:** `psql -X -v ON_ERROR_STOP=1 -f H014_period_close.sql`.
3. **Rehearsal** on a restored copy: `-v rehearse=true`, then `-v apply=true`, then the first-close step of section 3 on that copy, and try one write dated October (must fail with `PERIOD_CLOSED`) and one dated November (must work).
4. **Apply on production:** `-v apply=true`; state check `-v expect=applied`. No period is closed yet: nothing changes for users.
5. **n8n:** import changes of `Model Allowlist` and `Build Query` as in H013 (production export, changed `parameters` only, `workflow_import_tools.py`; never the template).
6. **Cloudflare:** add `hotel_period_closes` to the WAF rule (13 models).
7. **First close** (section 3). Then check the Caja y gastos totals for November and December: they must not move.

## 3. First close, through 2026-10-31 (a separate, reviewed step)

Run as one transaction in psql, after step 4, and only with the owner's go-ahead. The settings below are what the gateway sets from the verified token; here they are set by hand and must name the owner and company 1.

```sql
BEGIN;
SELECT set_config('hotel.actor_email', '<owner login>', true), set_config('hotel.actor_role', 'ADMIN', true), set_config('hotel.actor_company', '1', true);
INSERT INTO hotel_period_closes (id_company, action, closed_through, reason) VALUES (1, 'CLOSE', DATE '2026-10-31', 'Period closed through October 2026');
SELECT id, action, closed_through, previous_closed_through, actor_email FROM hotel_period_closes WHERE id_company = 1 ORDER BY id DESC LIMIT 1;
SELECT action, new_values FROM hotel_audit_log WHERE action = 'PERIOD_CLOSE' ORDER BY id DESC LIMIT 1;
-- check both rows above, then COMMIT; otherwise ROLLBACK;
```

Company 1 is the hotel's company (verified in production data, root `CLAUDE.md`). If the tenant is ever ambiguous, stop and ask.

## 4. Reopen (exceptional, always logged)

Same shape with `action = 'REOPEN'`, a `closed_through` EARLIER than the current one (or `NULL` to open everything) and a real reason. Make the correction, then close again through the same month end. The log keeps who reopened, when, why, the old and the new date.

## 5. Rollback

- `H014_rollback.sql` (dry run by default, then `-v apply=true`) drops only the three guard triggers (closed periods become writable again) and disables the model. History, rows and functions stay.
- n8n: re-import the production backup of the previous import.

## 6. Limits worth knowing

- `n8n_user` is a PostgreSQL superuser and could drop a trigger or the history. The protection is against the browser and normal use; `H014_state_check.sql` (`guard_triggers = 3`) detects a dropped trigger, so run it after any maintenance.
- A direct psql session can set `hotel.actor_role` to ADMIN by hand (as section 3 does). The database cannot tell a real owner from a superuser, but every close and reopen is logged either way.
- Reports and PDFs are not changed: closing does not alter any amount, IVA 16 % or ISH 2 % calculation; it only prevents later edits.

## 7. Screen "Cierre de periodos" (frontend only)

`/dashboard/cierres` (ADMIN route guard; sidebar and `next` menu entry hidden for other roles). It needs nothing new in the database or n8n: only H014 applied and `hotel_period_closes` served by `v5/CRUD` (already the case in production). If the model is not served the screen shows "aún no está habilitado" and writes nothing.

- **Reads** `getall` on `hotel_period_closes` with no company in the body; the gateway scopes by the token. The screen refuses to render if there is no active company or if any row belongs to another company (fail closed).
- **Writes** `insert` with only `action`, `closed_through` and `reason`. Company, actor and role come from the verified token through `hotel_set_actor`; the database checks ADMIN, month end, completed month, forward/backward and the 5-character reopen reason. The screen mirrors those rules only to explain mistakes early.
- Postgres refusals arrive as HTTP 200 with `error: true` and a stable `PERIOD_*` code; the screen maps the code to a Spanish message and never shows a success for them.
- **Order:** nothing to deploy first. Validate on the test company (12, not closed): close a month, try a write dated in it (must show the `PERIOD_CLOSED` message), reopen with a reason, confirm both rows in the history and in `Bitácora`. Do NOT test on company 1 (real hotel, closed through 2026-10-31) except by reading the history.
- **Rollback:** revert the frontend commit. History rows are append-only and stay.
