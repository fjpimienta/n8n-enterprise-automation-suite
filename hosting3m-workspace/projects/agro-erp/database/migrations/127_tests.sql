-- 127_tests.sql: LOCAL / throwaway database only. Everything is rolled back.
-- psql -X -v ON_ERROR_STOP=1 -f 127_tests.sql        Needs crud_models with the salida_ganado row in its 'before' state.
\set ON_ERROR_STOP on
BEGIN;
\set embedded true
CREATE TEMP TABLE t127_before ON COMMIT DROP AS SELECT * FROM public.crud_models;
CREATE FUNCTION pg_temp.ok(p_cond boolean, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL %', p_label; END IF;
    RAISE NOTICE 'OK %', p_label;
END $$;
-- Same rule as the gateway node "Security Validation": role in the comma-separated list of allowed_roles_insert.
CREATE FUNCTION pg_temp.can(p_role text) RETURNS boolean LANGUAGE sql AS $$
    SELECT p_role = ANY (SELECT upper(btrim(r)) FROM unnest(string_to_array(allowed_roles_insert, ',')) r) FROM public.crud_models WHERE model_name = 'salida_ganado'
$$;
SELECT pg_temp.ok(pg_temp.can('EDITOR') AND pg_temp.can('ADMIN'), 'T1 before: EDITOR and ADMIN can sell directly');
\ir 127_direct_sale_admin_only.sql
SELECT pg_temp.ok(pg_temp.can('ADMIN') AND NOT pg_temp.can('EDITOR') AND NOT pg_temp.can('OWNER') AND NOT pg_temp.can('CUSTOMER'), 'T2 after: only ADMIN');
SELECT pg_temp.ok((SELECT count(*) FROM (SELECT to_jsonb(c) FROM public.crud_models c EXCEPT SELECT to_jsonb(b) FROM t127_before b) x) = 1, 'T3 exactly one row differs');
SELECT pg_temp.ok((SELECT to_jsonb(c) - 'allowed_roles_insert' FROM public.crud_models c WHERE model_name = 'salida_ganado')
                = (SELECT to_jsonb(b) - 'allowed_roles_insert' FROM t127_before b WHERE model_name = 'salida_ganado'), 'T4 only allowed_roles_insert differs');
\ir 127_direct_sale_admin_only.sql
SELECT pg_temp.ok(pg_temp.can('ADMIN') AND NOT pg_temp.can('EDITOR'), 'T5 running it twice is harmless');
\ir 127_rollback.sql
SELECT pg_temp.ok(NOT EXISTS (SELECT to_jsonb(c) FROM public.crud_models c EXCEPT SELECT to_jsonb(b) FROM t127_before b), 'T6 the rollback restores every row');
UPDATE public.crud_models SET allowed_roles_insert = 'ADMIN,OWNER' WHERE model_name = 'salida_ganado';
\set ON_ERROR_STOP off
SAVEPOINT s;
\ir 127_direct_sale_admin_only.sql
ROLLBACK TO SAVEPOINT s;
\set ON_ERROR_STOP on
SELECT pg_temp.ok((SELECT allowed_roles_insert FROM public.crud_models WHERE model_name = 'salida_ganado') = 'ADMIN,OWNER', 'T7 an unexpected value aborts (the ERROR above is expected)');
\echo '127 tests: ALL OK'
ROLLBACK;
