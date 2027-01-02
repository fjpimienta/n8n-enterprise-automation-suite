-- 131_state_check.sql: READ ONLY. psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 131_state_check.sql
-- FINGERPRINTS must be identical before and after 131, unless somebody uses the system in between. Counts and md5 only: no person, amount or text is printed.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT set_config('t131.expect', :'expect', false) AS expect;
\echo === FINGERPRINTS (must not change)
SELECT 'other crud_models' AS fingerprint, count(*) AS row_count, md5(string_agg(to_jsonb(c)::text, '#' ORDER BY c.model_name)) AS md5
  FROM public.crud_models c WHERE c.model_name <> 'offline_livestock_backup_131'
UNION ALL SELECT 'current weights', count(*), md5(string_agg(concat_ws('|', l.id, l.tenant_id, l.current_weight_kg, l.current_status), '#' ORDER BY l.id)) FROM public.cattle_livestock l
UNION ALL SELECT 'cattle_weight_logs', count(*), md5(string_agg(to_jsonb(w)::text, '#' ORDER BY w.id)) FROM public.cattle_weight_logs w
UNION ALL SELECT 'cattle_health_logs', count(*), md5(string_agg(to_jsonb(h)::text, '#' ORDER BY h.id)) FROM public.cattle_health_logs h
UNION ALL SELECT 'cattle_expenses', count(*), md5(string_agg(to_jsonb(e)::text, '#' ORDER BY e.id)) FROM public.cattle_expenses e
UNION ALL SELECT 'offline_capture_ledger', count(*), md5(string_agg(to_jsonb(o)::text, '#' ORDER BY o.id_company, o.user_email, o.capture_id)) FROM public.offline_capture_ledger o;
\echo === Roles that may record each kind (information)
SELECT model_name, allowed_roles_insert FROM public.crud_models
 WHERE model_name IN ('cattle_weight_logs', 'cattle_health_logs', 'cattle_expenses', 'register_birth_panel') ORDER BY 1;
\echo === Triggers of the three tables (information)
SELECT t.tgrelid::regclass AS table_name, t.tgname, p.proname, md5(p.prosrc) AS md5 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
 WHERE NOT t.tgisinternal AND t.tgrelid IN ('public.cattle_weight_logs'::regclass, 'public.cattle_health_logs'::regclass, 'public.cattle_expenses'::regclass) ORDER BY 1, 2;
DO $$
DECLARE
    e        text := current_setting('t131.expect');
    v_sp     text := (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.sp_offline_capture(integer,text,text,text,text,character varying)'));
    v_weight text := (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.update_current_weight()'));
    v_check  text := (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'offline_capture_ledger_kind_check' AND conrelid = 'public.offline_capture_ledger'::regclass);
    v_saved  boolean := to_regclass('public.offline_livestock_backup_131') IS NOT NULL;
    m        record;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back'; END IF;
    SELECT * INTO m FROM public.crud_models WHERE model_name = 'offline_livestock_backup_131';
    IF e IN ('before', 'rolled_back') AND (md5(v_sp) IS DISTINCT FROM '863700cd94bc013db9bbbbac52abb865' OR v_weight IS NULL OR v_weight LIKE '%131:offline-livestock%') THEN
        RAISE EXCEPTION 'STATE FAIL (%): the functions are not the ones before 131', e;
    END IF;
    IF e = 'before' THEN
        IF v_saved OR m.model_name IS NOT NULL OR v_check LIKE '%LIVESTOCK%' THEN RAISE EXCEPTION 'STATE FAIL (before): an object of 131 already exists'; END IF;
    ELSE
        IF NOT v_saved OR m.model_name IS NULL OR v_check NOT LIKE '%LIVESTOCK_BIRTH%' THEN RAISE EXCEPTION 'STATE FAIL (%): an object of 131 is missing', e; END IF;
        IF m.allowed_ops::text <> '{}' OR concat_ws(',', m.allowed_roles_select, m.allowed_roles_insert, m.allowed_roles_update, m.allowed_roles_delete) <> 'NONE,NONE,NONE,NONE' THEN
            RAISE EXCEPTION 'STATE FAIL (%): the saved code is reachable through the gateway', e;
        END IF;
        IF e = 'applied' AND (md5(v_sp) IS DISTINCT FROM 'd326b27066334b429f5a2e5cc4e6fd37' OR v_weight NOT LIKE '%131:offline-livestock%fn_agri_today_cdmx()%') THEN
            RAISE EXCEPTION 'STATE FAIL (applied): the functions are not the ones of 131';
        END IF;
    END IF;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
ROLLBACK;
