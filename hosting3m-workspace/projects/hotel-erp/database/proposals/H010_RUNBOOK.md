> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

# H010 runbook: cash ledger (payments per booking, cash movements, per-account balances)

Files: `H010_hotel_cash_ledger.sql`, `H010_rollback.sql`, `H010_state_check.sql`, `H010_tests.sql`, `H011_backfill_booking_payments.sql`, `H012_reconciliation_entries.sql`, `workflows/06-dynamic-crud-engine/v5/v5-crud.json`. Nothing here was run against production; it was only tested in a disposable `postgres:15.4` container and with the offline v5 tests.

## 1. What changes

| Layer | Change |
|---|---|
| Database (H010) | `UNIQUE (id, id_company)` on `hotel_bookings`; tables `hotel_booking_payments` and `hotel_cash_movements`; view `vw_booking_payment_drift`; two `crud_models` rows (insert-only, no UPDATE/DELETE) |
| Database (H011) | One approximated payment per collected booking of company 1 (`date_source` = `APPROXIMATED_CHECK_IN` / `APPROXIMATED_CREATED_AT`) |
| Database (H012) | Two derived rows: calibration transfer and reconciliation adjustment (cut-off 2026-12-10, real BANK and CASH balances supplied by the owner) |
| n8n | `v5-crud.json`: `Model Allowlist` serves the two new models; `Build Query` `TENANT_COLUMN` maps both to `id_company` |
| Cloudflare | WAF rule for `crud/v5/` must list exactly the same eleven models as the `Model Allowlist` |
| Frontend | payments are written first, then `amount_paid`; Bank/Cash cards, deposit/withdrawal form, drift warning, PDF section |

No fiscal calculation (IVA 16 %, ISH 2 %) and no existing column changes. The frontend falls back to the phase 1 rule while the models are not served, so each part can be verified before the next.

## 2. Order (do not reorder)

**Clock rule:** do not apply within a minute of :00, :15, :30 or :45 (scheduled n8n jobs).

0. **Backup.** `pg_dump` of the production database to a file outside the repo (`chmod 600`). Record the fingerprint printed by the state check.
1. **State check (read-only):** `psql ... -v company=1 -v expect=before -f H010_state_check.sql` → `before`.
2. **Dry run:** `psql -X -v ON_ERROR_STOP=1 -f H010_hotel_cash_ledger.sql` (default mode: rolls back). Read every NOTICE.
3. **Rehearsal** on a restored copy of the backup (or a disposable container), never on production: `-v rehearse=true`, then `-v apply=true`, then `H011` and `H012` with the same flags.
4. **Apply H010:** `-v apply=true`. State check with `-v expect=applied`.
5. **H011 dry run, then apply** (`-v company=1`; the QA test tenant of H001 is never touched). Review the printed candidate groups (by date source and method) before `-v apply=true`. State check: `drift_rows = 0`.
6. **n8n (Part 2):** follow the workflow runbook of the root `CLAUDE.md` (backup of production, comparison with `main` by fingerprint, import, Save, Publish, download and compare). **Never import `v5-crud.json` as is:** it is a sanitized template (credential ids and `errorWorkflow` are `REPLACE_ME`, `WebhookCRUD` `webhookId` is `null`). Build the import file from the production export, copying only the `parameters` of the changed nodes (`Model Allowlist`, `Build Query`) with `workflows/06-dynamic-crud-engine/v5/workflow_import_tools.py`, and verify it as described in the "Importing into production" section of `workflows/06-dynamic-crud-engine/v5/README.md` (done this way on 2026-12-12). An unauthenticated request must answer 403; an authenticated `getall` of `hotel_booking_payments` must answer with rows of company 1 only.
7. **Cloudflare:** add `hotel_booking_payments` and `hotel_cash_movements` to the WAF rule for `crud/v5/` (see section 4).
8. **Frontend:** only now merge to `main` (parts 1 and 2 verified). Open "Caja y gastos": the totals must equal phase 1 (no ledger entries yet, so no per-account balances).
8b. **H011 catch-up (required):** between step 5 and the frontend deploy the old screens kept changing `amount_paid` without payment rows. Right after the deploy run H011 again (dry run, then `apply=true`): it adds only the DIFFERENCE between each booking's collected amount and the sum of its payments. Then `drift_rows` must be 0 before step 9.
9. **H012 reconciliation** (after the frontend works and the H011 catch-up of step 8b shows `drift_rows = 0`), cut-off 2026-12-10. **Reference snapshot only (do not force these values):** the transfer and adjustment computed on the production dump of 2026-12-12 06:23 are kept by the owner outside this public repository (one expense created after an earlier run is real, confirmed by the owner). The figures move whenever expenses or bookings dated up to the cut-off are added or changed.
   1. **Dry run WITHOUT `expect_*`** (it rolls back): `-v company=1 -v cutoff=2026-12-10 -v bank=<BANK_BALANCE> -v cash=<CASH_BALANCE>` (the owner's real balances at the cut-off). Note the printed calibration transfer (T), reconciliation adjustment (A) and the computed BANK / CASH / TOTAL.
   2. **Compare T and A with the snapshot.** If they are equal, continue. If they differ, **stop**: do not continue and do not edit anything to make it match. Explain the difference first and record it in the PR: new or edited expenses dated up to the cut-off, new or edited bookings or payments dated up to the cut-off, or a rule problem in H011/H012 (check `H010_state_check.sql` `drift_rows`, the `date_source` split and a restored copy).
   3. **Only then** set `-v expect_transfer=<T> -v expect_adjustment=<A>` to the values PRINTED in step 1 (not the snapshot) and run the dry run again: it must not abort and must print the same values.
   4. **Apply** with the same command plus `-v apply=true`. Afterwards the BANK/CASH cards show the real balances at 2026-12-10, with the adjustment as its own visible line (derived rows flagged).
   Scripts must come from commit `7925273c` or later: `created_at` is `timestamp without time zone` stored in UTC and H011 converts it as `((created_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City')::date`; an earlier H011 shifts some advances by one day and changes the H012 figures.

## 3. Verification and rollback

- After each step run `H010_state_check.sql`; the drift view must stay at 0 rows after the frontend is live. A row there means a payment and `amount_paid` disagree (the payment is written first, so money is never lost).
- **Rollback of data/gateway:** `H010_rollback.sql` (`-v apply=true`) sets `allowed_ops = '{}'` on both models: the gateway answers 403 "Operación no permitida" and the frontend treats that (like 404 / `MODEL_NOT_ALLOWED`) as "ledger not served" and returns to the phase 1 rule. It never drops a table and never deletes a row. Re-import the n8n backup of step 6 to restore the previous allowlist.
- **Frontend rollback:** revert the merge on `main`; data written by the new code stays (immutable by design) and is ignored by the old code.

## 4. What the owner must change outside the repository

1. **Cloudflare WAF rule "Block v5 CRUD except hotel models" for `crud/v5/`:** it lists each allowed model path, so every new model must be added there (the public path is `/webhook/<webhookId>/crud/v5/<model>`, where `webhookId` is the workflow's, not in the template). The allowed model list must match the `Model Allowlist` node exactly: `hotel_guests`, `hotel_bookings`, `hotel_reviews`, `hotel_expenses`, `hotel_rooms`, `hotel_room_inspections`, `hotel_maintenance_tickets`, `hotel_assets`, `hotel_capital`, **`hotel_booking_payments`**, **`hotel_cash_movements`**.
2. **n8n production:** publish the changed nodes of `v5-crud.json` through an import file built from the production export (step 6; never the template itself).
3. **Production database:** run H010, H011, H012 as above (the repository never runs them).
4. **Panel deploy:** nothing to change (same build); do not merge before parts 1 and 2.

## 5. Known limits

- `created_by` is not a client field (it would be spoofable) and stays empty; a trustworthy actor column needs `Build Query` to stamp it from the token (follow-up).
- A booking update that fails after its payment row is compensated with a negative row, so a retry cannot count the money twice; if the compensation also fails the drift warning shows the booking.
- `hotel_cash_movements` can be read only by ADMIN, like the finance route (`roleGuard(['ADMIN'])`).

- Backfilled payments are approximations (dated by check-in, or by creation for future check-ins): reported periods stay as before, but the *day* of an old collection is not known.
- The abono screens (room detail, group payment) have no payment-method selector: they use the booking's method (default `cash`). A selector is a follow-up.
- `amount_paid` and the payment are two writes, not one transaction (no triggers in this phase); the drift warning exists for the case where the second fails.

- Opening position, the derived H012 rows and the history that was deliberately not audited: see [`docs/cash-ledger-opening-position.md`](../../docs/cash-ledger-opening-position.md).
