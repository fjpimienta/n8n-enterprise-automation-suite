-- 130_state_check.sql: READ ONLY. psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 130_state_check.sql
-- FINGERPRINTS must be identical before and after 130, unless somebody uses the system in between. Counts and md5 only: no person, amount or text is printed.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT set_config('t130.expect', :'expect', false) AS expect;
\echo === FINGERPRINTS (must not change)
SELECT 'other crud_models' AS fingerprint, count(*) AS row_count, md5(string_agg(to_jsonb(c)::text, '#' ORDER BY c.model_name)) AS md5
  FROM public.crud_models c WHERE c.model_name NOT IN ('offline_capture', 'offline_capture_ledger')
UNION ALL SELECT 'agri_rows', count(*), md5(string_agg(concat_ws('|', r.id, r.id_company, r.planting_positions, r.alive_plants, r.last_census_date), '#' ORDER BY r.id)) FROM public.agri_rows r
UNION ALL SELECT 'agri_row_census_history', count(*), md5(string_agg((to_jsonb(h) - 'census_date')::text, '#' ORDER BY h.id)) FROM public.agri_row_census_history h
UNION ALL SELECT 'agri_expenses', count(*), md5(string_agg(to_jsonb(e)::text, '#' ORDER BY e.id)) FROM public.agri_expenses e
UNION ALL SELECT 'sp_agri_record_expense', 1, (SELECT md5(prosrc) FROM pg_proc WHERE proname = 'sp_agri_record_expense' AND pronamespace = 'public'::regnamespace);
DO $$
DECLARE
    e        text := current_setting('t130.expect');
    v_src    text := (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.sp_offline_capture(integer,text,text,text,text,character varying)'));
    v_sp     text := (SELECT md5(prosrc) FROM pg_proc WHERE proname = 'sp_agri_record_row_census' AND pronamespace = 'public'::regnamespace);
    v_hist   text := (SELECT md5(prosrc) FROM pg_proc WHERE proname = 'fn_agri_row_census_history' AND pronamespace = 'public'::regnamespace);
    v_table  regclass := to_regclass('public.offline_capture_ledger');
    v_column boolean := EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'agri_row_census_history' AND column_name = 'census_date');
    m        record;
    l        record;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back'; END IF;
    SELECT * INTO m FROM public.crud_models WHERE model_name = 'offline_capture';
    SELECT * INTO l FROM public.crud_models WHERE model_name = 'offline_capture_ledger';
    IF e IN ('before', 'rolled_back') AND (v_sp IS DISTINCT FROM 'b07312e5b6047c0c673708861bc2d6d4' OR v_hist IS DISTINCT FROM '51ac98a29463d3a26a7042f2b4c835fd') THEN
        RAISE EXCEPTION 'STATE FAIL (%): the count functions are not the ones of 080', e;
    END IF;
    IF e = 'before' THEN
        IF v_src IS NOT NULL OR v_table IS NOT NULL OR v_column OR m.model_name IS NOT NULL OR l.model_name IS NOT NULL THEN
            RAISE EXCEPTION 'STATE FAIL (before): an object of 130 already exists';
        END IF;
    ELSE
        IF v_src IS NULL OR v_table IS NULL OR NOT v_column OR m.model_name IS NULL OR l.model_name IS NULL THEN RAISE EXCEPTION 'STATE FAIL (%): an object of 130 is missing', e; END IF;
        IF l.allowed_ops::text <> '{}' OR concat_ws(',', l.allowed_roles_select, l.allowed_roles_insert, l.allowed_roles_update, l.allowed_roles_delete) <> 'NONE,NONE,NONE,NONE' THEN
            RAISE EXCEPTION 'STATE FAIL (%): the ledger is reachable through the gateway', e;
        END IF;
        IF e = 'applied' AND (v_src LIKE '%disabled by%' OR v_sp IS DISTINCT FROM 'eac1dcc8b710762ffa21664640d97090' OR v_hist IS DISTINCT FROM 'a25eca5c126648cb0306ef1227246922'
           OR m.allowed_ops::text <> '{INSERT}' OR m.allowed_roles_insert <> 'ADMIN,OWNER,EDITOR' OR m.sp_requires_tenant IS NOT TRUE) THEN
            RAISE EXCEPTION 'STATE FAIL (applied): the functions or the model are not the ones of 130';
        END IF;
        IF e = 'rolled_back' AND (v_src NOT LIKE '%disabled by%' OR m.allowed_ops::text <> '{}') THEN RAISE EXCEPTION 'STATE FAIL (rolled_back): the entry is still active'; END IF;
    END IF;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
ROLLBACK;
