-- 121_tests.sql: LOCAL / throwaway database ONLY (the name must contain "test" or "rehearsal"). Everything runs inside
-- ONE transaction that is rolled back. 100% SYNTHETIC data: two fictitious companies (A and B, metadata.qa_tenant)
-- with fictitious plants, trucks and figures. No data of any real company is read or written.
--   psql -X -v ON_ERROR_STOP=1 -f 121_tests.sql
-- Includes 121_sitdes_production.sql, 121_state_check.sql and 121_rollback.sql with `embedded` set.
-- The gateway itself (n8n) is not exercised here: the crud_models rows are checked as data.
\set ON_ERROR_STOP on
SELECT current_database() ~ '(test|rehearsal)' AS scratch_ok \gset
\if :scratch_ok
\else
\echo 'ABORT: run this only against a throwaway database (name must contain test or rehearsal).'
\quit
\endif
SET client_min_messages = warning;
BEGIN;

\set embedded true
\ir 121_sitdes_production.sql
\set expect applied
\ir 121_state_check.sql

SET client_min_messages = notice;

CREATE FUNCTION pg_temp.eq(p_name text, p_got anyelement, p_expected anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_got IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'FAIL %: got <%> expected <%>', p_name, p_got, p_expected;
    END IF;
    RAISE NOTICE 'PASS %', p_name;
END $$;

CREATE FUNCTION pg_temp.raises(p_name text, p_sql text, p_state text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE = p_state THEN
            RAISE NOTICE 'PASS % (% %)', p_name, SQLSTATE, SQLERRM;
            RETURN;
        END IF;
        RAISE EXCEPTION 'FAIL %: raised % (%) instead of %', p_name, SQLSTATE, SQLERRM, p_state;
    END;
    RAISE EXCEPTION 'FAIL %: no error (expected %)', p_name, p_state;
END $$;

-- Two synthetic companies ---------------------------------------------------------------------------------------------
INSERT INTO companys (company_name, industry, is_active, metadata)
VALUES ('ZZ Test Trituradora A', 'Trituración', true, '{"tenant_key":"sitdes-test-a","qa_tenant":true}'),
       ('ZZ Test Trituradora B', 'Trituración', true, '{"tenant_key":"sitdes-test-b","qa_tenant":true}');
SELECT id_company AS ca FROM companys WHERE metadata->>'tenant_key' = 'sitdes-test-a' \gset
SELECT id_company AS cb FROM companys WHERE metadata->>'tenant_key' = 'sitdes-test-b' \gset
SELECT set_config('t.ca', :'ca', false), set_config('t.cb', :'cb', false);

SELECT pg_temp.eq('seed A', fn_sitdes_seed_catalogs(:ca) ->> 'downtime_categories', '19');
SELECT pg_temp.eq('seed A is idempotent', fn_sitdes_seed_catalogs(:ca), '{"products": 0, "downtime_causes": 0, "downtime_categories": 0}'::jsonb);
SELECT pg_temp.eq('seed B', fn_sitdes_seed_catalogs(:cb) ->> 'products', '6');

-- Synthetic import: 2 days, 1 truck of 10 m3, BDP 25 --------------------------------------------------------------------
\set p1 '{"batch":"test-2099-01","front":{"code":"FT","name":"Frente prueba"},"plant":{"code":"PT","name":"Planta prueba","bdp_m3h":25,"is_operating":true},"other_plants":[{"code":"PX","name":"Planta parada","is_operating":false}],"shift":{"code":"T1","name":"Turno","nominal_hours":10},"equipment":[{"code":"PRIMARY","name":"Primaria","type":"Trituradora"}],"trucks":[{"code":"TK1","name":"Camion uno","capacity_m3":10,"valid_from":"2099-01-01"},{"code":"TK2","name":"Camion dos","capacity_m3":5,"valid_from":"2099-01-01"}],"mix":{"valid_from":"2099-01-01","products":{"GRAVA_3_4":60,"POLVO":40}},"monthly_target":{"year":2099,"month":1,"working_days":20,"target_m3":600,"target_trips":60},"days":[{"date":"2099-01-02","scheduled_hours":10,"target_m3":300,"target_trips":30,"notes":"dia uno","trips":{"TK1":10},"mix":{"GRAVA_3_4":60,"POLVO":40},"downtime":[{"category":"MECHANICAL","hours":1},{"category":"HAUL_TRUCKS","hours":1}],"downtime_text":"falla y camiones","energy":{"kwh_start":100,"kwh_end":400}},{"date":"2099-01-03","scheduled_hours":8,"target_m3":300,"target_trips":30,"notes":null,"trips":{"TK1":20},"mix":{"GRAVA_3_4":60,"POLVO":40},"downtime":[],"downtime_text":null,"energy":null}]}'

SELECT pg_temp.eq('import A', (fn_sitdes_import_month(:ca, :'p1'::jsonb) ->> 'trips')::int, 30);

SELECT pg_temp.eq('monthly fed m3', fed_m3, 300.00::numeric(12,2)) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.eq('monthly compliance', compliance, 0.5000) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.eq('operated h computed (18 - 1 - 1)', operated_h, 16.00) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.eq('availability (16+1)/18', availability, 0.9444) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.eq('utilization 16/(16+1) (standard formula)', utilization, 0.9412) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.eq('performance 18.75/25', performance, 0.7500) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.eq('OEE = fed/(scheduled*BDP)', oee, 0.6667) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.eq('trend 150*20', trend_m3, 3000.00) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.eq('kWh/m3 only days with reading', kwh_per_m3, 3.000) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.eq('product split', string_agg(product_code || '=' || output_m3, ' ' ORDER BY product_code), 'GRAVA_3_4=180.00 POLVO=120.00')
  FROM vw_sitdes_monthly_product_output WHERE id_company = :ca;
SELECT pg_temp.eq('pareto cumulative ends at 1', max(cumulative_share), 1.0000) FROM vw_sitdes_downtime_pareto WHERE id_company = :ca;
SELECT pg_temp.eq('imported reports are CLOSED and IMPORT', count(*), 2::bigint)
  FROM sitdes_daily_reports WHERE id_company = :ca AND status = 'CLOSED' AND source = 'IMPORT' AND created_by = 'import:test-2099-01';
SELECT pg_temp.eq('views see nothing of B', count(*), 0::bigint) FROM vw_sitdes_daily_production WHERE id_company = :cb;

-- Re-run: same rows; a corrected payload deactivates what disappeared --------------------------------------------------
SELECT pg_temp.eq('re-run keeps row counts', (SELECT count(*) FROM sitdes_downtime_events WHERE id_company = :ca), 2::bigint)
  FROM (SELECT fn_sitdes_import_month(:ca, :'p1'::jsonb)) x;
SELECT pg_temp.eq('corrected payload deactivates 1 event',
       (fn_sitdes_import_month(:ca, jsonb_set(:'p1'::jsonb, '{days,0,downtime}', '[{"category":"MECHANICAL","hours":1}]')) ->> 'deactivated_rows')::int, 1);
SELECT pg_temp.eq('no_feed now 0 -> utilization 1', utilization, 1.0000) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.eq('nothing was deleted', count(*), 2::bigint) FROM sitdes_downtime_events WHERE id_company = :ca;

-- Tenant isolation (composite FKs) --------------------------------------------------------------------------------------
SELECT id AS rep_a FROM sitdes_daily_reports WHERE id_company = :ca AND report_date = '2099-01-02' \gset
SELECT id AS plant_a FROM sitdes_plants WHERE id_company = :ca AND code = 'PT' \gset
SELECT id AS truck_a FROM sitdes_trucks WHERE id_company = :ca AND code = 'TK1' \gset
SELECT set_config('t.rep_a', :'rep_a', false), set_config('t.plant_a', :'plant_a', false), set_config('t.truck_a', :'truck_a', false);
SELECT pg_temp.raises('B cannot hang trips on a report of A',
       format('INSERT INTO sitdes_hopper_trips (id_company, id_report, id_truck, trips, capacity_m3) VALUES (%s, %L, %L, 1, 10)',
              current_setting('t.cb'), current_setting('t.rep_a'), current_setting('t.truck_a')), '23503');
SELECT pg_temp.raises('B cannot use a plant of A',
       format('INSERT INTO sitdes_monthly_targets (id_company, id_plant, period_year, period_month, working_days, target_m3) VALUES (%s, %L, 2099, 2, 20, 1)',
              current_setting('t.cb'), current_setting('t.plant_a')), '23503');
SELECT pg_temp.raises('id_company is immutable',
       format('UPDATE sitdes_plants SET id_company = %s WHERE id = %L', current_setting('t.cb'), current_setting('t.plant_a')), 'P1210');
SELECT pg_temp.raises('catalog code is immutable',
       format('UPDATE sitdes_plants SET code = %L WHERE id = %L', 'PZ', current_setting('t.plant_a')), 'P1210');

-- Closed reports, mix, deletes ---------------------------------------------------------------------------------------
SELECT pg_temp.raises('closed report: trips frozen',
       format('UPDATE sitdes_hopper_trips SET trips = 99 WHERE id_report = %L', current_setting('t.rep_a')), 'P1211');
SELECT pg_temp.raises('closed report: report frozen',
       format('UPDATE sitdes_daily_reports SET notes = %L WHERE id = %L', 'x', current_setting('t.rep_a')), 'P1211');
SELECT pg_temp.raises('a report is never created closed',
       format('INSERT INTO sitdes_daily_reports (id_company, id_plant, id_shift, report_date, status) SELECT id_company, id_plant, id, %L, %L FROM sitdes_shifts WHERE id_plant = %L',
              '2099-01-09', 'CLOSED', current_setting('t.plant_a')), 'P1211');
UPDATE sitdes_daily_reports SET status = 'DRAFT' WHERE id = :'rep_a';
SELECT pg_temp.eq('reopen clears closed_by', closed_by, NULL::varchar) FROM sitdes_daily_reports WHERE id = :'rep_a';
UPDATE sitdes_report_product_mix SET percentage = 30 WHERE id_report = :'rep_a' AND percentage = 40;
SELECT pg_temp.raises('cannot close with mix 90 %',
       format('UPDATE sitdes_daily_reports SET status = %L WHERE id = %L', 'CLOSED', current_setting('t.rep_a')), 'P1213');
SELECT pg_temp.raises('no physical DELETE',
       format('DELETE FROM sitdes_hopper_trips WHERE id_report = %L', current_setting('t.rep_a')), 'P1214');
SELECT pg_temp.raises('no TRUNCATE', 'TRUNCATE sitdes_energy_readings', 'P1214');

-- Capture through the generic insert: capacity copied, mix prefilled, downtime times -------------------------------------
INSERT INTO sitdes_daily_reports (id_company, id_plant, id_shift, report_date, scheduled_hours)
SELECT :ca, :'plant_a', id, '2099-01-10', 10 FROM sitdes_shifts WHERE id_plant = :'plant_a';
SELECT id AS rep_c FROM sitdes_daily_reports WHERE id_company = :ca AND report_date = '2099-01-10' \gset
SELECT set_config('t.rep_c', :'rep_c', false);
SELECT pg_temp.eq('mix prefilled from the plant (60 + 40)', sum(percentage), 100.00::numeric)
  FROM sitdes_report_product_mix WHERE id_report = :'rep_c' AND is_active;
INSERT INTO sitdes_hopper_trips (id_company, id_report, id_truck, trips) VALUES (:ca, :'rep_c', :'truck_a', 3);
SELECT pg_temp.eq('capacity copied from the catalog', capacity_m3, 10.00::numeric(6,2)) FROM sitdes_hopper_trips WHERE id_report = :'rep_c';
INSERT INTO sitdes_trucks (id_company, code, name) VALUES (:ca, 'TK9', 'Sin capacidad');
SELECT pg_temp.raises('truck without capacity on the date',
       format('INSERT INTO sitdes_hopper_trips (id_company, id_report, id_truck, trips) SELECT %s, %L, id, 1 FROM sitdes_trucks WHERE code = %L AND id_company = %s',
              current_setting('t.ca'), current_setting('t.rep_c'), 'TK9', current_setting('t.ca')), 'P1212');
INSERT INTO sitdes_downtime_events (id_company, id_report, id_category, start_time, end_time, duration_h)
SELECT :ca, :'rep_c', id, '22:00', '02:00', NULL FROM sitdes_downtime_categories WHERE id_company = :ca AND code = 'MECHANICAL';
SELECT pg_temp.eq('duration across midnight', duration_h, 4.00::numeric(5,2)) FROM sitdes_downtime_events WHERE id_report = :'rep_c';
SELECT pg_temp.eq('MTBF/MTTR from timed failures', mttr_h, 4.00) FROM vw_sitdes_monthly_kpis WHERE id_company = :ca;
SELECT pg_temp.raises('duration must match the times',
       format('INSERT INTO sitdes_downtime_events (id_company, id_report, id_category, start_time, end_time, duration_h) SELECT %s, %L, id, %L, %L, 1 FROM sitdes_downtime_categories WHERE id_company = %s AND code = %L',
              current_setting('t.ca'), current_setting('t.rep_c'), '08:00', '10:00', current_setting('t.ca'), 'MECHANICAL'), 'P1216');

-- The import never overwrites a captured report ----------------------------------------------------------------------------
SELECT pg_temp.raises('import refuses a captured day',
       format('SELECT fn_sitdes_import_month(%s, jsonb_set(%L::jsonb, %L, %L))', current_setting('t.ca'),
              :'p1', '{days,1,date}', '"2099-01-10"'), 'P1215');
SELECT pg_temp.raises('import into a company without catalogs',
       format('SELECT fn_sitdes_import_month(%s, %L::jsonb)', (SELECT min(id_company) FROM companys
               WHERE id_company NOT IN (SELECT id_company FROM sitdes_products)), :'p1'), 'P1215');

-- crud_models contract -------------------------------------------------------------------------------------------------
SELECT pg_temp.eq('status model is ADMIN/OWNER only', allowed_roles_update, 'ADMIN,OWNER') FROM crud_models WHERE model_name = 'sitdes_daily_report_status';
SELECT pg_temp.eq('capture model cannot write status-only fields', allowed_fields ? 'status' OR allowed_fields ? 'source' OR allowed_fields ? 'import_key' OR allowed_fields ? 'closed_by', false)
  FROM crud_models WHERE model_name = 'sitdes_daily_reports';
SELECT pg_temp.eq('targets writable by ADMIN/OWNER only', allowed_roles_insert, 'ADMIN,OWNER') FROM crud_models WHERE model_name = 'sitdes_monthly_targets';
SELECT pg_temp.eq('views are read-only', count(*), 0::bigint) FROM crud_models
 WHERE table_name LIKE 'vw\_sitdes\_%' AND (allowed_ops && '{INSERT,UPDATE,DELETE}' OR allowed_roles_insert <> 'NONE');

-- Rollback and re-apply ---------------------------------------------------------------------------------------------
SET client_min_messages = warning;
\ir 121_rollback.sql
\set expect rolled_back
\ir 121_state_check.sql
\ir 121_sitdes_production.sql
\set expect applied
\ir 121_state_check.sql
SET client_min_messages = notice;
SELECT pg_temp.eq('data survives rollback + re-apply', count(*), 3::bigint) FROM sitdes_daily_reports WHERE id_company = :ca;

\echo '*** 121 TESTS PASSED (rolling back) ***'
ROLLBACK;
