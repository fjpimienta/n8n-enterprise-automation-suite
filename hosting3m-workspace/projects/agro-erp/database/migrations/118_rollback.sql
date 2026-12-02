-- 118 ROLLBACK. No DROP, no DELETE, no TRUNCATE: no row and no table is removed, and the backup table is kept.
--   * Restores allowed_ops and the four allowed_roles_* of the two models (cattle_tenants, pending_user_query) from the backup table
--     crud_models_backup_20261201_118, by model_name and by the backup id. Exactly 2 rows.
--   * Every other crud_models row and every other object is untouched; the md5 of every OTHER row is compared before and after.
--
-- Usage (dry run is the default):
--   psql -X -v ON_ERROR_STOP=1 -f 118_rollback.sql                -> dry run: checks the preconditions, writes nothing, takes no lock
--   psql -X -v ON_ERROR_STOP=1 -v apply=true -f 118_rollback.sql  -> restore and COMMIT
-- Then: 118_state_check.sql -v expect=rolled_back
--
-- PRECONDITIONS (checked INSIDE the transaction; any failure aborts and changes nothing)
--   * the backup table exists and holds exactly 2 rows (one per model); crud_models has exactly one row for each, with the same id;
--   * no (non internal) trigger on crud_models;
--   * either both rows already equal their backup row ("already rolled back", nothing is changed), or both are disabled and differ from
--     the backup only in the five restored columns (anything else is a drift or a partial state: abort).
-- One transaction. lock_timeout 5s, statement_timeout 30s; SHARE ROW EXCLUSIVE lock on crud_models only when applying.
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('t118.apply', :'apply', true) AS apply, set_config('t118.result', '', true) AS result \gset t118_cfg_

DO $$
DECLARE
    v_apply     boolean := current_setting('t118.apply')::boolean;
    v_backup    text := 'public.crud_models_backup_20261201_118';
    v_cols      text[] := ARRAY['allowed_ops', 'allowed_roles_select', 'allowed_roles_insert', 'allowed_roles_update', 'allowed_roles_delete'];
    v_bak_rows  integer;
    v_bak_names integer;
    v_joined    integer;
    v_equal     integer;
    v_disabled  integer;
    v_same_rest integer;
    v_trg       integer;
    v_before    text;
    v_after     text;
    v_updated   bigint;
BEGIN
    IF to_regclass(v_backup) IS NULL THEN
        RAISE EXCEPTION 'ABORT: the backup table % does not exist - 118 was not applied here. Nothing was changed.', v_backup;
    END IF;
    IF v_apply THEN
        LOCK TABLE public.crud_models IN SHARE ROW EXCLUSIVE MODE;
    END IF;

    EXECUTE format('SELECT count(*), count(DISTINCT model_name) FROM %s WHERE model_name IN (%L, %L)', v_backup, 'cattle_tenants', 'pending_user_query')
       INTO v_bak_rows, v_bak_names;
    IF v_bak_rows <> 2 OR v_bak_names <> 2 OR (SELECT count(*) FROM public.crud_models WHERE model_name IN ('cattle_tenants', 'pending_user_query')) <> 2 THEN
        RAISE EXCEPTION 'ABORT: expected exactly 2 rows in the backup and exactly 2 in crud_models (backup: %, distinct names: %). Nothing was changed.', v_bak_rows, v_bak_names;
    END IF;
    EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND b.model_name = c.model_name AND b.table_name = c.table_name', v_backup)
       INTO v_joined;
    IF v_joined <> 2 THEN
        RAISE EXCEPTION 'ABORT: the two crud_models rows do not match the backup by id, model_name and table_name (matching: %). Nothing was changed.', v_joined;
    END IF;
    SELECT count(*) INTO v_trg FROM pg_trigger WHERE tgrelid = 'public.crud_models'::regclass AND NOT tgisinternal;
    IF v_trg <> 0 THEN
        RAISE EXCEPTION 'ABORT: crud_models has % trigger(s). Review them first. Nothing was changed.', v_trg;
    END IF;

    SELECT coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name, row_to_json(c)::text)), 'empty') INTO v_before
      FROM public.crud_models c WHERE c.model_name NOT IN ('cattle_tenants', 'pending_user_query');

    -- state of the two rows
    EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND row_to_json(b)::text = row_to_json(c)::text', v_backup)
       INTO v_equal;
    IF v_equal = 2 THEN
        PERFORM set_config('t118.result', 'noop', true);
        RAISE NOTICE '118 rollback: already rolled back (both rows equal their backup). Nothing was changed.';
        RETURN;
    ELSIF v_equal <> 0 THEN
        RAISE EXCEPTION 'ABORT: partial state (% of 2 rows already equal their backup). Review them first. Nothing was changed.', v_equal;
    END IF;
    SELECT count(*) INTO v_disabled FROM public.crud_models
     WHERE model_name IN ('cattle_tenants', 'pending_user_query')
       AND allowed_ops = '{}' AND allowed_roles_select = 'NONE' AND allowed_roles_insert = 'NONE'
       AND allowed_roles_update = 'NONE' AND allowed_roles_delete = 'NONE';
    EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND (to_jsonb(c) - %L::text[]) = (to_jsonb(b) - %L::text[])', v_backup, v_cols, v_cols)
       INTO v_same_rest;
    IF v_disabled <> 2 OR v_same_rest <> 2 THEN
        RAISE EXCEPTION 'ABORT: the two rows are not in the state left by 118 (disabled: %, equal to the backup outside the five columns: %). Nothing was changed.', v_disabled, v_same_rest;
    END IF;

    IF NOT v_apply THEN
        PERFORM set_config('t118.result', 'dry', true);
        RAISE NOTICE '118 rollback dry run: every precondition holds; two rows would be restored from the backup.';
        RETURN;
    END IF;

    EXECUTE format('UPDATE public.crud_models c SET allowed_ops = b.allowed_ops, allowed_roles_select = b.allowed_roles_select, allowed_roles_insert = b.allowed_roles_insert, '
                   'allowed_roles_update = b.allowed_roles_update, allowed_roles_delete = b.allowed_roles_delete '
                   'FROM %s b WHERE c.id = b.id AND c.model_name = b.model_name AND c.model_name IN (%L, %L)', v_backup, 'cattle_tenants', 'pending_user_query');
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 2 THEN
        RAISE EXCEPTION 'ABORT: the UPDATE touched % row(s), expected exactly 2. Nothing was changed (the transaction is rolled back).', v_updated;
    END IF;

    EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND row_to_json(b)::text = row_to_json(c)::text', v_backup)
       INTO v_equal;
    SELECT coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name, row_to_json(c)::text)), 'empty') INTO v_after
      FROM public.crud_models c WHERE c.model_name NOT IN ('cattle_tenants', 'pending_user_query');
    IF v_equal <> 2 THEN
        RAISE EXCEPTION 'ABORT: the two rows do not equal their backup after the restore. Nothing was changed.';
    END IF;
    IF v_after IS DISTINCT FROM v_before THEN
        RAISE EXCEPTION 'ABORT: the other crud_models rows changed during the rollback. Nothing was changed.';
    END IF;
    PERFORM set_config('t118.result', 'restored', true);
    RAISE NOTICE '118 rollback: two rows restored from the backup, the other crud_models rows are identical (md5 %).', v_after;
END $$;

SELECT model_name, table_name, allowed_ops, allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete
  FROM public.crud_models
 WHERE model_name IN ('cattle_tenants', 'pending_user_query')
 ORDER BY 1;

SELECT coalesce(current_setting('t118.result', true), '') AS t118_result \gset
SELECT (:'t118_result' = 'noop') AS t118_noop \gset
\if :t118_noop
ROLLBACK;
\echo '118 rollback: already rolled back, nothing changed'
\elif :apply
COMMIT;
\echo '*** 118 ROLLBACK COMMITTED - verify with 118_state_check.sql -v expect=rolled_back ***'
\else
ROLLBACK;
\echo '*** 118 ROLLBACK DRY RUN: nothing changed ***'
\endif
