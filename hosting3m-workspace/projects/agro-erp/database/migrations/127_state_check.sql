-- 127_state_check.sql: READ ONLY. psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 127_state_check.sql
-- The FINGERPRINT must be identical before and after: it covers every crud_models row except the one value 127 changes.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT set_config('t127.expect', :'expect', false) AS expect;
\echo === FINGERPRINT (must not change)
SELECT count(*) AS models,
       md5(string_agg((CASE WHEN c.model_name = 'salida_ganado' THEN to_jsonb(c) - 'allowed_roles_insert' ELSE to_jsonb(c) END)::text, '#' ORDER BY c.model_name)) AS md5
  FROM public.crud_models c;
\echo === THE MODEL
SELECT model_name, table_name, allowed_ops, allowed_roles_insert FROM public.crud_models WHERE table_name = 'sp_procesar_salida_ganado';
DO $$
DECLARE
    e       text := current_setting('t127.expect');
    v_rows  integer;
    v_roles text;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back'; END IF;
    SELECT count(*), max(replace(allowed_roles_insert, ' ', '')) INTO v_rows, v_roles FROM public.crud_models
     WHERE table_name = 'sp_procesar_salida_ganado' AND model_name = 'salida_ganado';
    IF v_rows <> 1 OR (SELECT count(*) FROM public.crud_models WHERE table_name = 'sp_procesar_salida_ganado') <> 1 THEN
        RAISE EXCEPTION 'STATE FAIL (%): expected exactly one model for the sale procedure', e;
    END IF;
    IF v_roles IS DISTINCT FROM (CASE WHEN e = 'applied' THEN 'ADMIN' ELSE 'ADMIN,EDITOR' END) THEN
        RAISE EXCEPTION 'STATE FAIL (%): allowed_roles_insert is "%"', e, v_roles;
    END IF;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
ROLLBACK;
