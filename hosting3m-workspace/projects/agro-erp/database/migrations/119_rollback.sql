-- 119 ROLLBACK. No DROP, no DELETE, no TRUNCATE: the users row and the backup table are kept.
--   * Restores allowed_ops, the four allowed_roles_* and allowed_fields of the `users` model from the backup table
--     crud_models_backup_20261202_119, by model_name and by the backup id. Exactly 1 row.
--   * Every other crud_models row and every other object is untouched; the md5 of every OTHER row and the other columns of the users row
--     are compared before and after.
--
-- Usage (dry run is the default):
--   psql -X -v ON_ERROR_STOP=1 -f 119_rollback.sql                -> dry run: checks the preconditions, writes nothing, takes no lock
--   psql -X -v ON_ERROR_STOP=1 -v apply=true -f 119_rollback.sql  -> restore and COMMIT
-- Then: 119_state_check.sql -v expect=rolled_back
--
-- PRECONDITIONS (checked INSIDE the transaction; any failure aborts and changes nothing)
--   * the backup table exists and holds exactly 1 row for model_name 'users'; crud_models has exactly one 'users' row with the same id and table;
--   * the column types are the expected ones (allowed_ops text[], allowed_fields jsonb, four roles text); no (non internal) trigger on crud_models;
--   * the backup holds the expected pre-state of the six columns (compared through to_jsonb);
--   * either the current row already equals the backup row ("already rolled back", nothing is changed), or its six columns equal the post-state
--     of 119 and every other column equals the backup (anything else is a drift: abort).
-- One transaction. lock_timeout 5s, statement_timeout 30s; SHARE ROW EXCLUSIVE lock on crud_models only when applying.
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('t119.apply', :'apply', true) AS apply, set_config('t119.result', '', true) AS result \gset t119_cfg_

DO $$
DECLARE
    v_apply     boolean := current_setting('t119.apply')::boolean;
    v_backup    text := 'public.crud_models_backup_20261202_119';
    v_keys      text[] := ARRAY['allowed_ops', 'allowed_roles_select', 'allowed_roles_insert', 'allowed_roles_update', 'allowed_roles_delete', 'allowed_fields'];
    v_pre       jsonb := '{"allowed_ops": ["SELECT","INSERT","UPDATE","GETALL","GETONE"], "allowed_roles_select": "ADMIN", "allowed_roles_insert": "ADMIN", "allowed_roles_update": "ADMIN", "allowed_roles_delete": "ADMIN", "allowed_fields": ["id","names","lastname","email","password","role","phone","tenant_id","is_active","created_at"]}'::jsonb;
    v_post      jsonb := '{"allowed_ops": ["SELECT","GETALL","GETONE"], "allowed_roles_select": "ADMIN", "allowed_roles_insert": "NONE", "allowed_roles_update": "NONE", "allowed_roles_delete": "NONE", "allowed_fields": ["id","names","lastname","email","phone","tenant_id","created_at"]}'::jsonb;
    v_bak_rows  integer;
    v_joined    integer;
    v_equal     integer;
    v_types_ok  integer;
    v_trg       integer;
    v_row       jsonb;
    v_bak       jsonb;
    v_cfg       jsonb;
    v_bak_cfg   jsonb;
    v_before    text;
    v_after     text;
    v_updated   bigint;
BEGIN
    IF to_regclass(v_backup) IS NULL THEN
        RAISE EXCEPTION 'ABORT: the backup table % does not exist - 119 was not applied here. Nothing was changed.', v_backup;
    END IF;
    IF v_apply THEN
        LOCK TABLE public.crud_models IN SHARE ROW EXCLUSIVE MODE;
    END IF;

    EXECUTE format('SELECT count(*) FROM %s WHERE model_name = %L', v_backup, 'users') INTO v_bak_rows;
    IF v_bak_rows <> 1 OR (SELECT count(*) FROM public.crud_models WHERE model_name = 'users') <> 1 THEN
        RAISE EXCEPTION 'ABORT: expected exactly 1 users row in the backup and exactly 1 in crud_models (backup: %). Nothing was changed.', v_bak_rows;
    END IF;
    EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND b.model_name = c.model_name AND b.table_name = c.table_name', v_backup) INTO v_joined;
    IF v_joined <> 1 THEN
        RAISE EXCEPTION 'ABORT: the users row does not match the backup by id, model_name and table_name. Nothing was changed.';
    END IF;
    SELECT count(*) INTO v_trg FROM pg_trigger WHERE tgrelid = 'public.crud_models'::regclass AND NOT tgisinternal;
    IF v_trg <> 0 THEN
        RAISE EXCEPTION 'ABORT: crud_models has % trigger(s). Review them first. Nothing was changed.', v_trg;
    END IF;
    SELECT count(*) INTO v_types_ok FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'crud_models'
       AND ((column_name = 'allowed_ops' AND data_type = 'ARRAY' AND udt_name = '_text')
         OR (column_name = 'allowed_fields' AND data_type = 'jsonb')
         OR (column_name IN ('allowed_roles_select', 'allowed_roles_insert', 'allowed_roles_update', 'allowed_roles_delete')
             AND data_type IN ('text', 'character varying')));
    IF v_types_ok <> 6 THEN
        RAISE EXCEPTION 'ABORT: the column types of crud_models are not the expected ones (matching columns: % of 6). Nothing was changed.', v_types_ok;
    END IF;

    EXECUTE format('SELECT to_jsonb(b) FROM %s b WHERE b.model_name = %L', v_backup, 'users') INTO v_bak;
    SELECT jsonb_object_agg(k, v_bak -> k) INTO v_bak_cfg FROM unnest(v_keys) AS k;
    IF v_bak_cfg IS DISTINCT FROM v_pre THEN
        RAISE EXCEPTION 'ABORT: the backup does not hold the expected pre-state of the six columns. Review it. Nothing was changed.';
    END IF;

    SELECT coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name, row_to_json(c)::text)), 'empty') INTO v_before
      FROM public.crud_models c WHERE c.model_name <> 'users';

    -- state of the users row
    EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND row_to_json(b)::text = row_to_json(c)::text', v_backup) INTO v_equal;
    IF v_equal = 1 THEN
        PERFORM set_config('t119.result', 'noop', true);
        RAISE NOTICE '119 rollback: already rolled back (the users row equals its backup). Nothing was changed.';
        RETURN;
    END IF;
    SELECT to_jsonb(c) INTO v_row FROM public.crud_models c WHERE c.model_name = 'users';
    SELECT jsonb_object_agg(k, v_row -> k) INTO v_cfg FROM unnest(v_keys) AS k;
    IF v_cfg IS DISTINCT FROM v_post OR (v_row - v_keys) IS DISTINCT FROM (v_bak - v_keys) THEN
        RAISE EXCEPTION 'ABORT: the users row is not in the state left by 119 (post-state of the six columns and the other columns equal to the backup are both required). Nothing was changed.';
    END IF;

    IF NOT v_apply THEN
        PERFORM set_config('t119.result', 'dry', true);
        RAISE NOTICE '119 rollback dry run: every precondition holds; the users row would be restored from the backup.';
        RETURN;
    END IF;

    EXECUTE format('UPDATE public.crud_models c SET allowed_ops = b.allowed_ops, allowed_roles_select = b.allowed_roles_select, allowed_roles_insert = b.allowed_roles_insert, '
                   'allowed_roles_update = b.allowed_roles_update, allowed_roles_delete = b.allowed_roles_delete, allowed_fields = b.allowed_fields '
                   'FROM %s b WHERE c.id = b.id AND c.model_name = b.model_name AND c.model_name = %L', v_backup, 'users');
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 1 THEN
        RAISE EXCEPTION 'ABORT: the UPDATE touched % row(s), expected exactly 1. Nothing was changed (the transaction is rolled back).', v_updated;
    END IF;

    EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND row_to_json(b)::text = row_to_json(c)::text', v_backup) INTO v_equal;
    SELECT coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name, row_to_json(c)::text)), 'empty') INTO v_after
      FROM public.crud_models c WHERE c.model_name <> 'users';
    IF v_equal <> 1 THEN
        RAISE EXCEPTION 'ABORT: the users row does not equal its backup after the restore. Nothing was changed.';
    END IF;
    IF v_after IS DISTINCT FROM v_before THEN
        RAISE EXCEPTION 'ABORT: the other crud_models rows changed during the rollback. Nothing was changed.';
    END IF;
    PERFORM set_config('t119.result', 'restored', true);
    RAISE NOTICE '119 rollback: the users row is restored from the backup; the other crud_models rows are identical (md5 %).', v_after;
END $$;

SELECT model_name, table_name, allowed_ops, allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete, allowed_fields
  FROM public.crud_models
 WHERE model_name = 'users';

SELECT coalesce(current_setting('t119.result', true), '') AS t119_result \gset
SELECT (:'t119_result' = 'noop') AS t119_noop \gset
\if :t119_noop
ROLLBACK;
\echo '119 rollback: already rolled back, nothing changed'
\elif :apply
COMMIT;
\echo '*** 119 ROLLBACK COMMITTED - verify with 119_state_check.sql -v expect=rolled_back ***'
\else
ROLLBACK;
\echo '*** 119 ROLLBACK DRY RUN: nothing changed ***'
\endif
