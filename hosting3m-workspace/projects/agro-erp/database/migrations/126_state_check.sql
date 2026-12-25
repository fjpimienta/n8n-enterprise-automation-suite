-- 126_state_check.sql: READ ONLY. psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 126_state_check.sql
-- The FINGERPRINTS block must be identical before and after (126 changes definitions only), unless somebody uses the system in between.
-- Counts and md5 only: no animal or person is printed.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT set_config('t126.expect', :'expect', false) AS expect;
\echo === ENVIRONMENT
SELECT split_part(version(), ' ', 2) AS postgres_version, current_setting('TimeZone') AS timezone, CURRENT_DATE AS utc_day, public.fn_livestock_chat_today() AS cdmx_day;
\echo === FINGERPRINTS (must not change; ages are left out because they depend on the day)
SELECT 'vw_animal_effective_birth' AS fingerprint, count(*) AS row_count,
       md5(string_agg((to_jsonb(v) - ARRAY['age_months', 'age_months_min', 'date_quality'])::text, '#' ORDER BY v.livestock_id)) AS md5 FROM public.vw_animal_effective_birth v
UNION ALL SELECT 'birth_events', count(*), md5(string_agg(concat_ws('|', b.id, b.id_company, b.birth_date, b.calf_sex), '#' ORDER BY b.id)) FROM public.birth_events b;
\echo === ANIMALS WITH A KNOWN AGE (by company)
SELECT tenant_id AS company, count(*) AS animals, count(age_months_min) AS with_age, count(*) FILTER (WHERE age_months_min < 0) AS negative_age
  FROM public.vw_animal_effective_birth GROUP BY 1 ORDER BY 1;
\echo === EVERYTHING THAT STILL USES THE UTC DAY (information; defaults are used only when a caller sends no date)
SELECT 'view' AS kind, c.relname::text AS object FROM pg_class c
 WHERE c.relkind = 'v' AND c.relnamespace = 'public'::regnamespace AND pg_get_viewdef(c.oid) LIKE '%CURRENT_DATE%'
UNION ALL
SELECT CASE WHEN p.prosrc ~* 'current_date' THEN 'function body' ELSE 'function default' END, p.proname::text FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
   AND (p.prosrc ~* 'current_date' OR pg_get_expr(p.proargdefaults, 0) LIKE '%CURRENT_DATE%')
ORDER BY 1, 2;
DO $$
DECLARE
    c_today constant text := 'public.fn_livestock_chat_today()';
    e text := current_setting('t126.expect');
    r record;
    v_def text;
    v_utc integer;
    v_mx  integer;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back'; END IF;
    PERFORM set_config('search_path', 'pg_catalog', true);
    FOR r IN SELECT * FROM (VALUES
            ('fn_estimate_birth_from_fire_number', 'public.fn_estimate_birth_from_fire_number(text)', 3),
            ('sp_repro_births_summary', 'public.sp_repro_births_summary(text,text,text,text,text)', 3),
            ('sp_repro_list_births', 'public.sp_repro_list_births(text,text,text,text,text,text)', 2),
            ('vw_animal_effective_birth', NULL, 3)
        ) AS g(obj, signature, n) LOOP
        v_def := CASE WHEN r.signature IS NULL THEN pg_get_viewdef(to_regclass('public.' || r.obj)) ELSE pg_get_functiondef(to_regprocedure(r.signature)) END;
        IF v_def IS NULL THEN RAISE EXCEPTION 'STATE FAIL (%): % not found', e, r.obj; END IF;
        v_utc := (length(v_def) - length(replace(lower(v_def), 'current_date', ''))) / length('current_date');
        v_mx  := (length(v_def) - length(replace(v_def, c_today, ''))) / length(c_today);
        IF v_utc <> (CASE WHEN e = 'applied' THEN 0 ELSE r.n END) OR v_mx <> (CASE WHEN e = 'applied' THEN r.n ELSE 0 END) THEN
            RAISE EXCEPTION 'STATE FAIL (%): % has % UTC and % Mexico City days, % expected', e, r.obj, v_utc, v_mx, r.n;
        END IF;
        RAISE NOTICE '%: md5 %', r.obj, md5(v_def);
    END LOOP;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
ROLLBACK;
