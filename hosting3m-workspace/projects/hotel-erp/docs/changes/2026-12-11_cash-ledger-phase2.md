# 2026-12-11 — Cash ledger, phase 2 (hotel-erp "Caja y gastos")

Branch `feat/hotel-erp-cash-ledger`. **Not merged.** Requires database and n8n first: see `database/proposals/H010_RUNBOOK.md`.

- **Double counting fixed:** each collection is its own row (`hotel_booking_payments`) counted once on the day it was received. Payments of cancelled bookings are ignored.
- **Cash ledger** (`hotel_cash_movements`): deposits/withdrawals between cash and bank (neither income nor expense), reconciliation adjustment (own visible line, never hidden) and opening entries. Immutable through the gateway.
- **UI/PDF:** separate Bank and Cash cards once the ledger has entries; deposit/withdrawal form; drift warning; PDF with per-account balances, income by method, expenses by category, CAPEX, tanda, transfers and the adjustment.
- **Fallback:** while the models are not served, the app keeps the phase 1 calculation.
- **Unchanged:** operating-result definition, IVA 16 %, ISH 2 %.
- **Tests:** 22 SQL checks (disposable container), 23 v5 tenant checks, 371 Vitest tests; production build OK.
