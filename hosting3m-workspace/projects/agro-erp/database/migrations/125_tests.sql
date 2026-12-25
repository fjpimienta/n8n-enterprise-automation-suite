-- 125_tests.sql: LOCAL / throwaway database only. Everything is rolled back.
-- psql -X -v ON_ERROR_STOP=1 -v tenant=COMPANY -f 125_tests.sql                    (tests the migration)
-- psql -X -v ON_ERROR_STOP=1 -v tenant=COMPANY -v baseline=true -f 125_tests.sql   (same tests WITHOUT the migration: they must FAIL)
-- The clock is simulated: inside this transaction fn_livestock_chat_today() returns the day before CURRENT_DATE, which is what happens every day
-- from 18:00 to 24:00 in Mexico City. The function comes back with the ROLLBACK. Animals, units and licences are synthetic.
\set ON_ERROR_STOP on
\if :{?baseline}
\else
\set baseline false
\endif
BEGIN;
\set embedded true
\if :baseline
\echo 'BASELINE: running without the migration'
\else
\ir 125_views_cdmx_day.sql
\ir 125_views_cdmx_day.sql
\endif
SELECT set_config('t125.tenant', :'tenant', true) AS tenant;

CREATE OR REPLACE FUNCTION public.fn_livestock_chat_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT CURRENT_DATE - 1 $$;

CREATE FUNCTION pg_temp.eq(p_label text, p_got anyelement, p_want anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_got, p_want; END IF;
    RAISE NOTICE 'OK %', p_label;
END $$;

CREATE FUNCTION pg_temp.animal(p_n integer, p_birth date, p_tb date, p_br date, p_unit uuid DEFAULT NULL) RETURNS uuid LANGUAGE sql AS $$
    INSERT INTO public.cattle_livestock (tenant_id, rfid_siniiga, business_model, category, current_status, species, birth_date, current_weight_kg, tb_test_date, br_test_date, production_unit_id, numero_fuego)
    VALUES (current_setting('t125.tenant')::integer, '99125' || lpad(p_n::text, 5, '0'), 'CRIA', 'VACA', 'ACTIVO', 'BOVINO', p_birth, 300, p_tb, p_br, p_unit, 'T125-' || p_n) RETURNING id;
$$;

CREATE FUNCTION pg_temp.palpation(p_animal uuid, p_event timestamp, p_created timestamp) RETURNS uuid LANGUAGE sql AS $$
    INSERT INTO public.cattle_health_logs (livestock_id, event_type, description, medicines_json, event_date, created_at)
    VALUES (p_animal, 'PALPACION', 'T125', '{"result":"VACÍA"}', p_event, p_created) RETURNING id;
$$;

DO $$
DECLARE
    t      integer := current_setting('t125.tenant')::integer;
    d      date    := public.fn_livestock_chat_today();   -- "today" in Mexico City; CURRENT_DATE is already d + 1
    v_unit uuid;
    v_a    uuid;
    v_b    uuid;
    v_p    uuid;
    v_vals text;
BEGIN
    IF CURRENT_DATE <> d + 1 THEN RAISE EXCEPTION 'SETUP: the simulated evening is wrong'; END IF;

    -- T1 herd KPI: the age in days counts to the Mexico City day
    v_a := pg_temp.animal(1, d - 10, d - 60, d - 60);
    PERFORM pg_temp.eq('T1 daily gain of a 10-day-old animal', (SELECT adg_lifetime_kg FROM public.vw_cattle_kpi WHERE id = v_a), 30.00);
    v_b := pg_temp.animal(2, d, NULL, NULL);
    PERFORM pg_temp.eq('T1 no daily gain on the day of birth', (SELECT coalesce(adg_lifetime_kg::text, 'none') FROM public.vw_cattle_kpi WHERE id = v_b), 'none');

    -- T2 movement readiness: 60 days, by disease
    PERFORM pg_temp.eq('T2 tests on day 60', (SELECT concat_ws(',', tb_lot_test_valid, br_lot_test_valid, is_movable) FROM public.vw_livestock_movement_readiness WHERE livestock_id = v_a), 't,t,t');
    v_b := pg_temp.animal(3, d - 100, d - 61, d - 60);
    PERFORM pg_temp.eq('T2 TB on day 61', (SELECT concat_ws(',', tb_lot_test_valid, br_lot_test_valid, is_movable) FROM public.vw_livestock_movement_readiness WHERE livestock_id = v_b), 'f,t,f');
    v_b := pg_temp.animal(4, d - 100, d - 60, d - 61);
    PERFORM pg_temp.eq('T2 Brucellosis on day 61', (SELECT concat_ws(',', tb_lot_test_valid, br_lot_test_valid, is_movable) FROM public.vw_livestock_movement_readiness WHERE livestock_id = v_b), 't,f,f');

    -- T3 herd-free certificate, valid through its last day
    INSERT INTO public.production_units (id_company, upp_code, ranch_name, last_update_at) VALUES (t, '99-125-0001-001', 'T125', (d - 300)::timestamp + time '20:00') RETURNING id INTO v_unit;
    INSERT INTO public.herd_free_certificates (id_company, production_unit_id, disease, folio, issued_at, valid_until)
    VALUES (t, v_unit, 'TB', 'T125', d - 100, d), (t, v_unit, 'BR', 'T125', d - 100, d);
    v_b := pg_temp.animal(5, d - 100, NULL, NULL, v_unit);
    PERFORM pg_temp.eq('T3 certificates on their last day', (SELECT concat_ws(',', tb_herd_free, br_herd_free, is_movable) FROM public.vw_livestock_movement_readiness WHERE livestock_id = v_b), 't,t,t');
    UPDATE public.herd_free_certificates SET valid_until = d - 1 WHERE production_unit_id = v_unit AND disease = 'TB';
    PERFORM pg_temp.eq('T3 TB certificate the day after', (SELECT concat_ws(',', tb_herd_free, br_herd_free, is_movable) FROM public.vw_livestock_movement_readiness WHERE livestock_id = v_b), 'f,t,f');

    -- T4 UPP: days since the update and the two limits. last_update_at at 20:00 local keeps its own day.
    UPDATE public.companys SET metadata = coalesce(metadata, '{}'::jsonb) - 'upp_update_warning_days' - 'upp_update_expired_days' - 'psg_validity_months' WHERE id_company = t;
    PERFORM pg_temp.eq('T4 UPP on day 300', (SELECT days_since_update || ' ' || update_status FROM public.vw_upp_compliance_status WHERE production_unit_id = v_unit), '300 OK');
    UPDATE public.production_units SET last_update_at = d - 301 WHERE id = v_unit;
    PERFORM pg_temp.eq('T4 UPP on day 301', (SELECT update_status FROM public.vw_upp_compliance_status WHERE production_unit_id = v_unit), 'WARNING');
    UPDATE public.production_units SET last_update_at = d - 365 WHERE id = v_unit;
    PERFORM pg_temp.eq('T4 UPP on day 365', (SELECT update_status FROM public.vw_upp_compliance_status WHERE production_unit_id = v_unit), 'WARNING');
    UPDATE public.production_units SET last_update_at = d - 366 WHERE id = v_unit;
    PERFORM pg_temp.eq('T4 UPP on day 366', (SELECT update_status FROM public.vw_upp_compliance_status WHERE production_unit_id = v_unit), 'EXPIRED');

    -- T5 PSG licence: last day, day after, and the 30-day notice
    INSERT INTO public.psg_licenses (id_company, psg_code, issued_at, expires_at)
    VALUES (t, '99-125-0001-P01', d - 200, d), (t, '99-125-0002-P01', d - 200, d - 1), (t, '99-125-0003-P01', d - 200, d + 30), (t, '99-125-0004-P01', d - 200, d + 29);
    SELECT string_agg(validity_status, ',' ORDER BY psg_code) INTO v_vals FROM public.vw_psg_compliance_status WHERE id_company = t AND psg_code LIKE '99-125-%';
    PERFORM pg_temp.eq('T5 PSG last day / day after / 30 days / 29 days', v_vals, 'EXPIRING_SOON,EXPIRED,VALID,EXPIRING_SOON');

    -- T6 palpations: instants are converted, dates typed by hand are not. Report view, herd view and agent function agree.
    v_p := pg_temp.palpation(v_a, '2026-11-13 01:30:00', '2026-11-13 01:30:00');   -- 19:30 of the 12th
    PERFORM pg_temp.eq('T6 evening palpation (report)', (SELECT event_date FROM public.vw_palpation_events WHERE health_log_id = v_p), DATE '2026-11-12');
    PERFORM pg_temp.eq('T6 evening palpation (agent)', (SELECT pdate FROM public.fn_repro_palpations(t) WHERE health_log_id = v_p), DATE '2026-11-12');
    PERFORM pg_temp.eq('T6 evening palpation (herd)', (SELECT last_event_date FROM public.vw_palpation_herd WHERE livestock_id = v_a), DATE '2026-11-12');
    v_p := pg_temp.palpation(v_a, '2026-11-13 05:59:59', '2026-11-13 05:59:59');   -- 23:59:59 of the 12th
    PERFORM pg_temp.eq('T6 last second of the day', (SELECT event_date FROM public.vw_palpation_events WHERE health_log_id = v_p), DATE '2026-11-12');
    v_p := pg_temp.palpation(v_a, '2026-11-13 06:00:00', '2026-11-13 06:00:00');   -- 00:00 of the 13th
    PERFORM pg_temp.eq('T6 midnight in Mexico City', (SELECT event_date FROM public.vw_palpation_events WHERE health_log_id = v_p), DATE '2026-11-13');
    v_p := pg_temp.palpation(v_a, '2026-11-10 00:00:00', '2026-11-13 01:30:00');
    PERFORM pg_temp.eq('T6 stated date, captured later (report)', (SELECT event_date FROM public.vw_palpation_events WHERE health_log_id = v_p), DATE '2026-11-10');
    PERFORM pg_temp.eq('T6 stated date, captured later (agent)', (SELECT pdate FROM public.fn_repro_palpations(t) WHERE health_log_id = v_p), DATE '2026-11-10');
    v_p := pg_temp.palpation(v_a, '2026-11-12 00:00:00', '2026-11-13 01:30:00');
    PERFORM pg_temp.eq('T6 stated date, captured that evening', (SELECT event_date FROM public.vw_palpation_events WHERE health_log_id = v_p), DATE '2026-11-12');

    -- T7 the company of every row is unchanged
    PERFORM pg_temp.eq('T7 agent function, other company', (SELECT count(*) FROM public.fn_repro_palpations(t + 100000)), 0::bigint);
    PERFORM pg_temp.eq('T7 report view, own company only', (SELECT string_agg(DISTINCT id_company::text, ',') FROM public.vw_palpation_events WHERE livestock_id = v_a), t::text);
    RAISE NOTICE '125 tests: ALL OK';
END $$;
ROLLBACK;
