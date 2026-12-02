-- 118_state_check.sql: READ-ONLY (BEGIN READ ONLY ... ROLLBACK).
-- psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 118_state_check.sql
--
-- * 118 disables two crud_models rows (cattle_tenants, pending_user_query). The md5 and the count of EVERY OTHER crud_models row must be identical in every state.
-- * When the backup table exists, the two rows must equal their backup row outside the five columns 118 changes (allowed_ops and the four allowed_roles_*).
-- * Save the output of "before", "applied" and "rolled_back" in the runbook record and diff the FINGERPRINT block.
-- * Aggregated output only: counts, booleans and hashes. No row values.
\set ON_ERROR_STOP on
\if :{?expect}
\else
\set expect ''
\endif
BEGIN READ ONLY;
SELECT set_config('t118.expect', :'expect', true) AS expect;

\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version,
       now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;

\echo === FINGERPRINT (must be identical at every step)
SELECT 'other_crud_models' AS fingerprint,
       coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name, row_to_json(c)::text)), 'empty') AS value
  FROM public.crud_models c
 WHERE c.model_name NOT IN ('cattle_tenants', 'pending_user_query')
UNION ALL SELECT 'other_crud_models_count', count(*)::text FROM public.crud_models
 WHERE model_name NOT IN ('cattle_tenants', 'pending_user_query');

\echo === THE TWO MODELS (aggregates)
SELECT (SELECT count(*) FROM public.crud_models WHERE model_name IN ('cattle_tenants', 'pending_user_query')) AS rows_found,
       (SELECT count(*) FROM public.crud_models
         WHERE (model_name = 'cattle_tenants' AND table_name = 'cattle_tenants') OR (model_name = 'pending_user_query' AND table_name = 'pending_user_query')) AS rows_with_expected_table,
       (SELECT count(*) FROM public.crud_models
         WHERE model_name IN ('cattle_tenants', 'pending_user_query') AND allowed_ops = '{}') AS rows_with_empty_ops,
       (SELECT count(*) FROM public.crud_models
         WHERE model_name IN ('cattle_tenants', 'pending_user_query')
           AND allowed_roles_select = 'NONE' AND allowed_roles_insert = 'NONE' AND allowed_roles_update = 'NONE' AND allowed_roles_delete = 'NONE') AS rows_with_all_roles_none,
       (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.crud_models'::regclass AND NOT tgisinternal) AS crud_models_triggers;

\echo === BACKUP TABLE
SELECT to_regclass('public.crud_models_backup_20261201_118') IS NOT NULL AS backup_exists;

\echo === ASSERTIONS
DO $$
DECLARE
    v_expect    text := current_setting('t118.expect');
    v_backup    text := 'public.crud_models_backup_20261201_118';
    v_cols      text[] := ARRAY['allowed_ops', 'allowed_roles_select', 'allowed_roles_insert', 'allowed_roles_update', 'allowed_roles_delete'];
    v_rows      integer;
    v_tbl_ok    integer;
    v_disabled  integer;
    v_has_bak   boolean := to_regclass('public.crud_models_backup_20261201_118') IS NOT NULL;
    v_bak_rows  integer := 0;
    v_same_rest integer := 0;
    v_equal     integer := 0;
BEGIN
    IF v_expect NOT IN ('before', 'applied', 'rolled_back') THEN
        RAISE EXCEPTION 'expect must be before, applied or rolled_back (got %)', v_expect;
    END IF;
    SELECT count(*) INTO v_rows FROM public.crud_models WHERE model_name IN ('cattle_tenants', 'pending_user_query');
    SELECT count(*) INTO v_tbl_ok FROM public.crud_models
     WHERE (model_name = 'cattle_tenants' AND table_name = 'cattle_tenants') OR (model_name = 'pending_user_query' AND table_name = 'pending_user_query');
    IF v_rows <> 2 OR v_tbl_ok <> 2 THEN
        RAISE EXCEPTION 'FAIL: expected exactly the two model rows with their own table in every state (rows: %, with the expected table: %)', v_rows, v_tbl_ok;
    END IF;
    SELECT count(*) INTO v_disabled FROM public.crud_models
     WHERE model_name IN ('cattle_tenants', 'pending_user_query')
       AND allowed_ops = '{}' AND allowed_roles_select = 'NONE' AND allowed_roles_insert = 'NONE'
       AND allowed_roles_update = 'NONE' AND allowed_roles_delete = 'NONE';

    IF v_has_bak THEN
        EXECUTE format('SELECT count(*) FROM %s', v_backup) INTO v_bak_rows;
        -- "other columns unchanged": every column except the five that 118 changes is equal to the backup row
        EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND (to_jsonb(c) - %L::text[]) = (to_jsonb(b) - %L::text[])', v_backup, v_cols, v_cols)
           INTO v_same_rest;
        EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND row_to_json(b)::text = row_to_json(c)::text', v_backup)
           INTO v_equal;
        RAISE NOTICE 'backup: % row(s); equal outside the five columns: %; fully equal: %', v_bak_rows, v_same_rest, v_equal;
        IF v_bak_rows <> 2 OR v_same_rest <> 2 THEN
            RAISE EXCEPTION 'FAIL: the backup must hold exactly the two rows and both must equal the current rows outside the five columns (backup rows: %, equal: %)', v_bak_rows, v_same_rest;
        END IF;
    END IF;

    IF v_expect = 'before' THEN
        IF v_disabled <> 0 THEN RAISE EXCEPTION 'FAIL: expected no model disabled before 118 (disabled: %)', v_disabled; END IF;
        IF v_has_bak THEN RAISE EXCEPTION 'FAIL: the backup table exists before 118'; END IF;
    ELSIF v_expect = 'applied' THEN
        IF v_disabled <> 2 THEN RAISE EXCEPTION 'FAIL: expected both models disabled (disabled: %)', v_disabled; END IF;
        IF NOT v_has_bak THEN RAISE EXCEPTION 'FAIL: the backup table is missing after 118'; END IF;
    ELSE
        IF NOT v_has_bak THEN RAISE EXCEPTION 'FAIL: the backup table is missing (nothing to roll back to)'; END IF;
        IF v_equal <> 2 THEN RAISE EXCEPTION 'FAIL: expected both rows equal to their backup after the rollback (equal: %)', v_equal; END IF;
    END IF;
    RAISE NOTICE '118 state check OK (expect=%)', v_expect;
END $$;

ROLLBACK;
