-- 128_state_check.sql: READ ONLY. psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 128_state_check.sql
-- FINGERPRINTS must be identical before and after 128 (it adds one function and one model), unless somebody uses the system in between.
-- Counts and md5 only: no animal or person is printed.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT set_config('t128.expect', :'expect', false) AS expect;
\echo === FINGERPRINTS (must not change)
SELECT 'other crud_models' AS fingerprint, count(*) AS row_count, md5(string_agg(to_jsonb(c)::text, '#' ORDER BY c.model_name)) AS md5
  FROM public.crud_models c WHERE c.model_name <> 'register_birth_panel'
UNION ALL SELECT 'birth_events', count(*), md5(string_agg(to_jsonb(b)::text, '#' ORDER BY b.id)) FROM public.birth_events b
UNION ALL SELECT 'cattle_livestock', count(*), md5(string_agg(concat_ws('|', l.id, l.tenant_id, l.current_status, l.mother_id), '#' ORDER BY l.id)) FROM public.cattle_livestock l
UNION ALL SELECT 'sp_repro_register_birth', 1, md5(pg_get_functiondef('public.sp_repro_register_birth(text,text,text,text,text,text,text,text,text,text,text,text,text)'::regprocedure));
\echo === BIRTHS NOTED IN THE HEALTH FORM (information, by company; without_birth = no registered birth of that dam within 30 days)
SELECT l.tenant_id AS company, count(*) AS noted,
       count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.birth_events b WHERE b.dam_id = h.livestock_id AND b.id_company = l.tenant_id
                                             AND b.birth_date BETWEEN h.event_date::date - 30 AND h.event_date::date + 30)) AS without_birth
  FROM public.cattle_health_logs h JOIN public.cattle_livestock l ON l.id = h.livestock_id
 WHERE h.event_type = 'PARTO' GROUP BY 1 ORDER BY 1;
DO $$
DECLARE
    e      text := current_setting('t128.expect');
    v_oid  oid  := to_regprocedure('public.sp_register_birth_panel(integer,text,text,text,text,text,text,text)');
    v_src  text := (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.sp_register_birth_panel(integer,text,text,text,text,text,text,text)'));
    m      record;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back'; END IF;
    SELECT * INTO m FROM public.crud_models WHERE model_name = 'register_birth_panel';
    IF e = 'before' THEN
        IF v_oid IS NOT NULL OR m.model_name IS NOT NULL THEN RAISE EXCEPTION 'STATE FAIL (before): the function or the model already exists'; END IF;
    ELSE
        IF v_oid IS NULL OR m.table_name IS DISTINCT FROM 'sp_register_birth_panel' THEN RAISE EXCEPTION 'STATE FAIL (%): the function or the model is missing', e; END IF;
        IF e = 'applied' AND (v_src NOT LIKE '%sp_repro_register_birth%' OR m.allowed_ops::text <> '{INSERT}' OR m.allowed_roles_insert <> 'ADMIN,EDITOR'
                              OR m.allowed_roles_select <> 'NONE' OR m.sp_requires_tenant IS NOT TRUE) THEN
            RAISE EXCEPTION 'STATE FAIL (applied): the function or the model does not have the expected values';
        END IF;
        IF e = 'rolled_back' AND (v_src NOT LIKE '%disabled%' OR m.allowed_ops::text <> '{}' OR m.allowed_roles_insert <> 'NONE') THEN
            RAISE EXCEPTION 'STATE FAIL (rolled_back): the panel birth is still open';
        END IF;
    END IF;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
ROLLBACK;
