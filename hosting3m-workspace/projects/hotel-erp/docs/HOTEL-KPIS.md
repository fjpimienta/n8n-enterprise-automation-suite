# Hotel KPIs (occupancy, ADR, RevPAR)

Route: `/dashboard/indicadores` (ADMIN only). Code: `src/app/features/finance/logic/hotel-kpis.ts`
(pure functions, unit-tested) and `components/hotel-kpis/`. Read-only: no writes, no SQL or n8n change.

| Rule | Definition |
|---|---|
| Sold room-nights | Nights of bookings with status `confirmed`, `checked_in`, `checked_out`. `cancelled`, no-show, `pending` and unknown never count. |
| Night | Check-in day inclusive to check-out day exclusive (Mexico City days, string arithmetic). Same-day stay = 1 night. |
| Period boundaries | Bookings are prorated: only nights inside the range count; revenue is spread equally over the booking's nights. |
| Revenue | `total_amount / 1.18` (total includes IVA 16% + ISH 2%): room revenue before taxes. |
| Available room-nights | rooms in the tenant × days of the period. Rooms in maintenance are **not** excluded (no status history exists). |
| Occupancy / ADR / RevPAR | sold ÷ available / revenue ÷ sold / revenue ÷ available. |
| Comparison | Previous period of equal length immediately before; ADR and RevPAR as % change, occupancy in percentage points. |

Tenant isolation: rows come from the v5 gateway, which scopes by the company in the verified token
(`NO_TENANT` 403 otherwise). The client `id_company` is informational only.
Known limits: the room count is the current one (rooms added or removed later skew past periods); `/1.18` is
an approximation if a booking was invoiced without ISH.
