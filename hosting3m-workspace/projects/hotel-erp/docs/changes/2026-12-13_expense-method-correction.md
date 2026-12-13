# 2026-12-13 — Mandatory reason when correcting an expense payment method (hotel-erp), branch `feat/hotel-erp-expense-method-correction`

**Not merged. Not pushed. Nothing applied or imported anywhere.** Requires database (H016) and n8n first: see `database/proposals/H016_RUNBOOK.md` (it opens with the "do not merge to `main`" box).

## What it does
- A change of `hotel_expenses.payment_method` now needs a reason of at least 5 characters and is recorded in an append-only, audited table (`hotel_expense_method_corrections`), ADMIN only, refused in a closed period (`PERIOD_CLOSED`).
- The database is the control, not the screen: a `BEFORE UPDATE` guard on `hotel_expenses` refuses any direct change of `payment_method` for every role (including ADMIN), also through the gateway upsert (`INSERT ... ON CONFLICT (id) DO UPDATE`), which today lets an EDITOR overwrite the method of an existing expense.
- Amount, description and status edits of an expense keep working as today. A new expense still chooses its method on insert.
- Screen: `/dashboard/conciliacion` (ADMIN) lists recent approved expenses with a "Corregir método" form (reason mandatory, Spanish messages, a refusal is never shown as success).
- Every reader of expenses (`ReportService.getRawExpensesForReport`: ledger, daily report, reconciliation) gets the **effective** method. Mapping unchanged: Efectivo = CASH; Transferencia and Tarjeta Corp = BANK. Deleted or not approved expenses are still ignored.

## Verified
- `H016_tests.sql` passes in a disposable `postgres:15.4` container (state check, dry run, rehearsal, apply, idempotent re-run, rollback exercised there).
- v5 gateway (repo copy only): `npm test` in `workflows/06-dynamic-crud-engine/v5/tests` passes; the new `test_hotel_h016_models.mjs` runs the real H016 guard against the real `Build Query` upsert (EDITOR insert-with-existing-id and ADMIN update are refused; other columns still work; a spoofed `id_company` is ignored).
- Frontend: 516 Vitest tests pass (32 new: logic, service, report service, component); `ng build hotel-erp --configuration=production` OK.

## Decisions (owner, 2026-12-13)
- The corrections model is readable by `ADMIN,EDITOR` (same as `hotel_expenses`) so an EDITOR's daily report shows the same effective method; insert stays ADMIN only.
- The `hotel_expenses` `crud_models` row is not versioned: H016 keeps aborting without changes when the table does not match, and `H016_state_check.sql` and the runbook say to confirm that row in production before applying.

## Pending, NOT part of H016 (separate item)
- **EDITOR upsert on expenses.** The gateway insert is an upsert, so an EDITOR can still overwrite amount, description or status of an existing expense of the same company by inserting with an existing id. H016 only closes `payment_method`. Handle it later as its own permissions change, with its own tests.
