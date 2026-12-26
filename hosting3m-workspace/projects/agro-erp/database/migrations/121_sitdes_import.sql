-- 121_sitdes_import.sql — loads one month of one plant (JSON from 121_sitdes_xlsx_to_json.py) into the SITDES tables.
-- Re-runnable: running it again with the same (or a corrected) JSON updates the same rows; rows of an earlier run
-- that the JSON no longer has are deactivated, never deleted. A captured report (source = CAPTURE) for the same plant
-- and date aborts the whole import. Every imported row has source = 'IMPORT' (reports) and created_by 'import:<batch>'.
--
--   psql -X -v ON_ERROR_STOP=1 -v company=<id_company> -v payload_file=/path/out.json -f 121_sitdes_import.sql
--        -> dry run: imports inside a transaction, prints the monthly KPIs and rolls back
--   ... -v apply=true ...  -> commit
--
-- The company must have metadata.tenant_key 'sitdes' or 'sitdes-qa' (fail-closed: never imports into another company).

\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
\if :{?company}
\else
\echo 'ABORT: pass -v company=<id_company>'
\quit
\endif
\if :{?payload_file}
\else
\echo 'ABORT: pass -v payload_file=<json>'
\quit
\endif

\set payload `cat :payload_file`

SET client_min_messages = warning;
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

DO $$
BEGIN
    IF to_regprocedure('public.fn_sitdes_import_month(integer,jsonb)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: 121_sitdes_production.sql is not applied here.';
    END IF;
END $$;

SELECT (EXISTS (SELECT 1 FROM companys WHERE id_company = :'company'::integer
                  AND metadata->>'tenant_key' IN ('sitdes', 'sitdes-qa'))) AS is_sitdes \gset
\if :is_sitdes
\else
\echo 'ABORT: company' :company 'is not a SITDES company (metadata.tenant_key). Nothing imported.'
ROLLBACK;
\quit
\endif

\echo === import result
SELECT public.fn_sitdes_import_month(:'company'::integer, :'payload'::jsonb) AS result;

\echo === monthly KPIs after the import
SELECT plant_code, period_month, trips, target_trips, fed_m3, target_m3, compliance, worked_days, working_days,
       trend_m3, scheduled_h, operated_h, plant_stop_h, no_feed_h, availability, utilization, productivity_m3h,
       performance, oee, kwh_days, kwh_per_m3
  FROM vw_sitdes_monthly_kpis
 WHERE id_company = :'company'::integer
 ORDER BY period_month, plant_code;

\if :apply
COMMIT;
\echo '*** SITDES import COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: nothing written ***'
\endif
