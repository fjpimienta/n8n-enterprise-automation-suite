-- 122 ROLLBACK. Encrypts the *_enc columns again with the previous key and restores fn_pii_key(), trigger_manage_credentials() and the views to their exact previous text.
-- WARNING: the previous key is public. Use this only if something stopped reading CURP / RFC, and apply 122 again as soon as the cause is fixed.
-- Nothing is deleted: agro_private.pii_keys keeps every key version (a backup taken after 122 needs the newer one).
-- Values written after 122 are converted too.
-- Usage:   psql -X -v ON_ERROR_STOP=1 -f 122_rollback.sql                -> dry run
--          psql -X -v ON_ERROR_STOP=1 -v apply=true -f 122_rollback.sql  -> commit
-- Then: 122_state_check.sql -v expect=rolled_back

\if :{?embedded}
\else
\set ON_ERROR_STOP on
\endif
\if :{?apply}
\else
\set apply false
\endif
\if :{?embedded}
\else
BEGIN;
\endif

SET LOCAL lock_timeout = '10s';
SET LOCAL log_statement = 'none';
SET LOCAL log_min_duration_statement = -1;
SET LOCAL log_min_error_statement = 'panic';

DO $$
DECLARE
    v_cur  text;
    v_prev text;
    v_ver  integer;
    v_a    text;
    v_b    text;
    c      record;
BEGIN
    IF to_regclass('agro_private.pii_keys') IS NULL
       OR position('agro_private.pii_keys' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.fn_pii_key()'::regprocedure)) = 0 THEN
        RAISE EXCEPTION 'ABORT 122 rollback: 122 is not applied. Nothing was changed.';
    END IF;
    SELECT key_version, key_value INTO v_ver, v_cur FROM agro_private.pii_keys WHERE is_active;
    -- Version 1 is always the key that the original objects embed.
    SELECT key_value INTO v_prev FROM agro_private.pii_keys WHERE key_version = 1;
    IF v_cur IS NULL OR v_prev IS NULL OR v_ver = 1 THEN
        RAISE EXCEPTION 'ABORT 122 rollback: the key versions are not the expected ones.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM agro_private.pii_key_objects WHERE key_version = v_ver AND object_name = 'public.fn_pii_key()') THEN
        RAISE EXCEPTION 'ABORT 122 rollback: the previous text of fn_pii_key is missing.';
    END IF;

    SET LOCAL session_replication_role = replica;
    FOR c IN SELECT a.attrelid::regclass AS tbl, a.attname
               FROM pg_attribute a JOIN pg_class k ON k.oid = a.attrelid
              WHERE k.relnamespace = 'public'::regnamespace AND k.relkind IN ('r', 'p') AND NOT k.relispartition AND a.attnum > 0 AND NOT a.attisdropped
                AND a.attname LIKE '%\_enc'
              ORDER BY 1::text, 2
    LOOP
        EXECUTE format('LOCK TABLE %s IN SHARE ROW EXCLUSIVE MODE', c.tbl);
        EXECUTE format('SELECT md5(string_agg(md5((to_jsonb(t) - %3$L)::text || coalesce(public.pgp_sym_decrypt(%1$I, $1), ''-'')), '','' ORDER BY md5((to_jsonb(t) - %3$L)::text || coalesce(public.pgp_sym_decrypt(%1$I, $1), ''-'')))) FROM %2$s t', c.attname, c.tbl, c.attname) INTO v_a USING v_cur;
        EXECUTE format('UPDATE %2$s SET %1$I = public.pgp_sym_encrypt(public.pgp_sym_decrypt(%1$I, $1), $2) WHERE %1$I IS NOT NULL', c.attname, c.tbl) USING v_cur, v_prev;
        EXECUTE format('SELECT md5(string_agg(md5((to_jsonb(t) - %3$L)::text || coalesce(public.pgp_sym_decrypt(%1$I, $1), ''-'')), '','' ORDER BY md5((to_jsonb(t) - %3$L)::text || coalesce(public.pgp_sym_decrypt(%1$I, $1), ''-'')))) FROM %2$s t', c.attname, c.tbl, c.attname) INTO v_b USING v_prev;
        IF v_a IS DISTINCT FROM v_b THEN
            RAISE EXCEPTION 'ABORT 122 rollback: %.% does not read the same.', c.tbl, c.attname;
        END IF;
    END LOOP;
    SET LOCAL session_replication_role = origin;

    FOR c IN SELECT * FROM agro_private.pii_key_objects WHERE key_version = v_ver LOOP
        IF c.object_kind = 'function' THEN
            EXECUTE c.definition;
            IF c.public_exec THEN GRANT EXECUTE ON FUNCTION public.fn_pii_key() TO PUBLIC; END IF;
        ELSE
            EXECUTE format('CREATE OR REPLACE VIEW %s AS %s', c.object_name, c.definition);
        END IF;
    END LOOP;
    UPDATE agro_private.pii_keys SET is_active = false WHERE is_active;
    UPDATE agro_private.pii_keys SET is_active = true WHERE key_version = 1;

    IF public.fn_pii_key() IS DISTINCT FROM v_prev THEN
        RAISE EXCEPTION 'ABORT 122 rollback: fn_pii_key does not return the previous key.';
    END IF;
    RAISE NOTICE '122 ROLLBACK: OK (the published key is in use again)';
END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 122 ROLLBACK COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 122 rollback rolled back ***'
\endif
\endif
