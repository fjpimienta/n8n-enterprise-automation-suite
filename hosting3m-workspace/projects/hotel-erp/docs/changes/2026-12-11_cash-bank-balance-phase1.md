# Caja y gastos — Phase 1: cumulative balances (2026-12-11)

Frontend only. No schema, gateway or n8n workflow change. Fiscal math (IVA 16 %, ISH 2 %) is not involved.

- `finance/logic/cash-ledger.ts`: pure rules (accountOf, movements, cumulative summary, period ranges, quarters).
- Total balance = opening + movements, per period; closing of one period equals opening of the next in
  Día, Semana, Mes, Trimestre, Año and Personalizado. Accounting starts 2026-01-01 with opening 0.
- Bank and Cash are shown as period flows only (no per-account balances) until Phase 2 records
  bank-to-cash withdrawals and cash-to-bank deposits.
- Income = collected amounts (`amount_paid` rules); CAPEX and tanda are excluded from the operating result.
- The whole history is read client-side with `limit`/`offset` pages (the gateway ignores `date_range`
  and caps a page at 1,500 rows); a failed page shows an error instead of a partial balance.
- Known gap left on purpose: the owner's real total differs from the computed total (figures kept
  outside this public repository). It is a Phase 2 reconciliation adjustment; it is not forced here.
- Income is dated by `check_in` (there is no payment date yet).
