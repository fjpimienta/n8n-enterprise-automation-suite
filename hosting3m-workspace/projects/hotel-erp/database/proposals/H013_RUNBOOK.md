> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

# H013 runbook: audit log of the financial tables

Files: `H013_hotel_audit_log.sql`, `H013_rollback.sql`, `H013_state_check.sql`, `H013_tests.sql`, `workflows/06-dynamic-crud-engine/v5/v5-crud.json`. Nothing here was run against production; the SQL was tested only in a disposable PostgreSQL 16 container and the n8n code with the offline v5 tests.

## 1. What changes

| Layer | Change |
|---|---|
| Database | Table `hotel_audit_log` (append-only, `id_company` NOT NULL); functions `hotel_set_actor`, `hotel_audit_event`, `hotel_audit_row`, `hotel_audit_immutable`; four AFTER triggers named `trg_hotel_audit` on `hotel_booking_payments`, `hotel_cash_movements`, `hotel_expenses` and `hotel_bookings` (only `status`, `payment_status`, `amount_paid`, `total_amount`, `payment_method`); one `crud_models` row (SELECT/GETALL/GETONE, ADMIN only) |
| n8n | `v5-crud.json`: `Extract Auth Context` also returns `actor` (`data.user.user` of the verified token); `Build Query` wraps the tenant value of every tenant-scoped write in `hotel_set_actor(actor, role, tenant)`; `Model Allowlist` and `TENANT_COLUMN` serve `hotel_audit_log` |
| Cloudflare | WAF rule for `crud/v5/` must list the twelfth model, `hotel_audit_log` |
| Frontend | Not in this proposal (the "Bitácora" screen is a later PR). Without it nothing breaks: the log fills silently |

What is captured: who (`actor_email`, `actor_role`, `actor_source` = `GATEWAY` or `DB`), what (`table_name`, `record_id`, `action`), when (`occurred_at`), previous and new value of the tracked columns and the list of changed columns. Keys that look like secrets (password, token, secret, api key, authorization) are never stored. A change made directly in psql is still logged, as `DB:<role>`.

No fiscal calculation (IVA 16 %, ISH 2 %) and no existing column or row changes.

## 2. Order (do not reorder)

**Prerequisite:** H010 applied (H011 and H012 optional; they are not audited when they run before H013). H013 refuses to run otherwise.
**Clock rule:** do not apply within a minute of :00, :15, :30 or :45 (scheduled n8n jobs).

0. **Backup.** `pg_dump` of the production database to a file outside the repo (`chmod 600`).
1. **State check (read-only):** `psql -X -v ON_ERROR_STOP=1 -v expect=before -f H013_state_check.sql` → `before`.
2. **Dry run:** `psql -X -v ON_ERROR_STOP=1 -f H013_hotel_audit_log.sql` (rolls back). Read every NOTICE.
3. **Rehearsal** on a restored copy of the backup (never on production): `-v rehearse=true`, then `-v apply=true`, then run H013_tests.sql only in an EMPTY disposable database (`PGOPTIONS='-c h013.sandbox=yes'`).
4. **Apply on production:** `-v apply=true`. State check with `-v expect=applied`.
5. **Smoke test while n8n is still the OLD version:** in the ERP register a harmless change of a test booking of company 1 (the old gateway writes no actor, so the entry must appear as `DB:<role>` with `actor_source = 'DB'`). This proves the triggers work and that the old gateway is not broken by them. Counts only: `H013_state_check.sql` shows entries per company.
6. **n8n:** follow the workflow runbook of the root `CLAUDE.md` (backup, comparison with `main` by fingerprint, import, Save, Publish, download and compare). **Never import `v5-crud.json` as is** (sanitized template). Build the import file from the production export, copying only the `parameters` of the changed nodes (`Extract Auth Context`, `Build Query`, `Model Allowlist`) with `workflows/06-dynamic-crud-engine/v5/workflow_import_tools.py`, as in "Importing into production" of `workflows/06-dynamic-crud-engine/v5/README.md`. **n8n comes AFTER the database:** the new `Build Query` calls `hotel_set_actor()`, which exists only after step 4.
   - Verify what the token carries: `data.user.user` must be the person's login/email. If it is something else (e.g. a numeric id) stop and report it; the actor column would be useless.
   - Unauthenticated request → 403. Authenticated write as company 1 → succeeds and the entry shows `actor_source = 'GATEWAY'`, the real user and role.
7. **Cloudflare:** add `hotel_audit_log` to the WAF rule for `crud/v5/` (same list as the `Model Allowlist` node, twelve models).
8. **Day of watching:** compare n8n error executions and `n8n_error_logs` before and after; any `hotel_set_actor` error means a write reached the gateway without a valid token actor or role.

## 3. Rollback

- n8n first, if the problem is in the gateway: re-import the production backup of step 6, Save, Publish. The database stays.
- Database: `H013_rollback.sql` (dry run by default, then `-v apply=true`) drops only the four triggers and disables the model. The log table, its rows and the functions stay on purpose (the log is evidence; `hotel_set_actor` must remain while the new `Build Query` is published). Never run it while the new `Build Query` is published and then drop the functions.

## 4. Limits worth knowing

- `n8n_user` is a PostgreSQL superuser, so it could drop a trigger or the log. The protection is against the browser and against normal gateway use, not against a database superuser. Every `trg_hotel_audit` trigger is checked by `H013_state_check.sql` (`audit_triggers = 4`, verdict `applied`); run it after any maintenance.
- The log starts empty: changes made before H013 have no history.
- `hotel_bookings` entries cover only payment fields; guest data and room changes are not logged.

## 5. Reuse by period close (next proposal)

Period close will store the closed-through date in its own table (`id_company` NOT NULL, tenant-scoped) and call `hotel_audit_event(id_company, 'hotel_period_closes', <record>, 'PERIOD_CLOSE' | 'PERIOD_REOPEN', old, new)` so closing and every reopen land in this same log with the verified actor. The action list of `hotel_audit_log` already allows both values.
