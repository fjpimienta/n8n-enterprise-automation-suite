# 2026-12-12 — Bank and cash reconciliation (hotel-erp), branch `feat/hotel-erp-bank-reconciliation`

**Not merged. Not pushed. Nothing applied or imported anywhere.** Requires database and n8n first: see `database/proposals/H015_RUNBOOK.md` (it opens with the "do not merge to `main`" box).

## What it does
- New ADMIN-only screen `/dashboard/conciliacion` ("Conciliación banco y efectivo"): bank and cash balances **derived from what the system captures** (there is no link to the real bank), from the tracking start date of the company (company 1: 2027-01-01, read from `hotel_cash_tracking`, not a constant). Everything before that date is ignored.
- Opening balances captured by the ADMIN on screen (one per account, dated exactly on the start date; corrected only with a visible adjustment). Deposits and withdrawals between cash and bank (cash is the petty cash).
- Payment method correction: append-only `hotel_payment_method_corrections` (mandatory reason, actor from the token via `hotel_set_actor`, H013 audit, H014 period guard → `PERIOD_CLOSED` shown in Spanish). The payment row never changes; the effective method is the newest correction.
- A deposit is a payment to the bank = `transfer`. Corporate card expenses count as BANK (unchanged mapping).

## Decisions kept out on purpose
- **No floor trigger** on `hotel_cash_movements` (the existing ledger and its deposit/withdrawal button keep working until 2026-12-31); the new view ignores earlier dates.
- **Card commission (5%)**: option B (net amount; the guest pays the surcharge on top). Only two NULLABLE informational columns (`card_surcharge`, `fee`) exist; nothing computes them and the gateway does not accept them. Open for the accountant: fee base 5% of the price (25 on 500) or of the amount charged (26.25 on 525); the owner's example (500 reaches the bank) matches 25.
- **Tax switch**: `finance/logic/tax-treatment.ts` exposes `taxTreatmentFor(company, date)` (pure, currently "prices include IVA 16% and ISH 2%" for everyone). It is **not wired** into existing calculations (a fiscal decision for the owner). New code does not compute taxes.

## Where "prices include tax" is assumed today
| Place | Assumption |
|---|---|
| `features/finance/logic/hotel-kpis.ts:22` (`TAX_DIVISOR = 1.18`) and `:81` | room revenue = `total_amount / 1.18` (ADR, RevPAR, room revenue) |
| `features/finance/components/hotel-kpis/hotel-kpis.component.ts:53` | the KPI text says "total ÷ 1.18" |
| `features/booking/components/reservation-manager/reservation-manager.component.ts:245-246` | the reservation PDF uses `taxRate 0.16` and `ishRate 0.02` only when an invoice is required |
| `projects/ui-pdf-export/src/lib/services/pdf-export.service.ts:30,91` | default `taxRate 0.16`; IVA is computed on the base amount (an "add on top" computation: how it combines with totals that already include tax is not verified here) |
| `features/booking/components/reservation-form/reservation-form.component.ts:61` | the comment promises "dynamic fiscal calculation" but the code only sets `customTotal = baseTotal` (price treated as final) |
| `features/finance/logic/cash-ledger.ts` and the new reconciliation | **not affected**: balances are real money |

## Verified
- H015: `H015_tests.sql` passes in a disposable `postgres:15.4` container; state check, dry run, rehearsal, apply, rollback exercised there.
- v5 gateway (repo copy only): `npm test` in `workflows/06-dynamic-crud-engine/v5/tests` passes (adds `test_hotel_h015_models.mjs`).
- Frontend: 484 Vitest tests pass (new: logic, service, component, tax treatment); `ng build hotel-erp --configuration=production` OK.

## Gateway note
`getall` sorts by `created_at` by default, so the corrections table uses `created_at` (not `corrected_at`).
