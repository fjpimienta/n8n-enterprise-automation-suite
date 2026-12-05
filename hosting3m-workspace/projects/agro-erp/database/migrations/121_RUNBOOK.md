> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

> **Status: tested on throwaway PostgreSQL 16 databases only (no LOCAL clone was available to the author). NOT applied to LOCAL nor production.**
> Part 1 (database) must be rehearsed in LOCAL (`n8n-enterprise-db`, PostgreSQL 15.4) and then applied in production in the same work session.
> Part 2 (n8n): **none**. 121 adds no procedure to `spConfigByModel`; the `v6/CRUD` workflow is unchanged. Part 2 is only a gateway smoke test.
> Part 3 (frontend): **none**. This pull request changes no screen and no app. The SITDES app will deploy by CI artifact (like `hosting3m-site`), not through the panel's auto-deploy.

# Runbook 121 — SITDES production module (catalogs, daily capture, KPI views, June 2026 import)

## What it does

New domain module for a gravel and sand crushing client (company with `metadata.tenant_key = 'sitdes'`). Nothing
existing is modified: 121 only **adds** objects and 27 new `crud_models` rows.

| Object | Detail |
|---|---|
| 12 catalogs | `sitdes_fronts` (business units), `sitdes_plants` (BDP m3/h, operating flag), `sitdes_products` (optional density), `sitdes_plant_product_mix` (share per product, effective-dated), `sitdes_trucks`, `sitdes_truck_capacities` (effective-dated), `sitdes_equipment`, `sitdes_downtime_categories` (`PLANT_STOP` / `NO_FEED`), `sitdes_downtime_causes`, `sitdes_shifts`, `sitdes_monthly_targets`, `sitdes_daily_targets` |
| 6 fact tables | `sitdes_daily_reports` (one per company, plant, date, shift; `DRAFT`/`CLOSED`; `source` `CAPTURE`/`IMPORT`), `sitdes_hopper_trips` (capacity copied at capture), `sitdes_report_product_mix` (prefilled from the plant mix), `sitdes_downtime_events`, `sitdes_energy_readings`, `sitdes_trip_reconciliations` |
| Tenant isolation | every table has `id_company`; every reference is a composite FK `(id, id_company)`, so a row can never point at another company's row. `id_company`, `id`, `created_at`, `created_by` and catalog codes are immutable (`P1210`). |
| Guards | closed reports and their child rows are frozen (`P1211`); closing requires the product mix to add up to 100 % (`P1213`); no `DELETE` / `TRUNCATE` (`P1214`, soft delete only); missing truck capacity (`P1212`); downtime times vs duration (`P1216`). |
| 8 KPI views | `vw_sitdes_daily_production`, `vw_sitdes_daily_truck_trips`, `vw_sitdes_daily_product_output`, `vw_sitdes_daily_times`, `vw_sitdes_monthly_kpis`, `vw_sitdes_monthly_product_output`, `vw_sitdes_downtime_pareto`, `vw_sitdes_downtime_detail`. Operated hours are always computed (scheduled − plant stops − no feed). Utilization uses the standard formula `operated / (operated + no feed)` (owner decision 2026-12-05). |
| Functions | `fn_sitdes_seed_catalogs(id_company)` (generic products, 19 downtime categories, 57 causes; idempotent), `fn_sitdes_import_month(id_company, payload)` (psql only, not a gateway model), and the trigger functions. |
| `crud_models` | 27 rows, all with `id_company` in `allowed_fields`, none with `id`, none deletable, none global, `hooks.registered_by = '121_sitdes_production.sql'`. Roles: ADMIN = suite owner, OWNER = direction, EDITOR = plant manager. Direction parameters (fronts, plants/BDP, products, mix, capacities, shifts, targets, downtime categories) are written by ADMIN/OWNER; operational catalogs and the daily capture by ADMIN/OWNER/EDITOR; views are read-only. Report status only through `sitdes_daily_report_status` (ADMIN/OWNER). |

## Files

| File | Purpose |
|---|---|
| `121_sitdes_production.sql` | the migration (dry run by default; preconditions; `crud_models` backup in `crud_models_backup_20261205_121`; post-checks) |
| `121_rollback.sql` | disables the 27 models (`allowed_ops '{}'`, roles `NONE`); no DROP, no DELETE; tables and data stay |
| `121_state_check.sql` | `-v expect=before\|applied\|rolled_back`, read-only, prints fingerprints of everything 121 must not touch |
| `121_tests.sql` | one rolled-back transaction on a throwaway database (name must contain `test`/`rehearsal`), synthetic companies only, 46 assertions including rollback and re-apply |
| `121_sitdes_company_seed.sql` | creates the company (or the QA company with `-v qa=true`), the ADMIN membership of the suite owner and the catalogs; legal name and e-mail are psql variables |
| `121_sitdes_xlsx_to_json.py` | converts the monthly workbook into the import payload (`openpyxl`) |
| `121_sitdes_import.sql` | loads the payload (dry run by default), prints the monthly KPIs |

**Client data never enters the repository** (it is public): the workbook, the generated JSON and the June
verification script (`verify_june_2026.sql`, which asserts the client's real figures) live in the project's private
files, not here.

## Order

1. Part 1 — database, LOCAL rehearsal, then production in the same session.
2. Part 2 — gateway smoke test (no workflow change).
3. Part 3 — frontend: only if 1 and 2 are OK. Nothing to deploy in this PR.

## Part 1 — database

Replace `<db>` with the database (`hosting3m_db`) and run inside the `n8n-enterprise-db` container (LOCAL first).

1. **Backup** (production only, before anything else):
   `pg_dump -Fc -d <db> -f /root/backup_pre_121_$(date +%F).dump && chmod 600 /root/backup_pre_121_*.dump`
   Copy the seven `121_*` SQL files to the server and check their `sha256sum` against the PR commit.
2. **Fingerprints before:** `psql -X -v ON_ERROR_STOP=1 -d <db> -v expect=before -f 121_state_check.sql > 121_before.txt`
   Expected: `STATE OK: before`. Keep the three FINGERPRINT lines.
3. **Dry run:** `psql -X -v ON_ERROR_STOP=1 -d <db> -f 121_sitdes_production.sql` → `*** 121 DRY RUN ... ***`.
4. **Tests (LOCAL only)** on a scratch copy: `createdb -T <db> sitdes_rehearsal_121` (or restore a dump into it), then
   `psql -X -v ON_ERROR_STOP=1 -d sitdes_rehearsal_121 -f 121_tests.sql` → `*** 121 TESTS PASSED (rolling back) ***`.
   Never run `121_tests.sql` against `hosting3m_db`: it refuses unless the database name contains `test`/`rehearsal`.
5. **Apply:** `psql -X -v ON_ERROR_STOP=1 -d <db> -v apply=true -f 121_sitdes_production.sql` → `*** 121 COMMITTED ***`.
6. **Fingerprints after:** `... -v expect=applied -f 121_state_check.sql > 121_after.txt`. Expected `STATE OK: applied`
   (18 tables, 8 views, 27 enabled models) and the three FINGERPRINT lines **identical** to step 2
   (`diff <(grep -A4 FINGERPRINTS 121_before.txt) <(grep -A4 FINGERPRINTS 121_after.txt)` prints nothing).
7. **Rehearsal with the QA company (LOCAL, then production):**
   ```sh
   psql -X -v ON_ERROR_STOP=1 -d <db> -v qa=true -v company_name='SITDES Pruebas' -v admin_email='<your ADMIN account>' \
        -f 121_sitdes_company_seed.sql                      # dry run, then again with -v apply=true
   python3 -I 121_sitdes_xlsx_to_json.py '<workbook>.xlsx' /tmp/june.json --bdp <m3/h> \
        --plant-name '<plant>' --plant-location '<place>' --front-name '<front>'   # private output, outside the repo
   # (the project's private files already hold the reviewed June JSON: you can use it instead)
   psql -X -v ON_ERROR_STOP=1 -d <db> -v company=<QA id_company> -v payload_file=/tmp/june.json -f 121_sitdes_import.sql
                                                            # dry run, then -v apply=true; run it twice: same result
   psql -X -v ON_ERROR_STOP=1 -d <db> -v company=<QA id_company> -f verify_june_2026.sql   # private: ALL ... PASSED
   ```
8. **Real company** (only after 7 is OK): same seed without `qa`, with the client's legal name; same import and
   verification with the real `id_company`. Then add the client's users **from the app** (Personal → `sp_access_add_user`):
   direction as `OWNER`; the plant manager as `EDITOR` only when the client asks for it.
9. **QA company:** keep it (it is marked `qa_tenant`), or deactivate it (`companys.is_active = false`); never delete it.

## Part 2 — gateway smoke test (no import, no publish)

With a token of the ADMIN account and placeholders only (`<token>`, `<id_company>`):

1. `POST crud/v6/sitdes_monthly_kpis` `{"operation":"getall"}` with `x-tenant-id: <SITDES id_company>` → the June row.
2. Same call with `x-tenant-id` of a company where the account is not a member → `403 TENANT_FORBIDDEN`.
3. Same call with `x-tenant-id` of another company where the account **is** a member → `data:[{}]` (empty; isolation).
4. `POST crud/v6/sitdes_plants` `{"operation":"getall"}` → the plants of SITDES only.
5. Open the latest execution of `v6/CRUD` and check the `WHERE` carries the tenant (`id_company = <SITDES id_company>`).

## Part 3 — frontend

Only if 1 and 2 are OK. Nothing in this PR. The SITDES app (Angular, CI artifact) comes in its own PR with its own runbook.

## Rollback

`psql -X -v ON_ERROR_STOP=1 -d <db> -v apply=true -f 121_rollback.sql`, then `-v expect=rolled_back -f 121_state_check.sql`
(`STATE OK: rolled_back`, fingerprints unchanged). The gateway stops serving every SITDES model; tables, views and imported
data stay (no DROP / DELETE, suite rule). Re-applying `121_sitdes_production.sql` restores the models. The company and
membership created by the seed are deactivated, not deleted, if ever needed (`is_active = false`). If the database
itself must be restored, use the backup of step 1.

## Known limits and follow-ups

* The plant manager (EDITOR) cannot close a report yet: the status model is ADMIN/OWNER. Closing by the EDITOR and
  reopening only by direction needs a procedure that knows the actor's role (`spConfigByModel`, n8n change) — it comes
  with the capture app. Today only the owner (ADMIN) and direction (OWNER) have access.
* `created_by` / `updated_by` stay empty for rows written through the generic `insert` (the gateway does not send the
  actor); the import fills them with `import:<batch>`.
* Imported downtime has duration only (the June workbook has no start/end times), so MTBF/MTTR stay empty until events
  are captured with times. Each imported event carries the day's free-text description.
* Equipment of a downtime event is checked by company, not by plant.
* Which KPI figures are sensitive for the plant manager is still open with the client; the views are readable by
  ADMIN, OWNER and EDITOR until then (tighten `allowed_roles_select`).
* `industry = 'Trituración'`: agro-erp's domain detection treats it as unknown (neither palm nor livestock). Someone
  who belongs to SITDES and to an agro-erp company would see SITDES in agro-erp's company selector; not verified.
