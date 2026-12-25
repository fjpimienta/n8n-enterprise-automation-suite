-- 123_sale_validity_cdmx_day.sql
-- The 60-day validity of the TB / Brucellosis tests, the validity of the herd-free certificate and the "not in the future" check of the
-- movement date use the calendar day of Mexico City instead of the UTC day.
--
-- Why: CURRENT_DATE is the UTC day in this database. From 18:00 in Mexico City it is already tomorrow, so a test on its day 60 was accepted in
-- the morning and refused in the evening, a certificate valid until today was refused from 18:00, and tomorrow was accepted as movement date.
--
-- What changes, in three functions (same signatures; each one is edited in place from its live definition):
--   sp_procesar_salida_ganado      4- and 5-parameter overloads (direct sale from the web panel)
--   sp_procesar_venta_autorizada   approval of the sale orders
--   CURRENT_DATE                   -> public.fn_livestock_chat_today()   (migration 099: the Mexico City day)
--   fn_is_herd_free(unit, 'TB')    -> the same call with that day as its third argument (the default is CURRENT_DATE); also 'BR'
-- The limit is still 60 days. No table, row, trigger, permission or crud_models entry changes, and every tenant filter stays as it is.
-- Not touched: the legacy 1-parameter overload of sp_procesar_salida_ganado (the gateway does not call it) and the compliance views.
--
-- DRIFT GUARD: a function is edited only if its live text is exactly the 096 one (md5 of pg_get_functiondef). If it is already the 123 text it is
-- skipped (safe to run twice). Anything else aborts and changes nothing.
-- Rollback: 123_rollback.sql. State: 123_state_check.sql. Tests: 123_tests.sql. Runbook: 123_RUNBOOK.md.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 123_sale_validity_cdmx_day.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 123_sale_validity_cdmx_day.sql  (COMMIT)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '10s';

DO $$
DECLARE
    c_today constant text := 'public.fn_livestock_chat_today()';
    r        record;
    v_def    text;
    v_new    text;
    v_before text;
    v_after  text;
BEGIN
    IF to_regprocedure('public.fn_livestock_chat_today()') IS NULL OR public.fn_livestock_chat_today() <> (now() AT TIME ZONE 'America/Mexico_City')::date THEN
        RAISE EXCEPTION 'ABORT: fn_livestock_chat_today() (migration 099) is missing or does not return the Mexico City day.';
    END IF;
    IF to_regprocedure('public.fn_is_herd_free(uuid,character varying,date)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: fn_is_herd_free(uuid,varchar,date) (migration 024) not found.';
    END IF;
    FOR r IN SELECT * FROM (VALUES
            ('sal4', 'public.sp_procesar_salida_ganado(character varying,integer,character varying,character varying)', '2eb5cfdaa3a15f559bfcc3a3ce55fa0d', 'dce6d4ee5121ab819f7b3ad6b8d578c9'),
            ('sal5', 'public.sp_procesar_salida_ganado(character varying,integer,character varying,character varying,uuid)', 'e622c753ff45193c226c775a13c87383', '8f5c85a6e8a5f18d2504da617c5e088e'),
            ('venta', 'public.sp_procesar_venta_autorizada(uuid,integer,boolean,character varying,text,date)', '22d46c3078c9cfffbe94fe7b9a193d57', '355299d9c070f9e2a2db9861bab386f0')
        ) AS g(name, sig, md5_096, md5_123) LOOP
        IF to_regprocedure(r.sig) IS NULL THEN
            RAISE EXCEPTION 'ABORT: % not found.', r.sig;
        END IF;
        v_def := pg_get_functiondef(r.sig::regprocedure);
        IF md5(v_def) = r.md5_123 THEN
            RAISE NOTICE '123: % already has the 123 text, skipped', r.name;
            CONTINUE;
        END IF;
        IF md5(v_def) <> r.md5_096 THEN
            RAISE EXCEPTION 'ABORT: the live definition of % is not the expected one (md5 %). Nothing was changed; rebuild from the live definition.', r.sig, md5(v_def);
        END IF;
        SELECT concat_ws('|', prosecdef, proconfig::text, provolatile, proleakproof, proparallel, proisstrict, procost, prorows,
                         proacl::text, proowner::regrole::text, proargnames::text, coalesce(obj_description(oid, 'pg_proc'), ''))
          INTO v_before FROM pg_proc WHERE oid = r.sig::regprocedure;
        v_new := v_def;
        v_new := replace(v_new, 'CURRENT_DATE', c_today);
        v_new := replace(v_new, 'fn_is_herd_free(v_unit_id, ''TB'')', 'fn_is_herd_free(v_unit_id, ''TB'', ' || c_today || ')');
        v_new := replace(v_new, 'fn_is_herd_free(v_unit_id, ''BR'')', 'fn_is_herd_free(v_unit_id, ''BR'', ' || c_today || ')');
        EXECUTE v_new;
        SELECT concat_ws('|', prosecdef, proconfig::text, provolatile, proleakproof, proparallel, proisstrict, procost, prorows,
                         proacl::text, proowner::regrole::text, proargnames::text, coalesce(obj_description(oid, 'pg_proc'), ''))
          INTO v_after FROM pg_proc WHERE oid = r.sig::regprocedure;
        IF v_before IS DISTINCT FROM v_after THEN
            RAISE EXCEPTION 'ABORT: the properties of % changed (before: %, after: %)', r.sig, v_before, v_after;
        END IF;
        IF md5(pg_get_functiondef(r.sig::regprocedure)) <> r.md5_123 THEN
            RAISE EXCEPTION 'ABORT: % has an unexpected definition after the change (md5 %)', r.sig, md5(pg_get_functiondef(r.sig::regprocedure));
        END IF;
        RAISE NOTICE '123: % changed (md5 % -> %)', r.name, md5(v_def), r.md5_123;
    END LOOP;
    RAISE NOTICE '123: OK';
END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 123 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 123 rolled back ***'
\endif
\endif
