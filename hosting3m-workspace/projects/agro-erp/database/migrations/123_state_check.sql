-- 123_state_check.sql: READ ONLY. psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 123_state_check.sql
-- The FINGERPRINTS block must be identical before and after (123 changes three functions only), unless somebody uses the system in between.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT set_config('t123.expect', :'expect', false) AS expect;
\echo === ENVIRONMENT
SELECT split_part(version(), ' ', 2) AS postgres_version, current_setting('TimeZone') AS timezone, CURRENT_DATE AS utc_day, public.fn_livestock_chat_today() AS cdmx_day;
\echo === FINGERPRINTS (must not change)
SELECT 'cattle_livestock' AS fingerprint, md5(string_agg(concat_ws('|', id, tenant_id, current_status, tb_test_date, br_test_date), '#' ORDER BY id)) AS md5 FROM public.cattle_livestock
UNION ALL SELECT 'historico_movimientos_count', count(*)::text FROM public.historico_movimientos
UNION ALL SELECT 'herd_free_certificates', coalesce(md5(string_agg(concat_ws('|', id, is_active, valid_until), '#' ORDER BY id)), 'empty') FROM public.herd_free_certificates;
\echo === FUNCTIONS (change with 123)
SELECT 'sal4_def', md5(pg_get_functiondef('public.sp_procesar_salida_ganado(character varying,integer,character varying,character varying)'::regprocedure))
UNION ALL SELECT 'sal5_def', md5(pg_get_functiondef('public.sp_procesar_salida_ganado(character varying,integer,character varying,character varying,uuid)'::regprocedure))
UNION ALL SELECT 'venta_def', md5(pg_get_functiondef('public.sp_procesar_venta_autorizada(uuid,integer,boolean,character varying,text,date)'::regprocedure));
\echo === OTHER FUNCTIONS THAT STILL USE THE UTC DAY (information)
SELECT p.oid::regprocedure AS routine FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace AND CASE WHEN p.prokind IN ('f', 'p') THEN pg_get_functiondef(p.oid) ILIKE '%current_date%' ELSE false END ORDER BY 1::text;
\echo === ANIMALS WITH A TEST ON DAY 60 OR 61 TODAY (counts by company; the ones this change can affect)
SELECT tenant_id, count(*) AS animals FROM public.cattle_livestock
 WHERE current_status NOT IN ('VENDIDO', 'BAJA_MORTANDAD') AND (public.fn_livestock_chat_today() - tb_test_date IN (60, 61) OR public.fn_livestock_chat_today() - br_test_date IN (60, 61))
 GROUP BY 1 ORDER BY 1;
DO $$
DECLARE
    e text := current_setting('t123.expect');
    r record;
    v text;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back'; END IF;
    FOR r IN SELECT * FROM (VALUES
            ('sal4', 'public.sp_procesar_salida_ganado(character varying,integer,character varying,character varying)', '2eb5cfdaa3a15f559bfcc3a3ce55fa0d', 'dce6d4ee5121ab819f7b3ad6b8d578c9'),
            ('sal5', 'public.sp_procesar_salida_ganado(character varying,integer,character varying,character varying,uuid)', 'e622c753ff45193c226c775a13c87383', '8f5c85a6e8a5f18d2504da617c5e088e'),
            ('venta', 'public.sp_procesar_venta_autorizada(uuid,integer,boolean,character varying,text,date)', '22d46c3078c9cfffbe94fe7b9a193d57', '355299d9c070f9e2a2db9861bab386f0')
        ) AS g(name, sig, md5_096, md5_123) LOOP
        v := md5(pg_get_functiondef(r.sig::regprocedure));
        IF v <> (CASE WHEN e = 'applied' THEN r.md5_123 ELSE r.md5_096 END) THEN
            RAISE EXCEPTION 'STATE FAIL (%): % has md5 %', e, r.name, v;
        END IF;
    END LOOP;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
ROLLBACK;
