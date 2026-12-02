-- Migration 118: disable two gateway models that have no tenant column and no caller.
--   * cattle_tenants   (deprecated since migration 010; no client calls it through the gateway)
--   * pending_user_query (only the WhatsApp agent workflow touches it, with direct SQL, never through the gateway)
-- The two crud_models rows stay registered (never deleted): allowed_ops becomes '{}' and the four allowed_roles_* become 'NONE'.
-- The tables and every other crud_models row are untouched. No DROP, no DELETE, no TRUNCATE.
--
-- Usage (dry run is the default):
--   psql -X -v ON_ERROR_STOP=1 -f 118_disable_unscoped_models.sql                    -> DRY RUN: checks the preconditions, writes nothing, takes no lock
--   psql -X -v ON_ERROR_STOP=1 -v rehearse=true -f 118_disable_unscoped_models.sql   -> REHEARSAL: takes the lock, runs the whole path, ends in ROLLBACK
--   psql -X -v ON_ERROR_STOP=1 -v apply=true -f 118_disable_unscoped_models.sql      -> APPLY: the same path, then COMMIT (cannot be combined with rehearse=true)
-- Then: 118_state_check.sql -v expect=applied.   Rollback: 118_rollback.sql.
--
-- One transaction. lock_timeout 5s, statement_timeout 30s. SHARE ROW EXCLUSIVE lock on crud_models (it blocks other writers, not the gateway reads),
-- taken only when the script writes (rehearse or apply).
--
-- PRECONDITIONS (checked INSIDE the transaction; any failure aborts and changes nothing)
--   * exactly one crud_models row for each model_name, with the expected table_name; no OTHER row points at either table;
--   * no (non internal) trigger on crud_models;
--   * both rows already disabled -> "already applied", nothing is changed; only one of them disabled -> abort (partial state);
--   * an existing backup table must hold exactly the two current rows (never overwritten with different content).
-- ACTION: backup of the two rows (CREATE TABLE IF NOT EXISTS ... AS SELECT), then UPDATE exactly 2 rows (checked with GET DIAGNOSTICS).
-- CHECK BEFORE THE END: the md5 of every OTHER crud_models row is identical to the one taken before the change.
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
SELECT set_config('t118.apply', :'apply', true) AS apply, set_config('t118.rehearse', :'rehearse', true) AS rehearse,
       set_config('t118.result', '', true) AS result \gset t118_cfg_

DO $$
DECLARE
    v_apply     boolean := current_setting('t118.apply')::boolean;
    v_rehearse  boolean := current_setting('t118.rehearse')::boolean;
    v_write     boolean;
    v_backup    text := 'public.crud_models_backup_20261201_118';
    v_rows      integer;
    v_other     integer;
    v_disabled  integer;
    v_tbl_ok    integer;
    v_trg       integer;
    v_before    text;
    v_after     text;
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

    -- exactly one row per model, with the expected table
    SELECT count(*) INTO v_rows FROM public.crud_models WHERE model_name IN ('cattle_tenants', 'pending_user_query');
    SELECT count(*) INTO v_tbl_ok FROM public.crud_models
     WHERE (model_name = 'cattle_tenants' AND table_name = 'cattle_tenants')
        OR (model_name = 'pending_user_query' AND table_name = 'pending_user_query');
    IF v_rows <> 2 OR v_tbl_ok <> 2
       OR (SELECT count(DISTINCT model_name) FROM public.crud_models WHERE model_name IN ('cattle_tenants', 'pending_user_query')) <> 2 THEN
        RAISE EXCEPTION 'ABORT: expected exactly one crud_models row for each of the two models with its own table (rows found: %, with the expected table: %). Nothing was changed.', v_rows, v_tbl_ok;
    END IF;
    SELECT count(*) INTO v_other FROM public.crud_models
     WHERE table_name IN ('cattle_tenants', 'pending_user_query') AND model_name NOT IN ('cattle_tenants', 'pending_user_query');
    IF v_other <> 0 THEN
        RAISE EXCEPTION 'ABORT: % other crud_models row(s) point at one of the two tables. Review them first. Nothing was changed.', v_other;
    END IF;
    SELECT count(*) INTO v_trg FROM pg_trigger WHERE tgrelid = 'public.crud_models'::regclass AND NOT tgisinternal;
    IF v_trg <> 0 THEN
        RAISE EXCEPTION 'ABORT: crud_models has % trigger(s). Review them first. Nothing was changed.', v_trg;
    END IF;

    -- state of the two rows
    SELECT count(*) INTO v_disabled FROM public.crud_models
     WHERE model_name IN ('cattle_tenants', 'pending_user_query')
       AND allowed_ops = '{}' AND allowed_roles_select = 'NONE' AND allowed_roles_insert = 'NONE'
       AND allowed_roles_update = 'NONE' AND allowed_roles_delete = 'NONE';
    IF v_disabled = 2 THEN
        PERFORM set_config('t118.result', 'noop', true);
        RAISE NOTICE '118: already applied (both models are disabled). Nothing was changed.';
        RETURN;
    ELSIF v_disabled <> 0 THEN
        RAISE EXCEPTION 'ABORT: partial state (% of 2 models already disabled). Review them before anything else. Nothing was changed.', v_disabled;
    END IF;

    -- fingerprint of every OTHER row, and of the two rows as they are now
    SELECT coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name, row_to_json(c)::text)), 'empty') INTO v_before
      FROM public.crud_models c WHERE c.model_name NOT IN ('cattle_tenants', 'pending_user_query');
    SELECT md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name)) INTO v_cur_fp
      FROM public.crud_models c WHERE c.model_name IN ('cattle_tenants', 'pending_user_query');

    -- an existing backup must hold exactly the two current rows; a new one is created below (only when writing)
    IF to_regclass(v_backup) IS NOT NULL THEN
        EXECUTE format('SELECT count(*), md5(string_agg(row_to_json(b)::text, %L ORDER BY b.model_name)) FROM %s b', '|', v_backup)
           INTO v_bak_rows, v_bak_fp;
        IF v_bak_rows <> 2 OR v_bak_fp IS DISTINCT FROM v_cur_fp THEN
            RAISE EXCEPTION 'ABORT: the backup table % exists with different content than the two current rows. It is never overwritten. Review it. Nothing was changed.', v_backup;
        END IF;
        RAISE NOTICE '118: the backup table already exists and holds exactly the two current rows (kept as it is).';
    ELSIF v_write THEN
        CREATE TABLE IF NOT EXISTS public.crud_models_backup_20261201_118 AS
        SELECT * FROM public.crud_models WHERE model_name IN ('cattle_tenants', 'pending_user_query');
        EXECUTE format('SELECT count(*), md5(string_agg(row_to_json(b)::text, %L ORDER BY b.model_name)) FROM %s b', '|', v_backup)
           INTO v_bak_rows, v_bak_fp;
        IF v_bak_rows <> 2 OR v_bak_fp IS DISTINCT FROM v_cur_fp THEN
            RAISE EXCEPTION 'ABORT: the new backup does not hold exactly the two current rows. Nothing was changed.';
        END IF;
    ELSE
        RAISE NOTICE '118 dry run: the backup table % would be created.', v_backup;
    END IF;

    IF NOT v_write THEN
        PERFORM set_config('t118.result', 'dry', true);
        RAISE NOTICE '118 dry run: every precondition holds; two rows would be disabled.';
        RETURN;
    END IF;

    UPDATE public.crud_models
       SET allowed_ops = '{}',
           allowed_roles_select = 'NONE', allowed_roles_insert = 'NONE',
           allowed_roles_update = 'NONE', allowed_roles_delete = 'NONE'
     WHERE model_name IN ('cattle_tenants', 'pending_user_query');
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 2 THEN
        RAISE EXCEPTION 'ABORT: the UPDATE touched % row(s), expected exactly 2. Nothing was changed (the transaction is rolled back).', v_updated;
    END IF;

    SELECT count(*) INTO v_disabled FROM public.crud_models
     WHERE model_name IN ('cattle_tenants', 'pending_user_query')
       AND allowed_ops = '{}' AND allowed_roles_select = 'NONE' AND allowed_roles_insert = 'NONE'
       AND allowed_roles_update = 'NONE' AND allowed_roles_delete = 'NONE';
    SELECT coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name, row_to_json(c)::text)), 'empty') INTO v_after
      FROM public.crud_models c WHERE c.model_name NOT IN ('cattle_tenants', 'pending_user_query');
    IF v_disabled <> 2 THEN
        RAISE EXCEPTION 'ABORT: the two models are not disabled after the UPDATE. Nothing was changed.';
    END IF;
    IF v_after IS DISTINCT FROM v_before THEN
        RAISE EXCEPTION 'ABORT: the other crud_models rows changed during the migration. Nothing was changed.';
    END IF;
    PERFORM set_config('t118.result', CASE WHEN v_apply THEN 'applied' ELSE 'rehearsed' END, true);
    RAISE NOTICE '118: two rows disabled, the other crud_models rows are identical (md5 %).', v_after;
END $$;

SELECT model_name, table_name, allowed_ops, allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete
  FROM public.crud_models
 WHERE model_name IN ('cattle_tenants', 'pending_user_query')
 ORDER BY 1;

SELECT coalesce(current_setting('t118.result', true), '') AS t118_result \gset
SELECT (:'t118_result' = 'noop') AS t118_noop \gset
\if :t118_noop
ROLLBACK;
\echo '118: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** 118 COMMITTED - verify with 118_state_check.sql -v expect=applied ***'
\elif :rehearse
ROLLBACK;
\echo '*** 118 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** 118 DRY RUN: rolled back, nothing changed ***'
\endif
