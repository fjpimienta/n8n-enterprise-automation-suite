-- 121_rollback.sql — disables the 27 SITDES models of migration 121 in crud_models. No DROP, no DELETE, no TRUNCATE:
-- tables, views, functions and data stay; the gateway simply stops serving them (allowed_ops '{}', roles 'NONE').
-- Re-applying 121_sitdes_production.sql re-enables them (its crud_models upsert restores the registered values).
--
--   psql -X -v ON_ERROR_STOP=1 -f 121_rollback.sql                 -> dry run (ROLLBACK)
--   psql -X -v ON_ERROR_STOP=1 -v apply=true -f 121_rollback.sql   -> commit
-- Then: 121_state_check.sql -v expect=rolled_back.
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
\if :{?embedded}
\else
BEGIN;
SET LOCAL lock_timeout = '5s';
\endif

DO $$
DECLARE
    v_before text;
    v_after  text;
    v_n      integer;
BEGIN
    SELECT md5(coalesce(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name), ''))
      INTO v_before FROM public.crud_models c WHERE coalesce(c.hooks->>'registered_by', '') <> '121_sitdes_production.sql';

    UPDATE public.crud_models
       SET allowed_ops = '{}', allowed_roles_select = 'NONE', allowed_roles_insert = 'NONE',
           allowed_roles_update = 'NONE', allowed_roles_delete = 'NONE'
     WHERE hooks->>'registered_by' = '121_sitdes_production.sql';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n NOT IN (0, 27) THEN
        RAISE EXCEPTION 'ABORT: expected 27 SITDES models, found %. Nothing was changed.', v_n;
    END IF;

    SELECT md5(coalesce(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name), ''))
      INTO v_after FROM public.crud_models c WHERE coalesce(c.hooks->>'registered_by', '') <> '121_sitdes_production.sql';
    IF v_before IS DISTINCT FROM v_after THEN
        RAISE EXCEPTION 'ABORT: another crud_models row changed. Nothing was changed.';
    END IF;
    RAISE NOTICE '121 rollback: % SITDES model(s) disabled; tables and data untouched.', v_n;
END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 121 ROLLBACK COMMITTED ***'
\else
ROLLBACK;
\echo '*** 121 ROLLBACK DRY RUN: nothing written ***'
\endif
\endif
