> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

> ⚠️ **NO VOLVER A EJECUTAR H010, H013 NI H014 DESPUÉS DE H015.** Sus precondiciones rechazan cualquier trigger desconocido y abortan (nunca dañan datos, pero fallan).
> Sus `state_check` siguen funcionando: H015 usa sus propios nombres (`trg_hotel_h015_*`). Si hubiera que repetir uno de ellos, primero `H015_rollback.sql`.

# H015 runbook: bank and cash reconciliation (opening balances, payment method corrections)

Files: `H015_bank_cash_reconciliation.sql`, `H015_rollback.sql`, `H015_state_check.sql`, `H015_tests.sql`, `workflows/06-dynamic-crud-engine/v5/v5-crud.json`. **Nothing here was run against production.** It was tested only in a disposable `postgres:15.4` container (`H015_tests.sql`) and with the offline v5 tests (`npm test` in `workflows/06-dynamic-crud-engine/v5/tests`).

Preconditions (verified by the owner on 2026-12-12): H010 to H014 applied in production; company 1 closed through 2026-10-31; `vw_booking_payment_drift` returns 0 rows for company 1. Tenant: company 1, the real hotel. Tracking starts 2027-01-01.

## 1. What changes

| Layer | Change |
|---|---|
| Database (H015) | `hotel_cash_tracking` (start date per company; company 1 = 2027-01-01); `hotel_payment_method_corrections` (append-only, audited, period-guarded); view `vw_booking_payments_effective`; `UNIQUE (id, id_company)` on `hotel_booking_payments`; two NULLABLE informational columns `card_surcharge` and `fee` (nothing fills them, not gateway-writable); OPENING rules on `hotel_cash_movements` (one per account, dated exactly on the start date, ADMIN only); the amount check of `hotel_cash_movements` is relaxed to `amount <> 0 OR type = 'OPENING'` so an account can open at 0.00; two `crud_models` rows |
| n8n | `v5-crud.json`: `Model Allowlist` serves the two new models (13 -> 15); `Build Query` `TENANT_COLUMN` maps both to `id_company`; `Normalize Data` maps the `OPENING_*` and `CORRECTION_*` codes to short Spanish messages |
| Cloudflare | the WAF rule for `crud/v5/` must list exactly the same fifteen models as the `Model Allowlist` |
| Frontend | `/dashboard/conciliacion` (ADMIN only): bank and cash from the start date, opening form, deposits and withdrawals, payment method correction |

**Decisions recorded (owner, 2026-12-12):** NO floor trigger on `hotel_cash_movements` (the existing ledger and its deposit/withdrawal button keep working until 2026-12-31; the new view ignores everything before the start date); "deposit" is a payment to the bank, equivalent to `transfer`, no new method; corporate card expenses count as BANK; the 5% card commission is NOT designed here (option B: net amount, the guest pays the surcharge on top; the fee base is pending the accountant); no tax switch table (a pure function in the frontend only).

**Not changed on purpose:** `hotel_bookings.payment_method`, payments, expenses, any existing row. A fingerprint of payments (without the two new columns), movements and the other `crud_models` rows is compared inside the transaction.

## 2. Order (do not reorder)

**Clock rule:** do not apply within a minute of :00, :15, :30 or :45 (scheduled n8n jobs).

0. **Backup.** `pg_dump` of the production database to a file outside the repo (`chmod 600`). Keep the fingerprint of the state checks.
1. **State checks (read-only):** `psql -X -v ON_ERROR_STOP=1 -v company=1 -v expect=before -f H015_state_check.sql` -> `before`. Also confirm H013/H014 `-v expect=applied` and `H010_state_check.sql -v company=1 -v expect=applied` with `drift_rows = 0`.
2. **Dry run:** `psql -X -v ON_ERROR_STOP=1 -v company=1 -v start_date=2027-01-01 -f H015_bank_cash_reconciliation.sql` (default mode, ends in ROLLBACK). Read every NOTICE.
3. **Rehearsal** on a restored copy of the backup (never on production): `-v rehearse=true`, then `-v apply=true`, then `H015_state_check.sql -v expect=applied`, then the checks of section 4 on that copy.
4. **ROLLBACK dry run of the apply path on production:** repeat step 2 with `-v rehearse=true` (runs the full path inside the transaction and rolls back). It must end with `H015 REHEARSAL`.
5. **Apply (COMMIT):** `-v apply=true`. Then `H015_state_check.sql -v company=1 -v expect=applied`: `tracking_start = 2027-01-01`, `openings = 0`, `corrections = 0`, `drift_rows = 0`.
6. **n8n (Part 2):** follow the workflow runbook of the root `CLAUDE.md`: backup of production (**⋯ -> Download**, `chmod 600`), compare with `main` by name, `parameters` and `connections`, then with `develop`. Expected changed nodes: `Model Allowlist`, `Build Query` (only the `TENANT_COLUMN` map) and `Normalize Data`. **Never import `v5-crud.json` as is** (sanitized template: `REPLACE_ME` credential ids and `errorWorkflow`, `webhookId` null): build the file from the production export with `workflow_import_tools.py`. Save, Publish, download and compare again (`No differences.`). Behavior check: an unauthenticated request must return 403 with clean JSON; an ADMIN `getall` of `hotel_cash_tracking` must return one row.
7. **Cloudflare:** add `hotel_cash_tracking` and `hotel_payment_method_corrections` to the rule "Block v5 CRUD except hotel models".
8. **Frontend:** only now merge to `main`, and only if steps 5, 6 and 7 are verified.

## 3. Rollback

- Frontend: revert the commit.
- n8n: re-import the backup of step 6 (Save, Publish).
- Database: `H015_rollback.sql` (dry run by default, then `-v apply=true`). It first checks that no `OPENING` row with amount 0.00 exists (if one does, it **aborts before changing anything**, with a clear message). Then it drops ONLY the guard triggers, restores the original amount check of `hotel_cash_movements` (`amount <> 0`) and sets `allowed_ops = '{}'` on the two models. Tables, rows, columns, the view, the audit trigger and the append-only triggers stay (the history is evidence); everything that existed before H015 is back as it was.

## 4. Checks on the restored copy (use a test company, never company 1)

1. `OPENING` dated 2027-01-02 -> `OPENING_DATE_MISMATCH`; dated 2027-01-01 works once per account; a second one -> `OPENING_EXISTS`.
2. A `hotel_cash_movements` row dated 2026-12-20 still inserts (no floor trigger).
3. A correction with a 3-character reason fails; a correction of a payment dated on or before the closed-through date fails with `PERIOD_CLOSED`; a valid one writes one row in `hotel_payment_method_corrections` and one in `hotel_audit_log` with the actor from the token.
4. `UPDATE` or `DELETE` on `hotel_payment_method_corrections` fails.

## 5. Pending (not part of H015)

- Card commission: columns exist and are NULL; the fee base (5% of the price = 25, or of the amount charged = 26.25) is an accountant decision. Until then the gateway does not accept the two fields.
- Tax switch (prices with or without IVA/ISH): see `docs/changes/2026-12-12_bank-cash-reconciliation.md` for every calculation that assumes "prices include tax".
- Mandatory reason on expense payment method corrections: see `H016_RUNBOOK.md` (separate proposal, not applied).
