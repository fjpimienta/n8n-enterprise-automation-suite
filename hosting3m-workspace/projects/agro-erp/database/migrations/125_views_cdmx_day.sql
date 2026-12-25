-- 125_views_cdmx_day.sql
-- The compliance views, the herd KPI view and the palpation dates use the calendar day of Mexico City instead of the UTC day.
--
-- Why: CURRENT_DATE is the UTC day in this database, so from 18:00 in Mexico City it is already tomorrow. A PSG licence was shown as expired on
-- its last day, a UPP counted one more day without an update, and a TB / Brucellosis test on its day 60 was shown as expired. The palpations the
-- agent stores without a stated date keep the UTC instant, so one logged after 18:00 was read as an event of the next day.
--
-- What changes (each object is edited in place from its live definition; same columns, permissions, owner and comment):
--   vw_cattle_kpi, vw_upp_compliance_status      CURRENT_DATE -> public.fn_livestock_chat_today()   (migration 099: the Mexico City day)
--   vw_psg_compliance_status                     fn_psg_validity_status(...) gets that day as its 4th argument (the default is CURRENT_DATE)
--   vw_livestock_movement_readiness              both: the 60 days, and the 3rd argument of fn_is_herd_free(...)
--   vw_palpation_events, fn_repro_palpations     event_date::date -> fn_event_ts_cdmx(event_date, created_at)::date   (migration 067, as in the event log)
-- vw_palpation_herd reads vw_palpation_events and needs no edit. The limits (60, 300 and 365 days, 12 months) and every tenant filter stay as they are.
-- production_units.last_update_at is not converted: it holds the local time printed on the official document, not a UTC instant.
-- No table, row, trigger or crud_models entry changes.
--
-- DRIFT GUARD: an object is edited only if each text to replace appears exactly the expected number of times. After the edit, undoing the
-- replacements must give the base definition byte by byte. An object already edited is skipped (safe to run twice). Anything else aborts.
-- Rollback: 125_rollback.sql. State: 125_state_check.sql. Tests: 125_tests.sql. Runbook: 125_RUNBOOK.md.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 125_views_cdmx_day.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 125_views_cdmx_day.sql  (COMMIT)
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
    v_path   text := current_setting('search_path');
    r        record;
    p        record;
    v_def    text;
    v_new    text;
    v_after  text;
    v_back   text;
    v_props  text;
    v_props2 text;
    v_old_n  integer;
    v_new_n  integer;
    v_state  text;
    v_this   text;
    v_live_md5 text;
BEGIN
    -- With only pg_catalog in the path, the stored definitions are printed with every public object schema-qualified.
    PERFORM set_config('search_path', 'pg_catalog', true);
    IF to_regprocedure('public.fn_livestock_chat_today()') IS NULL OR public.fn_livestock_chat_today() <> (now() AT TIME ZONE 'America/Mexico_City')::date THEN
        RAISE EXCEPTION 'ABORT: fn_livestock_chat_today() (migration 099) is missing or does not return the Mexico City day.';
    END IF;
    IF to_regprocedure('public.fn_event_ts_cdmx(timestamp without time zone,timestamp without time zone)') IS NULL
       OR public.fn_event_ts_cdmx('2026-01-02 03:00', '2026-01-02 03:00') <> '2026-01-01 21:00'
       OR public.fn_event_ts_cdmx('2026-01-02 00:00', '2026-01-05 03:00') <> '2026-01-02 00:00' THEN
        RAISE EXCEPTION 'ABORT: fn_event_ts_cdmx() (migration 067) is missing or does not follow the expected rule.';
    END IF;
    IF to_regprocedure('public.fn_is_herd_free(uuid,character varying,date)') IS NULL
       OR to_regprocedure('public.fn_psg_validity_status(date,date,integer,date)') IS NULL
       OR to_regprocedure('public.fn_repro_palpations(integer)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: fn_is_herd_free (024), fn_psg_validity_status (014) or fn_repro_palpations (086) not found.';
    END IF;

    CREATE TEMP TABLE t125_edits (obj text, old_text text, new_text text, n integer) ON COMMIT DROP;
    INSERT INTO pg_temp.t125_edits VALUES
        ('vw_cattle_kpi', 'CURRENT_DATE - cl.birth_date', 'public.fn_livestock_chat_today() - cl.birth_date', 1),
        ('vw_upp_compliance_status', 'CURRENT_DATE - (pu.last_update_at)::date', 'public.fn_livestock_chat_today() - (pu.last_update_at)::date', 3),
        ('vw_psg_compliance_status', ', 12)) AS validity_status', ', 12), public.fn_livestock_chat_today()) AS validity_status', 1),
        ('vw_livestock_movement_readiness', 'CURRENT_DATE - cl.tb_test_date', 'public.fn_livestock_chat_today() - cl.tb_test_date', 2),
        ('vw_livestock_movement_readiness', 'CURRENT_DATE - cl.br_test_date', 'public.fn_livestock_chat_today() - cl.br_test_date', 2),
        ('vw_livestock_movement_readiness', '''TB''::character varying)', '''TB''::character varying, public.fn_livestock_chat_today())', 2),
        ('vw_livestock_movement_readiness', '''BR''::character varying)', '''BR''::character varying, public.fn_livestock_chat_today())', 2),
        ('vw_palpation_events', '(h.event_date)::date AS event_date', '(public.fn_event_ts_cdmx(h.event_date, h.created_at))::date AS event_date', 1),
        ('fn_repro_palpations', 'h.event_date::date', 'public.fn_event_ts_cdmx(h.event_date, h.created_at)::date', 1);

    FOR r IN SELECT DISTINCT obj FROM pg_temp.t125_edits ORDER BY obj LOOP
        IF r.obj <> 'fn_repro_palpations' AND NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass('public.' || r.obj) AND relkind = 'v' AND reloptions IS NULL) THEN
            RAISE EXCEPTION 'ABORT: view % is missing or has options this migration does not know.', r.obj;
        END IF;
        v_def := CASE WHEN r.obj = 'fn_repro_palpations' THEN pg_get_functiondef('public.fn_repro_palpations(integer)'::regprocedure) ELSE pg_get_viewdef(format('public.%I', r.obj)::regclass) END;
        v_state := NULL;
        FOR p IN SELECT * FROM pg_temp.t125_edits e WHERE e.obj = r.obj LOOP
            v_old_n := (length(v_def) - length(replace(v_def, p.old_text, ''))) / length(p.old_text);
            v_new_n := (length(v_def) - length(replace(v_def, p.new_text, ''))) / length(p.new_text);
            v_this := CASE WHEN v_old_n = p.n AND v_new_n = 0 THEN 'pending' WHEN v_old_n = 0 AND v_new_n = p.n THEN 'done' ELSE 'drift' END;
            v_state := CASE WHEN v_state IS NULL OR v_state = v_this THEN v_this ELSE 'drift' END;
        END LOOP;
        IF v_state = 'done' THEN
            RAISE NOTICE '125: % already has the expected text, skipped', r.obj;
            CONTINUE;
        END IF;
        IF v_state = 'drift' THEN
            RAISE EXCEPTION 'ABORT: the live definition of % is not the expected one (md5 %). Nothing was changed; rebuild from the live definition.', r.obj, md5(v_def);
        END IF;

        v_live_md5 := md5(v_def);
        IF r.obj <> 'fn_repro_palpations' THEN
            -- PostgreSQL prints some casts differently once a printed view is stored again ((ARRAY[..])::text[]). Storing the same text first
            -- gives the base the result is compared with; it does not change what the view returns.
            SELECT concat_ws('|', c.relacl::text, c.relowner::regrole::text, coalesce(obj_description(c.oid, 'pg_class'), ''),
                             (SELECT string_agg(concat_ws(' ', a.attnum, a.attname, format_type(a.atttypid, a.atttypmod), a.attacl::text), ',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid))
              INTO v_props FROM pg_class c WHERE c.oid = format('public.%I', r.obj)::regclass;
            EXECUTE format('CREATE OR REPLACE VIEW public.%I AS %s', r.obj, v_def);
            v_def := pg_get_viewdef(format('public.%I', r.obj)::regclass);
        END IF;
        v_new := v_def;
        FOR p IN SELECT * FROM pg_temp.t125_edits e WHERE e.obj = r.obj LOOP
            v_new := replace(v_new, p.old_text, p.new_text);
        END LOOP;

        IF r.obj = 'fn_repro_palpations' THEN
            SELECT concat_ws('|', prosecdef, proconfig::text, provolatile, proleakproof, proparallel, proisstrict, procost, prorows, proacl::text,
                             proowner::regrole::text, proargnames::text, coalesce(obj_description(oid, 'pg_proc'), ''))
              INTO v_props FROM pg_proc WHERE oid = 'public.fn_repro_palpations(integer)'::regprocedure;
            EXECUTE v_new;
            SELECT concat_ws('|', prosecdef, proconfig::text, provolatile, proleakproof, proparallel, proisstrict, procost, prorows, proacl::text,
                             proowner::regrole::text, proargnames::text, coalesce(obj_description(oid, 'pg_proc'), ''))
              INTO v_props2 FROM pg_proc WHERE oid = 'public.fn_repro_palpations(integer)'::regprocedure;
        ELSE
            EXECUTE format('CREATE OR REPLACE VIEW public.%I AS %s', r.obj, v_new);
            SELECT concat_ws('|', c.relacl::text, c.relowner::regrole::text, coalesce(obj_description(c.oid, 'pg_class'), ''),
                             (SELECT string_agg(concat_ws(' ', a.attnum, a.attname, format_type(a.atttypid, a.atttypmod), a.attacl::text), ',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid))
              INTO v_props2 FROM pg_class c WHERE c.oid = format('public.%I', r.obj)::regclass;
        END IF;
        IF v_props IS DISTINCT FROM v_props2 THEN
            RAISE EXCEPTION 'ABORT: the columns, permissions, owner or comment of % changed', r.obj;
        END IF;

        -- Proof that nothing else moved: undoing the replacements on the new stored text must give the base text, byte by byte.
        v_after := CASE WHEN r.obj = 'fn_repro_palpations' THEN pg_get_functiondef('public.fn_repro_palpations(integer)'::regprocedure) ELSE pg_get_viewdef(format('public.%I', r.obj)::regclass) END;
        v_back := v_after;
        FOR p IN SELECT * FROM pg_temp.t125_edits e WHERE e.obj = r.obj LOOP
            v_back := replace(v_back, p.new_text, p.old_text);
        END LOOP;
        IF v_after = v_def OR v_back <> v_def OR v_after LIKE '%CURRENT_DATE%' THEN
            RAISE EXCEPTION 'ABORT: % has an unexpected definition after the change (md5 %)', r.obj, md5(v_after);
        END IF;
        RAISE NOTICE '125: % changed (md5 % -> %)', r.obj, v_live_md5, md5(v_after);
    END LOOP;
    DROP TABLE pg_temp.t125_edits;
    PERFORM set_config('search_path', v_path, true);
    RAISE NOTICE '125: OK';
END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 125 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 125 rolled back ***'
\endif
\endif
