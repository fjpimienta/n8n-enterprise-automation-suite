# 2026-12-29: opening balances replace the accumulated balance in "Caja y gastos"

Screen logic only. No database, n8n or gateway change.

## Problem
- The reconciliation screen starts from the opening balances on the tracking start date and ignores everything before it.
- "Caja y gastos" accumulates from `ACCOUNTING_START` (2026-01-01). It added each `OPENING` row on top of the accumulated balance, so from the tracking start
  date the money already counted in 2026 would have been counted twice, and the two screens would not match.

## Change (`finance/logic/cash-ledger.ts`, `anchorOpenings`)
- An `OPENING` row says what the account really had when that day started. Its movement is now the typed balance minus the accumulated balance of the account,
  so the account starts the day exactly at the typed balance. An opening of 0.00 counts too.
- The card shows that difference as "Ajuste de conciliación" in the period that contains the date; the entry list shows the typed balance.
- When cash and bank open on the same day, what was accumulated without a known account is cancelled from the total, because all the real money is in those two.
- Periods before the opening do not change. The reconciliation screen does not change: it has no earlier movements.

## Verified
- New tests in `cash-ledger-phase2.spec.ts`: replacement, opening at zero, one account only, money without account, earlier periods unchanged.
- The full `hotel-erp` suite passes.
