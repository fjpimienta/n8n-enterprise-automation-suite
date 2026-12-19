# Cash ledger: opening position and known limits

Date: 2026-12-12. Documentation only. Describes how the Bank/Cash ledger (H010, H011, H012) reached the real balances in company 1, and what that history can and cannot tell you. The owner decided not to audit the historical bank/cash split further, because capture during the year had little control.

## 1. Opening position

- Accounting starts on 2026-01-01 with opening balances of 0 in BANK and CASH. There was no initial capital contribution.
- The bank account was opened mid-year and was fed mainly by cash deposits after the strongest income month (March).
- Real balances at close of 2026-12-10: `<BANK_BALANCE>` in BANK and `<CASH_BALANCE>` in CASH (the real figures are kept outside this public repository). The total includes advances for future bookings, which count on the day they were received.

## 2. What H012 wrote (cut-off 2026-12-10, company 1)

Two derived, immutable rows in `hotel_cash_movements`:

| Row | Amount | Meaning |
|---|---|---|
| Calibration transfer, CASH to BANK | `<T>` | **Not a recorded deposit.** An inference so the ledger reaches the real balances. |
| Reconciliation adjustment on BANK | `<A>` | Unexplained difference, shown on its own and never hidden. |

The reference values depend on the data at 2026-12-12 06:23, including one expense created after an earlier run and the H011 time zone fix. A rerun on different data gives different figures.

## 3. Why the transfer exists

By payment method, expenses paid from BANK exceed customer income received in BANK:

| Item | MXN (omitted in this public repository) |
|---|---|
| Expenses to BANK: Transferencia | `<omitted>` |
| Expenses to BANK: Tarjeta Corp | `<omitted>` |
| **Expenses to BANK, total** | `<omitted>` |
| Customer income to BANK | `<omitted>` |
| Expenses to CASH (Efectivo) | `<omitted>` |

The gap had to enter the bank as cash deposits that were never captured. The transfer represents it.

## 4. Known limits

- `hotel_expenses` has no invoice flag in use: `is_tax_deductible` is false and `receipt_url` is NULL in all approved expenses up to 2026-12-10. Classification by invoice is not possible.
- Expense payment methods before bank control may be inaccurate.
- Payment dates of old bookings are approximated (check-in date, or creation date when needed). Those payments are marked as approximated (`date_source`).
- The bank statement for the year was not audited, by owner decision. Do not read the historical BANK/CASH split as exact.

## 5. How to improve it later (optional)

- Register real deposits and withdrawals with the **Registrar depósito / retiro** button, using the bank statement. This reduces the derived transfer.
- Compare the screen balances against bank and cash regularly.
- Treat any new gap as new movements after 2026-12-10, not as a reason to touch the derived rows.

## 6. Rules to keep

- Derived rows are never edited or deleted (the gateway denies update and delete).
- H012 is applied once per company and cut-off.

See `database/proposals/H010_RUNBOOK.md` for the apply order, verification and rollback.
