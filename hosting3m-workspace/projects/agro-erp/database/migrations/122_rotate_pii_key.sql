-- 122_rotate_pii_key.sql
-- Rotates the pgcrypto key that encrypts CURP / RFC. The current key was committed in clear text (011) to a public repository, so it is compromised.
-- REQUIRES 011 (fn_pii_key, livestock_producers). Aborts if missing.
--
-- What changes, all in ONE transaction
--   agro_private.pii_keys            new private table (schema and table revoked from PUBLIC). Holds every key version; exactly one is active. The new key is generated
--                                    INSIDE the database with gen_random_bytes: it is never printed, typed or committed. NEVER register this table in crud_models.
--   agro_private.pii_key_objects     the previous text of every object this migration replaces, so the rollback restores it exactly.
--   every bytea column "*_enc"       of a public table is decrypted with the current key and encrypted with the new one. No other column changes (triggers do not fire).
--   public.fn_pii_key()              reads the active key instead of holding a literal. It fails if there is no active key (it never returns NULL).
--                                    EXECUTE is revoked from PUBLIC.
--   backup_readonly_user             (if it exists) may read the private schema and execute fn_pii_key(): without it pg_dump stops on the new schema, and a backup without
--                                    the key could not be read. It is not a new power: that role could already read the old key and the decrypted views.
--   views that embed the key         (view_employee_credentials) call fn_pii_key() instead. Columns, owner, grants and triggers stay.
--   trigger_manage_credentials()     same text, with fn_pii_key() instead of the literal. It is the INSTEAD OF trigger of that view; it is not versioned in this
--                                    repository. Its logic is not changed.
--   Not touched: the *_hash columns, fn_encrypt_pii, fn_hash_pii, vw_livestock_producers, crud_models, any other data.
--
-- FAIL CLOSED: aborts, changing nothing, if a value cannot be decrypted with the current key, if a function other than those two, a materialized view, a column default or
-- an n8n workflow stored in this database embeds the key (production keeps them in another one: 122_n8n_check.sql), if an unexpected column looks encrypted, or if another role without superuser can read a view that decrypts.
-- The current key is read from fn_pii_key(); it is not written here.
-- Tenants: the key is one for the whole database, so the rotation covers every company. No row moves between companies and none is shown.
-- Safety pattern: dry run by default, one transaction, lock_timeout 10s. Rollback: 122_rollback.sql. State: 122_state_check.sql. Tests: 122_tests.sql.
-- Usage:   psql -X -v ON_ERROR_STOP=1 -f 122_rotate_pii_key.sql                (dry run: ROLLBACK)
--          psql -X -v ON_ERROR_STOP=1 -v apply=true -f 122_rotate_pii_key.sql  (COMMIT)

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
-- The statements below handle the key: keep them out of the server log.
SET LOCAL log_statement = 'none';
SET LOCAL log_min_duration_statement = -1;
SET LOCAL log_min_error_statement = 'panic';

-- 1) Preconditions ---------------------------------------------------------------------------------------------------------

DO $$
DECLARE
    v_key  text;
    v_list text;
    v_n    bigint;
    c      record;
BEGIN
    IF to_regprocedure('public.fn_pii_key()') IS NULL OR to_regclass('public.livestock_producers') IS NULL THEN
        RAISE EXCEPTION 'ABORT 122: migration 011 must be applied first.';
    END IF;
    IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
        RAISE EXCEPTION 'ABORT 122: run it as the superuser that owns the database objects.';
    END IF;
    IF position('agro_private.pii_keys' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.fn_pii_key()'::regprocedure)) > 0 THEN
        RAISE EXCEPTION 'ABORT 122: already applied (fn_pii_key reads agro_private.pii_keys). Nothing was changed.';
    END IF;
    v_key := public.fn_pii_key();
    IF v_key IS NULL OR length(v_key) < 16 THEN
        RAISE EXCEPTION 'ABORT 122: the current key is empty or too short to look for it safely.';
    END IF;

    SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_list FROM pg_proc p
     WHERE strpos(p.prosrc, v_key) > 0 AND p.oid <> 'public.fn_pii_key()'::regprocedure
       AND p.oid IS DISTINCT FROM to_regprocedure('public.trigger_manage_credentials()');
    IF v_list IS NOT NULL THEN
        RAISE EXCEPTION 'ABORT 122: these functions embed the key and must be reviewed first: %', v_list;
    END IF;
    SELECT string_agg(schemaname || '.' || matviewname, ', ') INTO v_list FROM pg_matviews WHERE strpos(definition, v_key) > 0;
    IF v_list IS NOT NULL THEN
        RAISE EXCEPTION 'ABORT 122: these materialized views embed the key: %', v_list;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_attrdef WHERE strpos(pg_get_expr(adbin, adrelid), v_key) > 0)
       OR EXISTS (SELECT 1 FROM pg_trigger WHERE strpos(pg_get_triggerdef(oid), v_key) > 0)
       OR EXISTS (SELECT 1 FROM pg_indexes WHERE strpos(indexdef, v_key) > 0) THEN
        RAISE EXCEPTION 'ABORT 122: a column default, a trigger or an index embeds the key.';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_depend WHERE refclassid = 'pg_proc'::regclass AND refobjid = 'public.fn_pii_key()'::regprocedure
                AND classid <> 'pg_rewrite'::regclass) THEN
        RAISE EXCEPTION 'ABORT 122: an object other than a view depends on fn_pii_key().';
    END IF;
    SELECT string_agg(k.oid::regclass::text, ', ') INTO v_list FROM pg_class k
     WHERE k.relkind = 'v' AND k.reloptions IS NOT NULL AND strpos(pg_get_viewdef(k.oid), v_key) > 0;
    IF v_list IS NOT NULL THEN
        RAISE EXCEPTION 'ABORT 122: these views embed the key and have options that a replace would lose: %', v_list;
    END IF;

    -- A workflow that writes with the old key would leave rows nobody can read afterwards.
    IF to_regclass('public.workflow_entity') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM public.workflow_entity w WHERE strpos(to_jsonb(w)::text, $1) > 0' INTO v_n USING v_key;
        IF v_n > 0 THEN
            RAISE EXCEPTION 'ABORT 122: % n8n workflow(s) embed the key. They must stop using it first.', v_n;
        END IF;
    END IF;

    -- A role that inherits from the owner (the superuser running this) keeps its access, so it is not affected.
    -- The key stops being readable by everyone: a restricted role reading a decrypting view would start to fail, so it must be decided first.
    SELECT string_agg(r.rolname || ' on ' || k.oid::regclass::text, ', ') INTO v_list
      FROM pg_class k CROSS JOIN pg_roles r
     WHERE k.relkind = 'v' AND NOT r.rolsuper AND r.rolname NOT LIKE 'pg\_%' AND r.rolname <> 'backup_readonly_user'
       AND NOT pg_has_role(r.oid, current_user, 'USAGE')
       AND (strpos(pg_get_viewdef(k.oid), v_key) > 0 OR strpos(pg_get_viewdef(k.oid), 'fn_pii_key()') > 0)
       AND has_table_privilege(r.oid, k.oid, 'SELECT') AND has_schema_privilege(r.oid, k.relnamespace, 'USAGE');
    IF v_list IS NOT NULL THEN
        RAISE EXCEPTION 'ABORT 122: roles without superuser can read decrypted data: %', v_list;
    END IF;

    FOR c IN SELECT a.attrelid::regclass AS tbl, a.attname, a.atttypid, a.attname LIKE '%\_enc' AS named
               FROM pg_attribute a JOIN pg_class k ON k.oid = a.attrelid
              WHERE k.relnamespace = 'public'::regnamespace AND k.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
                AND (a.attname LIKE '%\_enc' OR a.atttypid = 'bytea'::regtype)
    LOOP
        IF c.named AND c.atttypid <> 'bytea'::regtype THEN
            RAISE EXCEPTION 'ABORT 122: %.% ends in _enc but is not bytea.', c.tbl, c.attname;
        END IF;
        IF NOT c.named THEN
            -- 0xC3 opens an OpenPGP message encrypted with a passphrase.
            EXECUTE format('SELECT count(*) FROM %s WHERE length(%I) > 20 AND get_byte(%I, 0) = 195', c.tbl, c.attname, c.attname) INTO v_n;
            IF v_n > 0 THEN
                RAISE EXCEPTION 'ABORT 122: %.% holds % value(s) that look encrypted, but its name does not end in _enc.', c.tbl, c.attname, v_n;
            END IF;
        END IF;
    END LOOP;
    RAISE NOTICE '122: preconditions OK';
END $$;

-- 2) Private storage -------------------------------------------------------------------------------------------------------

CREATE SCHEMA IF NOT EXISTS agro_private;
REVOKE ALL ON SCHEMA agro_private FROM PUBLIC;
COMMENT ON SCHEMA agro_private IS '122: internal secrets. Never expose through crud_models or grant to application roles.';

CREATE TABLE IF NOT EXISTS agro_private.pii_keys (
    key_version integer PRIMARY KEY,
    key_value   text NOT NULL CHECK (length(key_value) >= 16),
    is_active   boolean NOT NULL,
    note        text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pii_keys_one_active ON agro_private.pii_keys (is_active) WHERE is_active;
COMMENT ON TABLE agro_private.pii_keys IS '122: pgcrypto keys for CURP / RFC. One active row. Old versions stay so that older backups can be read.';

CREATE TABLE IF NOT EXISTS agro_private.pii_key_objects (
    key_version integer NOT NULL REFERENCES agro_private.pii_keys (key_version),
    object_kind text NOT NULL CHECK (object_kind IN ('function', 'view')),
    object_name text NOT NULL,
    definition  text NOT NULL,
    public_exec boolean,
    PRIMARY KEY (key_version, object_name)
);
COMMENT ON TABLE agro_private.pii_key_objects IS '122: text of the objects before the rotation to key_version (used by 122_rollback.sql). It contains the previous key.';
REVOKE ALL ON agro_private.pii_keys, agro_private.pii_key_objects FROM PUBLIC;

-- 3) Rotation --------------------------------------------------------------------------------------------------------------

DO $$
DECLARE
    v_old    text := public.fn_pii_key();
    v_new    text := encode(public.gen_random_bytes(48), 'base64');
    v_ver    integer;
    v_rest0  text;
    v_rest1  text;
    v_plain0 text;
    v_plain1 text;
    v_n0     bigint;
    v_n1     bigint;
    v_def    text;
    v_total  bigint := 0;
    c        record;
BEGIN
    -- Version 1 is the key that existed before this table. After a rollback it is already here.
    IF NOT EXISTS (SELECT 1 FROM agro_private.pii_keys) THEN
        INSERT INTO agro_private.pii_keys (key_version, key_value, is_active, note) VALUES (1, v_old, true, 'COMPROMISED: published in the repository (011)');
    END IF;
    IF (SELECT key_value FROM agro_private.pii_keys WHERE is_active) IS DISTINCT FROM v_old THEN
        RAISE EXCEPTION 'ABORT 122: the active row of pii_keys is not the key in use.';
    END IF;
    UPDATE agro_private.pii_keys SET is_active = false WHERE is_active;
    INSERT INTO agro_private.pii_keys (key_version, key_value, is_active, note)
    SELECT max(key_version) + 1, v_new, true, 'generated by 122' FROM agro_private.pii_keys RETURNING key_version INTO v_ver;

    INSERT INTO agro_private.pii_key_objects (key_version, object_kind, object_name, definition, public_exec)
    VALUES (v_ver, 'function', 'public.fn_pii_key()', pg_get_functiondef('public.fn_pii_key()'::regprocedure), has_function_privilege('public', 'public.fn_pii_key()', 'EXECUTE'));

    -- Only the encrypted columns may change: no updated_at, audit or encryption trigger must fire.
    SET LOCAL session_replication_role = replica;
    FOR c IN SELECT a.attrelid::regclass AS tbl, a.attname
               FROM pg_attribute a JOIN pg_class k ON k.oid = a.attrelid
              WHERE k.relnamespace = 'public'::regnamespace AND k.relkind IN ('r', 'p') AND NOT k.relispartition AND a.attnum > 0 AND NOT a.attisdropped
                AND a.attname LIKE '%\_enc'
              ORDER BY 1::text, 2
    LOOP
        EXECUTE format('LOCK TABLE %s IN SHARE ROW EXCLUSIVE MODE', c.tbl);
        BEGIN
            EXECUTE format('SELECT count(%1$I), md5(string_agg(md5(public.pgp_sym_decrypt(%1$I, $1)), '','' ORDER BY md5(public.pgp_sym_decrypt(%1$I, $1)), md5((to_jsonb(t) - %3$L)::text))),
                                   md5(string_agg(md5((to_jsonb(t) - %3$L)::text), '','' ORDER BY md5((to_jsonb(t) - %3$L)::text))) FROM %2$s t', c.attname, c.tbl, c.attname)
               INTO v_n0, v_plain0, v_rest0 USING v_old;
        EXCEPTION WHEN external_routine_invocation_exception THEN
            RAISE EXCEPTION 'ABORT 122: %.% has a value that the current key cannot decrypt.', c.tbl, c.attname;
        END;
        EXECUTE format('UPDATE %2$s SET %1$I = public.pgp_sym_encrypt(public.pgp_sym_decrypt(%1$I, $1), $2) WHERE %1$I IS NOT NULL', c.attname, c.tbl) USING v_old, v_new;
        EXECUTE format('SELECT count(%1$I), md5(string_agg(md5(public.pgp_sym_decrypt(%1$I, $1)), '','' ORDER BY md5(public.pgp_sym_decrypt(%1$I, $1)), md5((to_jsonb(t) - %3$L)::text))),
                               md5(string_agg(md5((to_jsonb(t) - %3$L)::text), '','' ORDER BY md5((to_jsonb(t) - %3$L)::text))) FROM %2$s t', c.attname, c.tbl, c.attname)
           INTO v_n1, v_plain1, v_rest1 USING v_new;
        IF v_n0 <> v_n1 OR v_plain0 IS DISTINCT FROM v_plain1 OR v_rest0 IS DISTINCT FROM v_rest1 THEN
            RAISE EXCEPTION 'ABORT 122: %.% does not read the same after the rotation.', c.tbl, c.attname;
        END IF;
        v_total := v_total + v_n1;
        RAISE NOTICE '122: %.% -> % value(s) re-encrypted', c.tbl, c.attname, v_n1;
    END LOOP;
    SET LOCAL session_replication_role = origin;

    FOR c IN SELECT k.oid, k.oid::regclass::text AS name, pg_get_viewdef(k.oid) AS def FROM pg_class k
              WHERE k.relkind = 'v' AND strpos(pg_get_viewdef(k.oid), v_old) > 0
    LOOP
        INSERT INTO agro_private.pii_key_objects (key_version, object_kind, object_name, definition) VALUES (v_ver, 'view', c.name, c.def);
        v_def := replace(replace(c.def, quote_literal(v_old) || '::text', 'public.fn_pii_key()'), quote_literal(v_old), 'public.fn_pii_key()');
        IF strpos(v_def, v_old) > 0 THEN
            RAISE EXCEPTION 'ABORT 122: could not remove the key from view %.', c.name;
        END IF;
        EXECUTE format('CREATE OR REPLACE VIEW %s AS %s', c.name, v_def);
        RAISE NOTICE '122: view % now calls fn_pii_key()', c.name;
    END LOOP;

    IF to_regprocedure('public.trigger_manage_credentials()') IS NOT NULL THEN
        v_def := pg_get_functiondef(to_regprocedure('public.trigger_manage_credentials()'));
        IF strpos(v_def, v_old) > 0 THEN
            -- A doubled quote means the key is inside another string: a replacement there would not be a call.
            IF strpos(v_def, quote_literal(quote_literal(v_old))) > 0 OR strpos(v_def, '''''' || v_old) > 0 THEN
                RAISE EXCEPTION 'ABORT 122: trigger_manage_credentials() holds the key inside another string.';
            END IF;
            INSERT INTO agro_private.pii_key_objects (key_version, object_kind, object_name, definition)
            VALUES (v_ver, 'function', 'public.trigger_manage_credentials()', v_def);
            v_def := replace(v_def, quote_literal(v_old), 'public.fn_pii_key()');
            IF strpos(v_def, v_old) > 0 THEN
                RAISE EXCEPTION 'ABORT 122: could not remove the key from trigger_manage_credentials().';
            END IF;
            EXECUTE v_def;
            RAISE NOTICE '122: trigger_manage_credentials() now calls fn_pii_key()';
        END IF;
    END IF;
    RAISE NOTICE '122: % value(s) in total, active key version %', v_total, v_ver;
END $$;

-- 4) The key function ------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_pii_key()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_key text;
BEGIN
    SELECT k.key_value INTO v_key FROM agro_private.pii_keys k WHERE k.is_active;
    IF v_key IS NULL THEN
        RAISE EXCEPTION 'fn_pii_key: there is no active key.' USING ERRCODE = 'P0002';
    END IF;
    RETURN v_key;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_pii_key() FROM PUBLIC;
DO $$
BEGIN
    IF to_regrole('backup_readonly_user') IS NOT NULL THEN
        GRANT USAGE ON SCHEMA agro_private TO backup_readonly_user;
        GRANT SELECT ON agro_private.pii_keys, agro_private.pii_key_objects TO backup_readonly_user;
        GRANT EXECUTE ON FUNCTION public.fn_pii_key() TO backup_readonly_user;
        RAISE NOTICE '122: backup_readonly_user can read the private schema (needed by pg_dump)';
    END IF;
END $$;
COMMENT ON FUNCTION public.fn_pii_key() IS
    '122: active pgcrypto key for the *_enc columns, read from agro_private.pii_keys. Never write a key in a function, view, workflow or file.';

-- 5) Post-checks -----------------------------------------------------------------------------------------------------------

DO $$
DECLARE
    v_old text;
    v_n   bigint;
    c     record;
BEGIN
    SELECT key_value INTO v_old FROM agro_private.pii_keys WHERE NOT is_active ORDER BY key_version DESC LIMIT 1;
    IF public.fn_pii_key() = v_old THEN
        RAISE EXCEPTION '122: the key did not change';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc WHERE strpos(prosrc, v_old) > 0 OR strpos(prosrc, public.fn_pii_key()) > 0)
       OR EXISTS (SELECT 1 FROM pg_views WHERE strpos(definition, v_old) > 0 OR strpos(definition, public.fn_pii_key()) > 0) THEN
        RAISE EXCEPTION '122: a function or a view still embeds a key';
    END IF;
    IF has_function_privilege('public', 'public.fn_pii_key()', 'EXECUTE') OR has_schema_privilege('public', 'agro_private', 'USAGE') THEN
        RAISE EXCEPTION '122: PUBLIC can still reach the key';
    END IF;
    IF EXISTS (SELECT 1 FROM public.crud_models WHERE table_name LIKE '%pii_key%') THEN
        RAISE EXCEPTION '122: the key table is registered in crud_models';
    END IF;
    -- Every view that decrypts must still be readable from start to end.
    FOR c IN SELECT k.oid::regclass AS name FROM pg_class k WHERE k.relkind = 'v' AND strpos(pg_get_viewdef(k.oid), 'fn_pii_key()') > 0
    LOOP
        EXECUTE format('SELECT count(md5(v::text)) FROM %s v', c.name) INTO v_n;
        RAISE NOTICE '122: view % readable, % row(s)', c.name, v_n;
    END LOOP;
    RAISE NOTICE '122: OK';
END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 122 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 122 rolled back ***'
\endif
\endif
