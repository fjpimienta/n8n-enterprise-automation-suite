-- 119_state_check.sql: READ-ONLY (BEGIN READ ONLY ... ROLLBACK).
-- psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 119_state_check.sql
--
-- * 119 makes the `users` gateway model read-only (one crud_models row). The md5 and the count of EVERY OTHER crud_models row must be identical in every state.
-- * When the backup table exists, the users row must equal its backup row outside the six columns 119 changes.
-- * Save the output of "before", "applied" and "rolled_back" in the runbook record and diff the FINGERPRINT block.
-- * Aggregated output only: counts, booleans and hashes. No row values.
\set ON_ERROR_STOP on
\if :{?expect}
\else
\set expect ''
\endif
BEGIN READ ONLY;
SELECT set_config('t119.expect', :'expect', true) AS expect;

\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version,
       now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;

\echo === FINGERPRINT (must be identical at every step)
SELECT 'other_crud_models' AS fingerprint,
       coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name, row_to_json(c)::text)), 'empty') AS value
  FROM public.crud_models c
 WHERE c.model_name <> 'users'
UNION ALL SELECT 'other_crud_models_count', count(*)::text FROM public.crud_models WHERE model_name <> 'users';

\echo === THE USERS MODEL (aggregates)
SELECT (SELECT count(*) FROM public.crud_models WHERE model_name = 'users') AS rows_found,
       (SELECT count(*) FROM public.crud_models WHERE model_name = 'users' AND table_name = 'users') AS rows_with_expected_table,
       (SELECT 'INSERT' = ANY (allowed_ops) FROM public.crud_models WHERE model_name = 'users') AS ops_has_insert,
       (SELECT 'UPDATE' = ANY (allowed_ops) FROM public.crud_models WHERE model_name = 'users') AS ops_has_update,
       (SELECT allowed_fields ? 'password' FROM public.crud_models WHERE model_name = 'users') AS fields_has_password,
       (SELECT allowed_fields ? 'role' FROM public.crud_models WHERE model_name = 'users') AS fields_has_role,
       (SELECT allowed_fields ? 'tenant_id' FROM public.crud_models WHERE model_name = 'users') AS fields_has_tenant_id,
       (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.crud_models'::regclass AND NOT tgisinternal) AS crud_models_triggers;

\echo === BACKUP TABLE
SELECT to_regclass('public.crud_models_backup_20261202_119') IS NOT NULL AS backup_exists;

\echo === ASSERTIONS
DO $$
DECLARE
    v_expect   text := current_setting('t119.expect');
    v_backup   text := 'public.crud_models_backup_20261202_119';
    v_keys     text[] := ARRAY['allowed_ops', 'allowed_roles_select', 'allowed_roles_insert', 'allowed_roles_update', 'allowed_roles_delete', 'allowed_fields'];
    v_pre      jsonb := '{"allowed_ops": ["SELECT","INSERT","UPDATE","GETALL","GETONE"], "allowed_roles_select": "ADMIN", "allowed_roles_insert": "ADMIN", "allowed_roles_update": "ADMIN", "allowed_roles_delete": "ADMIN", "allowed_fields": ["id","names","lastname","email","password","role","phone","tenant_id","is_active","created_at"]}'::jsonb;
    v_post     jsonb := '{"allowed_ops": ["SELECT","GETALL","GETONE"], "allowed_roles_select": "ADMIN", "allowed_roles_insert": "NONE", "allowed_roles_update": "NONE", "allowed_roles_delete": "NONE", "allowed_fields": ["id","names","lastname","email","phone","tenant_id","created_at"]}'::jsonb;
    v_has_bak  boolean := to_regclass('public.crud_models_backup_20261202_119') IS NOT NULL;
    v_rows     integer;
    v_tbl_ok   integer;
    v_row      jsonb;
    v_cfg      jsonb;
    v_state    text;
    v_bak_rows integer := 0;
    v_same     integer := 0;
    v_equal    integer := 0;
BEGIN
    IF v_expect NOT IN ('before', 'applied', 'rolled_back') THEN
        RAISE EXCEPTION 'expect must be before, applied or rolled_back (got %)', v_expect;
    END IF;
    SELECT count(*) INTO v_rows FROM public.crud_models WHERE model_name = 'users';
    SELECT count(*) INTO v_tbl_ok FROM public.crud_models WHERE model_name = 'users' AND table_name = 'users';
    IF v_rows <> 1 OR v_tbl_ok <> 1 THEN
        RAISE EXCEPTION 'FAIL: expected exactly one users model row with table users in every state (rows: %, with the expected table: %)', v_rows, v_tbl_ok;
    END IF;
    SELECT to_jsonb(c) INTO v_row FROM public.crud_models c WHERE c.model_name = 'users';
    SELECT jsonb_object_agg(k, v_row -> k) INTO v_cfg FROM unnest(v_keys) AS k;
    v_state := CASE WHEN v_cfg = v_pre THEN 'pre' WHEN v_cfg = v_post THEN 'post' ELSE 'other' END;
    RAISE NOTICE 'users model configuration: % (pre = before 119, post = read-only)', v_state;

    IF v_has_bak THEN
        EXECUTE format('SELECT count(*) FROM %s', v_backup) INTO v_bak_rows;
        -- every column except the six that 119 changes is equal to the backup row
        EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND (to_jsonb(c) - %L::text[]) = (to_jsonb(b) - %L::text[])', v_backup, v_keys, v_keys) INTO v_same;
        EXECUTE format('SELECT count(*) FROM public.crud_models c JOIN %s b ON b.id = c.id AND row_to_json(b)::text = row_to_json(c)::text', v_backup) INTO v_equal;
        RAISE NOTICE 'backup: % row(s); equal outside the six columns: %; fully equal: %', v_bak_rows, v_same, v_equal;
        IF v_bak_rows <> 1 OR v_same <> 1 THEN
            RAISE EXCEPTION 'FAIL: the backup must hold exactly the users row and it must equal the current row outside the six columns (backup rows: %, equal: %)', v_bak_rows, v_same;
        END IF;
    END IF;

    IF v_expect = 'before' THEN
        IF v_state <> 'pre' THEN RAISE EXCEPTION 'FAIL: expected the pre-state before 119 (found: %)', v_state; END IF;
        IF v_has_bak THEN RAISE EXCEPTION 'FAIL: the backup table exists before 119'; END IF;
    ELSIF v_expect = 'applied' THEN
        IF v_state <> 'post' THEN RAISE EXCEPTION 'FAIL: expected the read-only post-state (found: %)', v_state; END IF;
        IF NOT v_has_bak THEN RAISE EXCEPTION 'FAIL: the backup table is missing after 119'; END IF;
    ELSE
        IF v_state <> 'pre' THEN RAISE EXCEPTION 'FAIL: expected the pre-state after the rollback (found: %)', v_state; END IF;
        IF NOT v_has_bak THEN RAISE EXCEPTION 'FAIL: the backup table is missing (nothing to roll back to)'; END IF;
        IF v_equal <> 1 THEN RAISE EXCEPTION 'FAIL: expected the users row equal to its backup after the rollback (equal: %)', v_equal; END IF;
    END IF;
    RAISE NOTICE '119 state check OK (expect=%)', v_expect;
END $$;

ROLLBACK;
