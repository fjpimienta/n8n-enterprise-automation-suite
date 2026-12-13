> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

> ⚠️ **NO VOLVER A EJECUTAR H010, H013 NI H014 DESPUÉS DE H016** (ni H015 si se aplicó). Sus precondiciones rechazan cualquier trigger desconocido y abortan (nunca dañan datos, pero fallan).
> Sus `state_check` siguen funcionando: H016 usa sus propios nombres (`trg_hotel_h016_*`). Si hubiera que repetir uno de ellos, primero `H016_rollback.sql`.

# H016 runbook: mandatory reason when the payment method of an expense is corrected

Files: `H016_expense_method_corrections.sql`, `H016_rollback.sql`, `H016_state_check.sql`, `H016_tests.sql`, `workflows/06-dynamic-crud-engine/v5/v5-crud.json`, `workflows/06-dynamic-crud-engine/v5/tests/test_hotel_h016_models.mjs`. **Nothing here was run against production.** The SQL was tested only in a disposable `postgres:15.4` container (`H016_tests.sql`) and the gateway nodes with the offline v5 tests (`npm test` in `workflows/06-dynamic-crud-engine/v5/tests`).

Preconditions: H010 to H014 applied in production (reported by the owner on 2026-12-12); company 1 closed through 2026-10-31 (H014). H015 is **not** required by this code, but the reconciliation screen that hosts the new button is part of the H015 release, so deploy H015 first (or together, in order).

## 1. The problem and the decision

Expenses can be updated through the v5 gateway (`UPDATE` is ADMIN only) and H013 audits before and after, but no reason is captured. Worse, `INSERT` is allowed for EDITOR and the gateway insert is an **upsert** (`ON CONFLICT (id) DO UPDATE ... WHERE id_company = <token company>`): an EDITOR can overwrite `payment_method` of an existing expense by inserting with an existing id, bypassing the ADMIN-only update. A frontend-only check would not stop either path.

Decision: the database owns the rule.

| Layer | Change |
|---|---|
| Database (H016) | `hotel_expense_method_corrections`: append-only, `id_company NOT NULL`, composite FK `(expense_id, id_company)` to `hotel_expenses (id, id_company)`; `old_method` computed by the database (never the client), `reason` min 5 characters (trigger with a clear code and a CHECK as backstop), `expense_date` copied from the expense, actor from `hotel_set_actor` (ADMIN of the same company only), refuses a no-op and a `DELETED` expense; H014 period guard on `expense_date` (`PERIOD_CLOSED`); H013 audit on every correction. `trg_hotel_h016_method_guard` on `hotel_expenses`: `BEFORE UPDATE` refuses any change of `payment_method` (`EXPENSE_METHOD_USE_CORRECTION`) for **all roles including ADMIN**, on a direct UPDATE and on the DO UPDATE branch of the upsert. View `vw_expenses_effective` (deleted expenses left out). `UNIQUE (id, id_company)` on `hotel_expenses` if no equivalent unique index exists. One `crud_models` row: SELECT for `ADMIN,EDITOR` (so every screen shows the same effective method), INSERT/UPDATE/DELETE roles `ADMIN`, operations `SELECT, INSERT, GETALL, GETONE` only (no UPDATE, no DELETE) |
| n8n | `v5-crud.json`: `Model Allowlist` serves the new model (15 -> 16); `Build Query` `TENANT_COLUMN` maps it to `id_company`; `Normalize Data` maps the `EXPENSE_METHOD_*` codes and the two `hotel_emc_*` constraint names to short Spanish messages |
| Cloudflare | the WAF rule for `crud/v5/` must list exactly the same sixteen models as the `Model Allowlist` |
| Frontend | `/dashboard/conciliacion` (ADMIN only) gets "Gastos recientes" with a "Corregir método" form (reason mandatory). `ReportService.getRawExpensesForReport` applies the effective method, so the ledger (Efectivo = CASH; Transferencia and Tarjeta Corp = BANK), the daily report and the reconciliation all agree. Deleted or not approved expenses are still ignored, as before. The client validates for a good message; the database decides |

**Not changed on purpose:** the expense row and its method (the effective method is the newest correction), booking payment corrections (H015), every other column of `hotel_expenses` (amount and description edits keep working through update and upsert), any existing row. A fingerprint of `hotel_expenses` and of the other `crud_models` rows is compared inside the transaction.

**Behavior to know before applying:**
- After H016 nobody can change `payment_method` of an existing expense except through a correction, including a DBA tool that uses plain `UPDATE`. A deliberate fix needs `ALTER TABLE hotel_expenses DISABLE TRIGGER trg_hotel_h016_method_guard` inside a transaction (H013 still audits the update). The first method of a legacy expense with a NULL method is also set through a correction (`old_method` stays NULL).
- A hard `DELETE` of an expense that has corrections is refused by the foreign key; expenses are removed with `status = 'DELETED'` as today. A correction of a deleted expense is refused (`EXPENSE_METHOD_DELETED`).
- EDITOR can read the corrections (reason and who corrected) of their own company only. The audit log stays ADMIN only.
- TODO(verify): the live `hotel_expenses` columns match the preconditions (`id` and `id_company` integer, `id_company NOT NULL`, `payment_method`, `expense_date`, `status`); the script aborts before changing anything if not. Confirm against production with the state check; the repo's schema files are not a source of truth.

## 2. Order (do not reorder)

**Clock rule:** do not apply within a minute of :00, :15, :30 or :45 (scheduled n8n jobs).

0. **Backup.** `pg_dump` of the production database to a file outside the repo (`chmod 600`). Keep the fingerprint of the state checks.
1. **State check (read-only):** `psql -X -v ON_ERROR_STOP=1 -v company=1 -v expect=before -f H016_state_check.sql` -> `before`. **Read the section "LIVE crud_models ROW OF hotel_expenses" of its output and compare it with the expected values printed there (the row is not versioned in the repo): if it differs, STOP and tell the owner before going on.** Also `H013_state_check.sql` and `H014_state_check.sql` with `-v expect=applied`.
2. **Dry run:** `psql -X -v ON_ERROR_STOP=1 -f H016_expense_method_corrections.sql` (default mode, ends in ROLLBACK). Read every NOTICE: it says whether it would add `UNIQUE (id, id_company)`.
3. **Rehearsal** on a restored copy of the backup (never on production): `-v rehearse=true`, then `-v apply=true`, then `H016_state_check.sql -v expect=applied`, then the checks of section 4 on that copy.
4. **ROLLBACK dry run of the apply path on production:** repeat step 2 with `-v rehearse=true` (runs the full path inside the transaction and rolls back). It must end with `H016 REHEARSAL`.
5. **Apply (COMMIT):** `-v apply=true`. Then `H016_state_check.sql -v company=1 -v expect=applied`: `corrections = 0`, `guard_triggers = 3`, `evidence_triggers = 3`, `models_enabled = 1`. The `UNIQUE (id, id_company)` is added under a short `SHARE ROW EXCLUSIVE` lock on `hotel_expenses` (lock timeout 5 s).
6. **n8n (Part 2):** follow the workflow runbook of the root `CLAUDE.md`: backup of production (**⋯ -> Download**, `chmod 600`), compare with `main` by name, `parameters` and `connections`, then with `develop`. Expected changed nodes: `Model Allowlist`, `Build Query` (only the `TENANT_COLUMN` map) and `Normalize Data` (only the `H016_MESSAGES` block and its branch). **Never import `v5-crud.json` as is** (sanitized template: `REPLACE_ME` credential ids and `errorWorkflow`, `webhookId` null): build the file from the production export with `workflow_import_tools.py`. Save, Publish, download and compare again (`No differences.`). Behavior check: an unauthenticated request must return 403 with clean JSON; an ADMIN `getall` of `hotel_expense_method_corrections` must return `data: [{}]` (empty) or the rows of company 1 only.
7. **Cloudflare:** add `hotel_expense_method_corrections` to the rule "Block v5 CRUD except hotel models" (16 models, identical to the allowlist).
8. **Frontend:** only now merge to `main`, and only if steps 5, 6 and 7 are verified.

## 3. Rollback

- Frontend: revert the commit (the screens go back to the original method; corrections already written stay in the table).
- n8n: re-import the backup of step 6 (Save, Publish).
- Database: `H016_rollback.sql` (dry run by default, then `-v apply=true`). It drops ONLY the three guard triggers (`trg_hotel_h016_method_guard`, `trg_hotel_h016_corr_before`, `trg_hotel_h016_period_guard`) and sets `allowed_ops = '{}'` on the model. The table, rows, view, unique constraint, audit trigger and append-only triggers stay (the history is evidence). **After it, `payment_method` can be changed directly again with no reason.**

## 4. Checks on the restored copy (use a test company, never company 1)

1. As ADMIN, `UPDATE hotel_expenses SET payment_method = ...` fails with `EXPENSE_METHOD_USE_CORRECTION`; the same for `INSERT ... ON CONFLICT (id) DO UPDATE` as EDITOR; `UPDATE ... SET amount = ...` still works.
2. A correction with a 3-character reason fails (`EXPENSE_METHOD_REASON_REQUIRED`); a correction of an expense dated on or before the closed-through date fails with `PERIOD_CLOSED`; a valid one writes one row in `hotel_expense_method_corrections` and one in `hotel_audit_log` with the actor from the token.
3. EDITOR cannot insert a correction; a correction of an expense of another company fails; `UPDATE` or `DELETE` on the corrections table fails.
4. In the reconciliation screen (`/dashboard/conciliacion`, ADMIN): correct a test expense from Efectivo to Transferencia with a reason; the badge "corregido (era Efectivo)" appears and the bank balance goes down by the amount while the cash balance goes up.

## 5. Pending (not part of H016)

- TODO(verify, confirm in production BEFORE applying): the live `crud_models` row of `hotel_expenses` (reported by the owner: ops SELECT/INSERT/UPDATE/DELETE/GETONE/GETALL; select `ADMIN,EDITOR`; insert `ADMIN,EDITOR`; update `ADMIN`; delete `ADMIN`; default filter `status != 'DELETED'`) is not versioned in the repo.
- **Separate pending item (owner decision 2026-12-13, NOT part of H016):** an EDITOR can still overwrite amount, description or status of an existing expense of the same company through the gateway upsert (insert with an existing id). It will be handled later as its own permissions change with its own tests. H016 closes the `payment_method` hole only.
