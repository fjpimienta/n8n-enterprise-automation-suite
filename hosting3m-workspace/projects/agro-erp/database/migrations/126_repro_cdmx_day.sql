-- 126_repro_cdmx_day.sql
-- The age of the animals and the birth reports of the agent use the calendar day of Mexico City instead of the UTC day.
--
-- Why: CURRENT_DATE is the UTC day in this database, so from 18:00 in Mexico City it is already tomorrow. On the last evening of a month every
-- animal was one month older (the agent also picks the heifers for breeding by that age), and the birth reports without dates ended tomorrow.
--
-- What changes (each object is edited in place from its live definition: CURRENT_DATE -> public.fn_livestock_chat_today(), migration 099):
--   vw_animal_effective_birth            3   age in months, FUTURE_REGISTERED_DATE
--   fn_estimate_birth_from_fire_number   3   a fire number of a future month or year gives no estimate
--   sp_repro_list_births                 2   default range: the last 30 days
--   sp_repro_births_summary              3   default range: 30 days or 12 months
-- Same columns, signatures, permissions, owner, comment and tenant filters. No table, row, trigger or crud_models entry changes.
--
-- DRIFT GUARD: an object is edited only if the text to replace appears exactly the expected number of times. After the edit, undoing the
-- replacement must give the base definition byte by byte. An object already edited is skipped (safe to run twice). Anything else aborts.
-- Rollback: 126_rollback.sql. State: 126_state_check.sql. Tests: 126_tests.sql. Runbook: 126_RUNBOOK.md.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 126_repro_cdmx_day.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 126_repro_cdmx_day.sql  (COMMIT)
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
    v_path  text := current_setting('search_path');
    r       record;
    v_view  oid;
    v_func  oid;
    v_def   text;
    v_after text;
    v_props text;
    v_props2 text;
    v_utc_n integer;
    v_mx_n  integer;
    v_live_md5 text;
BEGIN
    -- With only pg_catalog in the path, the stored definitions are printed with every public object schema-qualified.
    PERFORM set_config('search_path', 'pg_catalog', true);
    IF to_regprocedure('public.fn_livestock_chat_today()') IS NULL OR public.fn_livestock_chat_today() <> (now() AT TIME ZONE 'America/Mexico_City')::date THEN
        RAISE EXCEPTION 'ABORT: fn_livestock_chat_today() (migration 099) is missing or does not return the Mexico City day.';
    END IF;

    -- utc_text: how each definition writes the UTC day (the view is printed by PostgreSQL, the functions keep their source text).
    FOR r IN SELECT * FROM (VALUES
            ('fn_estimate_birth_from_fire_number', 'public.fn_estimate_birth_from_fire_number(text)', 'current_date', 3),
            ('sp_repro_births_summary', 'public.sp_repro_births_summary(text,text,text,text,text)', 'current_date', 3),
            ('sp_repro_list_births', 'public.sp_repro_list_births(text,text,text,text,text,text)', 'current_date', 2),
            ('vw_animal_effective_birth', NULL, 'CURRENT_DATE', 3)
        ) AS g(obj, signature, utc_text, n) LOOP
        v_func := to_regprocedure(r.signature);
        v_view := CASE WHEN r.signature IS NULL THEN (SELECT oid FROM pg_class WHERE oid = to_regclass('public.' || r.obj) AND relkind = 'v' AND reloptions IS NULL) END;
        IF v_func IS NULL AND v_view IS NULL THEN
            RAISE EXCEPTION 'ABORT: % (migration 084) is missing or is not the kind of object this migration knows.', r.obj;
        END IF;
        v_def := CASE WHEN v_func IS NULL THEN pg_get_viewdef(v_view) ELSE pg_get_functiondef(v_func) END;
        -- Any spelling counts as UTC, so a hand edit in another case is reported as drift instead of being left behind.
        v_utc_n := (length(v_def) - length(replace(lower(v_def), 'current_date', ''))) / length('current_date');
        v_mx_n  := (length(v_def) - length(replace(v_def, c_today, ''))) / length(c_today);
        IF v_utc_n = 0 AND v_mx_n = r.n THEN
            RAISE NOTICE '126: % already has the expected text, skipped', r.obj;
            CONTINUE;
        END IF;
        IF NOT (v_utc_n = r.n AND v_mx_n = 0) THEN
            RAISE EXCEPTION 'ABORT: the live definition of % is not the expected one (md5 %). Nothing was changed; rebuild from the live definition.', r.obj, md5(v_def);
        END IF;
        v_live_md5 := md5(v_def);

        IF v_func IS NOT NULL THEN
            SELECT concat_ws('|', prosecdef, proconfig::text, provolatile, proleakproof, proparallel, proisstrict, procost, prorows, proacl::text,
                             proowner::regrole::text, proargnames::text, coalesce(obj_description(oid, 'pg_proc'), ''))
              INTO v_props FROM pg_proc WHERE oid = v_func;
            EXECUTE replace(v_def, r.utc_text, c_today);
            SELECT concat_ws('|', prosecdef, proconfig::text, provolatile, proleakproof, proparallel, proisstrict, procost, prorows, proacl::text,
                             proowner::regrole::text, proargnames::text, coalesce(obj_description(oid, 'pg_proc'), ''))
              INTO v_props2 FROM pg_proc WHERE oid = v_func;
            v_after := pg_get_functiondef(v_func);
        ELSE
            SELECT concat_ws('|', c.relacl::text, c.relowner::regrole::text, coalesce(obj_description(c.oid, 'pg_class'), ''),
                             (SELECT string_agg(concat_ws(' ', a.attnum, a.attname, format_type(a.atttypid, a.atttypmod), a.attacl::text), ',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid))
              INTO v_props FROM pg_class c WHERE c.oid = v_view;
            -- PostgreSQL can print a cast differently once a printed view is stored again. Storing the same text first gives the base the
            -- result is compared with; it does not change what the view returns.
            EXECUTE format('CREATE OR REPLACE VIEW public.%I AS %s', r.obj, v_def);
            v_def := pg_get_viewdef(v_view);
            EXECUTE format('CREATE OR REPLACE VIEW public.%I AS %s', r.obj, replace(v_def, r.utc_text, c_today));
            SELECT concat_ws('|', c.relacl::text, c.relowner::regrole::text, coalesce(obj_description(c.oid, 'pg_class'), ''),
                             (SELECT string_agg(concat_ws(' ', a.attnum, a.attname, format_type(a.atttypid, a.atttypmod), a.attacl::text), ',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid))
              INTO v_props2 FROM pg_class c WHERE c.oid = v_view;
            v_after := pg_get_viewdef(v_view);
        END IF;
        IF v_props IS DISTINCT FROM v_props2 THEN
            RAISE EXCEPTION 'ABORT: the columns, permissions, owner or comment of % changed', r.obj;
        END IF;
        -- Proof that nothing else moved: undoing the replacement on the new stored text must give the base text, byte by byte.
        IF v_after = v_def OR replace(v_after, c_today, r.utc_text) <> v_def OR strpos(v_after, r.utc_text) > 0 THEN
            RAISE EXCEPTION 'ABORT: % has an unexpected definition after the change (md5 %)', r.obj, md5(v_after);
        END IF;
        RAISE NOTICE '126: % changed (md5 % -> %)', r.obj, v_live_md5, md5(v_after);
    END LOOP;
    PERFORM set_config('search_path', v_path, true);
    RAISE NOTICE '126: OK';
END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 126 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 126 rolled back ***'
\endif
\endif
