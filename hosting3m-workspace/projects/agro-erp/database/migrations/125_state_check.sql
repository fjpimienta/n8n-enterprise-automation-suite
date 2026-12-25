-- 125_state_check.sql: READ ONLY. psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 125_state_check.sql
-- The FINGERPRINTS block must be identical before and after (125 changes definitions only), unless somebody uses the system in between.
-- Counts and md5 only: no animal, person or licence is printed.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT set_config('t125.expect', :'expect', false) AS expect;
\echo === ENVIRONMENT
SELECT split_part(version(), ' ', 2) AS postgres_version, current_setting('TimeZone') AS timezone, CURRENT_DATE AS utc_day, public.fn_livestock_chat_today() AS cdmx_day;
\echo === FINGERPRINTS (must not change: every column that does not depend on the day)
SELECT 'vw_cattle_kpi' AS fingerprint, count(*) AS row_count, md5(string_agg((to_jsonb(v) - 'adg_lifetime_kg')::text, '#' ORDER BY v.id)) AS md5 FROM public.vw_cattle_kpi v
UNION ALL SELECT 'vw_upp_compliance_status', count(*), md5(string_agg((to_jsonb(v) - 'days_since_update' - 'update_status')::text, '#' ORDER BY v.production_unit_id)) FROM public.vw_upp_compliance_status v
UNION ALL SELECT 'vw_psg_compliance_status', count(*), md5(string_agg((to_jsonb(v) - 'validity_status')::text, '#' ORDER BY v.psg_license_id)) FROM public.vw_psg_compliance_status v
UNION ALL SELECT 'vw_livestock_movement_readiness', count(*), md5(string_agg((to_jsonb(v) - ARRAY['tb_herd_free', 'br_herd_free', 'tb_lot_test_valid', 'br_lot_test_valid', 'is_movable'])::text, '#' ORDER BY v.livestock_id)) FROM public.vw_livestock_movement_readiness v
UNION ALL SELECT 'vw_palpation_events', count(*), md5(string_agg((to_jsonb(v) - 'event_date')::text, '#' ORDER BY v.health_log_id)) FROM public.vw_palpation_events v
UNION ALL SELECT 'cattle_health_logs', count(*), md5(string_agg(concat_ws('|', h.id, h.event_date, h.created_at), '#' ORDER BY h.id)) FROM public.cattle_health_logs h;
\echo === PALPATIONS WHOSE DAY CHANGES WITH 125 (by company; "other" must be 0: only records captured from 18:00 should move)
SELECT l.tenant_id AS company, count(*) AS palpations,
       count(*) FILTER (WHERE x.new_day <> x.old_day) AS moves_one_day_back,
       count(*) FILTER (WHERE x.new_day <> x.old_day AND (x.new_day <> x.old_day - 1 OR h.created_at IS NULL OR abs(extract(epoch FROM h.event_date - h.created_at)) > 3600)) AS other
  FROM public.cattle_health_logs h
  JOIN public.cattle_livestock l ON l.id = h.livestock_id
 CROSS JOIN LATERAL (SELECT h.event_date::date AS old_day, public.fn_event_ts_cdmx(h.event_date, h.created_at)::date AS new_day) x
 WHERE upper(translate(h.event_type, 'Óó', 'Oo')) = 'PALPACION'
 GROUP BY 1 ORDER BY 1;
\echo === VIEWS THAT STILL USE THE UTC DAY (information)
SELECT c.relname AS view FROM pg_class c WHERE c.relkind = 'v' AND c.relnamespace = 'public'::regnamespace AND pg_get_viewdef(c.oid) LIKE '%CURRENT_DATE%' ORDER BY 1;
\echo === DEFINITIONS (md5; change with 125)
SET LOCAL search_path = pg_catalog;
SELECT c.relname AS object, md5(pg_get_viewdef(c.oid)) AS md5 FROM pg_class c
 WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('vw_cattle_kpi', 'vw_upp_compliance_status', 'vw_psg_compliance_status', 'vw_livestock_movement_readiness', 'vw_palpation_events')
UNION ALL SELECT 'fn_repro_palpations', md5(pg_get_functiondef('public.fn_repro_palpations(integer)'::regprocedure))
ORDER BY 1;
DO $$
DECLARE
    e text := current_setting('t125.expect');
    r record;
    v_def text;
    v_old integer;
    v_new integer;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back'; END IF;
    FOR r IN SELECT * FROM (VALUES
            ('vw_cattle_kpi', 'CURRENT_DATE - cl.birth_date', 'public.fn_livestock_chat_today() - cl.birth_date', 1),
            ('vw_upp_compliance_status', 'CURRENT_DATE - (pu.last_update_at)::date', 'public.fn_livestock_chat_today() - (pu.last_update_at)::date', 3),
            ('vw_psg_compliance_status', ', 12)) AS validity_status', ', 12), public.fn_livestock_chat_today()) AS validity_status', 1),
            ('vw_livestock_movement_readiness', 'CURRENT_DATE - cl.tb_test_date', 'public.fn_livestock_chat_today() - cl.tb_test_date', 2),
            ('vw_livestock_movement_readiness', 'CURRENT_DATE - cl.br_test_date', 'public.fn_livestock_chat_today() - cl.br_test_date', 2),
            ('vw_livestock_movement_readiness', '''TB''::character varying)', '''TB''::character varying, public.fn_livestock_chat_today())', 2),
            ('vw_livestock_movement_readiness', '''BR''::character varying)', '''BR''::character varying, public.fn_livestock_chat_today())', 2),
            ('vw_palpation_events', '(h.event_date)::date AS event_date', '(public.fn_event_ts_cdmx(h.event_date, h.created_at))::date AS event_date', 1),
            ('fn_repro_palpations', 'h.event_date::date', 'public.fn_event_ts_cdmx(h.event_date, h.created_at)::date', 1)
        ) AS g(obj, old_text, new_text, n) LOOP
        v_def := CASE WHEN r.obj = 'fn_repro_palpations' THEN pg_get_functiondef('public.fn_repro_palpations(integer)'::regprocedure) ELSE pg_get_viewdef(format('public.%I', r.obj)::regclass) END;
        v_old := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
        v_new := (length(v_def) - length(replace(v_def, r.new_text, ''))) / length(r.new_text);
        IF v_old <> (CASE WHEN e = 'applied' THEN 0 ELSE r.n END) OR v_new <> (CASE WHEN e = 'applied' THEN r.n ELSE 0 END) THEN
            RAISE EXCEPTION 'STATE FAIL (%): %, text "%": % old and % new, % expected', e, r.obj, r.old_text, v_old, v_new, r.n;
        END IF;
    END LOOP;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
ROLLBACK;
