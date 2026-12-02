-- Migration 119: make the `users` gateway model read-only.
-- The users model is read-only through the gateway; account management uses the sp_access_* procedures (migration 073).
-- Only the crud_models row of model_name 'users' changes (never deleted); the table and every other crud_models row are untouched.
-- No DROP, no DELETE, no TRUNCATE.
--
--   allowed_ops          ["SELECT","INSERT","UPDATE","GETALL","GETONE"]  ->  ["SELECT","GETALL","GETONE"]            (text[])
--   allowed_roles_select 'ADMIN'                                           ->  'ADMIN' (unchanged)                    (text)
--   allowed_roles_insert / _update / _delete  'ADMIN'                      ->  'NONE'                                 (text)
--   allowed_fields       ["id","names","lastname","email","password","role","phone","tenant_id","is_active","created_at"]
--                                                                          ->  ["id","names","lastname","email","phone","tenant_id","created_at"]   (jsonb)
-- (tenant_id stays: Build Query uses it to scope the company listing of this model.)
-- Column types, as in migrations 052, 073 and 118: allowed_ops text[], allowed_fields jsonb, allowed_roles_* text. They are checked below.
--
-- Usage (dry run is the default):
--   psql -X -v ON_ERROR_STOP=1 -f 119_users_model_read_only.sql                    -> DRY RUN: checks the preconditions, writes nothing, takes no lock
--   psql -X -v ON_ERROR_STOP=1 -v rehearse=true -f 119_users_model_read_only.sql   -> REHEARSAL: takes the lock, runs the whole path, ends in ROLLBACK
--   psql -X -v ON_ERROR_STOP=1 -v apply=true -f 119_users_model_read_only.sql      -> APPLY: the same path, then COMMIT (cannot be combined with rehearse=true)
-- Then: 119_state_check.sql -v expect=applied.   Rollback: 119_rollback.sql.
--
-- One transaction. lock_timeout 5s, statement_timeout 30s. SHARE ROW EXCLUSIVE lock on crud_models (it blocks other writers, not the gateway reads),
-- taken only when the script writes (rehearse or apply).
--
-- PRECONDITIONS (checked INSIDE the transaction; any failure aborts and changes nothing)
--   * exactly one crud_models row with model_name 'users' and table_name 'users'; no OTHER row points at the table users;
--   * no (non internal) trigger on crud_models;
--   * the data types of the six columns are the ones this script assumes (information_schema);
--   * the six columns of the row EXACTLY equal the expected pre-state, compared through to_jsonb (so the column types do not matter for the
--     comparison); if they already equal the post-state: "already applied", nothing is changed; any other value is a drift: abort;
--   * an existing backup table must hold exactly the current row (never overwritten with different content).
-- ACTION: backup of the row (CREATE TABLE IF NOT EXISTS ... AS SELECT), then UPDATE exactly 1 row (checked with GET DIAGNOSTICS).
-- CHECK BEFORE THE END: the md5 of every OTHER crud_models row, and the other columns of the users row, are identical to what they were before.
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
\if :{?rehearse}
\else
\set rehearse false
\endif
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('t119.apply', :'apply', true) AS apply, set_config('t119.rehearse', :'rehearse', true) AS rehearse,
       set_config('t119.result', '', true) AS result \gset t119_cfg_

DO $$
DECLARE
    v_apply     boolean := current_setting('t119.apply')::boolean;
    v_rehearse  boolean := current_setting('t119.rehearse')::boolean;
    v_write     boolean;
    v_backup    text := 'public.crud_models_backup_20261202_119';
    v_keys      text[] := ARRAY['allowed_ops', 'allowed_roles_select', 'allowed_roles_insert', 'allowed_roles_update', 'allowed_roles_delete', 'allowed_fields'];
    v_pre       jsonb := '{"allowed_ops": ["SELECT","INSERT","UPDATE","GETALL","GETONE"], "allowed_roles_select": "ADMIN", "allowed_roles_insert": "ADMIN", "allowed_roles_update": "ADMIN", "allowed_roles_delete": "ADMIN", "allowed_fields": ["id","names","lastname","email","password","role","phone","tenant_id","is_active","created_at"]}'::jsonb;
    v_post      jsonb := '{"allowed_ops": ["SELECT","GETALL","GETONE"], "allowed_roles_select": "ADMIN", "allowed_roles_insert": "NONE", "allowed_roles_update": "NONE", "allowed_roles_delete": "NONE", "allowed_fields": ["id","names","lastname","email","phone","tenant_id","created_at"]}'::jsonb;
    v_rows      integer;
    v_tbl_ok    integer;
    v_other     integer;
    v_trg       integer;
    v_types_ok  integer;
    v_row       jsonb;
    v_cfg       jsonb;
    v_diff      text;
    v_before    text;
    v_after     text;
    v_rest_b    jsonb;
    v_rest_a    jsonb;
    v_cur_fp    text;
    v_bak_fp    text;
    v_bak_rows  integer;
    v_updated   bigint;
BEGIN
    IF v_apply AND v_rehearse THEN
        RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.';
    END IF;
    v_write := v_apply OR v_rehearse;
    IF v_write THEN
        LOCK TABLE public.crud_models IN SHARE ROW EXCLUSIVE MODE;
    END IF;

    -- exactly one users row, with its own table; nothing else points at the table
    SELECT count(*) INTO v_rows FROM public.crud_models WHERE model_name = 'users';
    SELECT count(*) INTO v_tbl_ok FROM public.crud_models WHERE model_name = 'users' AND table_name = 'users';
    IF v_rows <> 1 OR v_tbl_ok <> 1 THEN
        RAISE EXCEPTION 'ABORT: expected exactly one crud_models row for the users model with table_name users (rows found: %, with the expected table: %). Nothing was changed.', v_rows, v_tbl_ok;
    END IF;
    SELECT count(*) INTO v_other FROM public.crud_models WHERE table_name = 'users' AND model_name <> 'users';
    IF v_other <> 0 THEN
        RAISE EXCEPTION 'ABORT: % other crud_models row(s) point at the table users. Review them first. Nothing was changed.', v_other;
    END IF;
    SELECT count(*) INTO v_trg FROM pg_trigger WHERE tgrelid = 'public.crud_models'::regclass AND NOT tgisinternal;
    IF v_trg <> 0 THEN
        RAISE EXCEPTION 'ABORT: crud_models has % trigger(s). Review them first. Nothing was changed.', v_trg;
    END IF;

    -- the column types the UPDATE assumes: allowed_ops text[], allowed_fields jsonb, the four roles text
    SELECT count(*) INTO v_types_ok FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'crud_models'
       AND ((column_name = 'allowed_ops' AND data_type = 'ARRAY' AND udt_name = '_text')
         OR (column_name = 'allowed_fields' AND data_type = 'jsonb')
         OR (column_name IN ('allowed_roles_select', 'allowed_roles_insert', 'allowed_roles_update', 'allowed_roles_delete')
             AND data_type IN ('text', 'character varying')));
    IF v_types_ok <> 6 THEN
        RAISE EXCEPTION 'ABORT: the column types of crud_models are not the expected ones (allowed_ops text[], allowed_fields jsonb, four roles text); matching columns: % of 6. Nothing was changed.', v_types_ok;
    END IF;

    -- the six columns, compared through to_jsonb
    SELECT to_jsonb(c) INTO v_row FROM public.crud_models c WHERE c.model_name = 'users';
    SELECT jsonb_object_agg(k, v_row -> k) INTO v_cfg FROM unnest(v_keys) AS k;
    IF v_cfg = v_post THEN
        PERFORM set_config('t119.result', 'noop', true);
        RAISE NOTICE '119: already applied (the users model is already read-only). Nothing was changed.';
        RETURN;
    ELSIF v_cfg IS DISTINCT FROM v_pre THEN
        SELECT string_agg(k, ', ' ORDER BY k) INTO v_diff FROM unnest(v_keys) AS k WHERE (v_cfg -> k) IS DISTINCT FROM (v_pre -> k);
        RAISE EXCEPTION 'ABORT: drift: the users row is neither the expected pre-state nor the post-state (columns that differ from the pre-state: %). Review it. Nothing was changed.', v_diff;
    END IF;

    -- fingerprints: every OTHER row, the other columns of the users row, and the row as it is now
    SELECT coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name, row_to_json(c)::text)), 'empty') INTO v_before
      FROM public.crud_models c WHERE c.model_name <> 'users';
    v_rest_b := v_row - v_keys;
    SELECT md5(string_agg(row_to_json(c)::text, '|')) INTO v_cur_fp FROM public.crud_models c WHERE c.model_name = 'users';

    -- an existing backup must hold exactly the current row; a new one is created below (only when writing)
    IF to_regclass(v_backup) IS NOT NULL THEN
        EXECUTE format('SELECT count(*), md5(string_agg(row_to_json(b)::text, %L)) FROM %s b', '|', v_backup) INTO v_bak_rows, v_bak_fp;
        IF v_bak_rows <> 1 OR v_bak_fp IS DISTINCT FROM v_cur_fp THEN
            RAISE EXCEPTION 'ABORT: the backup table % exists with different content than the current users row. It is never overwritten. Review it. Nothing was changed.', v_backup;
        END IF;
        RAISE NOTICE '119: the backup table already exists and holds exactly the current row (kept as it is).';
    ELSIF v_write THEN
        CREATE TABLE IF NOT EXISTS public.crud_models_backup_20261202_119 AS
        SELECT * FROM public.crud_models WHERE model_name = 'users';
        EXECUTE format('SELECT count(*), md5(string_agg(row_to_json(b)::text, %L)) FROM %s b', '|', v_backup) INTO v_bak_rows, v_bak_fp;
        IF v_bak_rows <> 1 OR v_bak_fp IS DISTINCT FROM v_cur_fp THEN
            RAISE EXCEPTION 'ABORT: the new backup does not hold exactly the current row. Nothing was changed.';
        END IF;
    ELSE
        RAISE NOTICE '119 dry run: the backup table % would be created.', v_backup;
    END IF;

    IF NOT v_write THEN
        PERFORM set_config('t119.result', 'dry', true);
        RAISE NOTICE '119 dry run: every precondition holds; the users row would be made read-only.';
        RETURN;
    END IF;

    UPDATE public.crud_models
       SET allowed_ops = ARRAY['SELECT', 'GETALL', 'GETONE']::text[],
           allowed_roles_insert = 'NONE', allowed_roles_update = 'NONE', allowed_roles_delete = 'NONE',
           allowed_fields = '["id","names","lastname","email","phone","tenant_id","created_at"]'::jsonb
     WHERE model_name = 'users' AND table_name = 'users';
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 1 THEN
        RAISE EXCEPTION 'ABORT: the UPDATE touched % row(s), expected exactly 1. Nothing was changed (the transaction is rolled back).', v_updated;
    END IF;

    SELECT to_jsonb(c) INTO v_row FROM public.crud_models c WHERE c.model_name = 'users';
    SELECT jsonb_object_agg(k, v_row -> k) INTO v_cfg FROM unnest(v_keys) AS k;
    v_rest_a := v_row - v_keys;
    SELECT coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name, row_to_json(c)::text)), 'empty') INTO v_after
      FROM public.crud_models c WHERE c.model_name <> 'users';
    IF v_cfg IS DISTINCT FROM v_post THEN
        RAISE EXCEPTION 'ABORT: the users row does not have the expected post-state after the UPDATE. Nothing was changed.';
    END IF;
    IF v_rest_a IS DISTINCT FROM v_rest_b THEN
        RAISE EXCEPTION 'ABORT: a column other than the six changed in the users row. Nothing was changed.';
    END IF;
    IF v_after IS DISTINCT FROM v_before THEN
        RAISE EXCEPTION 'ABORT: the other crud_models rows changed during the migration. Nothing was changed.';
    END IF;
    PERFORM set_config('t119.result', CASE WHEN v_apply THEN 'applied' ELSE 'rehearsed' END, true);
    RAISE NOTICE '119: the users model is read-only; the other crud_models rows are identical (md5 %).', v_after;
END $$;

SELECT model_name, table_name, allowed_ops, allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete, allowed_fields
  FROM public.crud_models
 WHERE model_name = 'users';

SELECT coalesce(current_setting('t119.result', true), '') AS t119_result \gset
SELECT (:'t119_result' = 'noop') AS t119_noop \gset
\if :t119_noop
ROLLBACK;
\echo '119: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** 119 COMMITTED - verify with 119_state_check.sql -v expect=applied ***'
\elif :rehearse
ROLLBACK;
\echo '*** 119 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** 119 DRY RUN: rolled back, nothing changed ***'
\endif
