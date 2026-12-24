-- 122_state_check.sql: READ-ONLY (BEGIN READ ONLY ... ROLLBACK). Never prints a key, a CURP or an RFC: only counts, names and short SHA-256 fingerprints of the key.
-- psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 122_state_check.sql
--   before       : fn_pii_key holds a literal and agro_private.pii_keys does not exist
--   applied      : fn_pii_key reads agro_private.pii_keys, no function or view embeds a key, PUBLIC cannot reach it
--   rolled_back  : fn_pii_key holds the previous literal again and agro_private.pii_keys keeps the history
-- In every state all the *_enc values must decrypt with the key in use. DATA must be identical in the three outputs unless somebody edited a producer in between.
\set ON_ERROR_STOP on
\if :{?embedded}
\else
BEGIN READ ONLY;
\endif
SET LOCAL log_min_error_statement = 'panic';
SELECT set_config('t122.expect', :'expect', false) AS expect;

\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx,
       (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superuser;

\echo === KEY (fingerprint only)
SELECT left(encode(public.digest(public.fn_pii_key(), 'sha256'), 'hex'), 8) AS key_sha256_8;

\echo === WHERE THE KEY IS EMBEDDED (names only)
SELECT 'function' AS kind, p.oid::regprocedure::text AS name FROM pg_proc p WHERE strpos(p.prosrc, public.fn_pii_key()) > 0
UNION ALL SELECT 'view', schemaname || '.' || viewname FROM pg_views WHERE strpos(definition, public.fn_pii_key()) > 0
UNION ALL SELECT 'materialized view', schemaname || '.' || matviewname FROM pg_matviews WHERE strpos(definition, public.fn_pii_key()) > 0
ORDER BY 1, 2;

\echo === VIEWS THAT CALL fn_pii_key
SELECT k.oid::regclass AS view FROM pg_class k WHERE k.relkind = 'v' AND strpos(pg_get_viewdef(k.oid), 'fn_pii_key()') > 0 ORDER BY 1::text;

\echo === DATA (see the NOTICE lines) AND ASSERTIONS
DO $$
DECLARE
    e       text := current_setting('t122.expect');
    v_key   text := public.fn_pii_key();
    v_table boolean := to_regclass('agro_private.pii_keys') IS NOT NULL;
    v_reads boolean := position('agro_private.pii_keys' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.fn_pii_key()'::regprocedure)) > 0;
    v_n     bigint;
    v_md5   text;
    c       record;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back (got %)', e; END IF;
    IF to_regclass('public.workflow_entity') IS NULL THEN
        RAISE NOTICE 'n8n workflows: not stored in this database, NOT checked';
    ELSE
        EXECUTE 'SELECT count(*) FROM public.workflow_entity w WHERE strpos(to_jsonb(w)::text, $1) > 0' INTO v_n USING v_key;
        RAISE NOTICE 'n8n workflows that embed the key: %', v_n;
        IF v_n > 0 THEN RAISE EXCEPTION 'FAIL: a workflow embeds the key'; END IF;
    END IF;
    FOR c IN SELECT a.attrelid::regclass AS tbl, a.attname FROM pg_attribute a JOIN pg_class k ON k.oid = a.attrelid
              WHERE k.relnamespace = 'public'::regnamespace AND k.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped AND a.attname LIKE '%\_enc'
              ORDER BY 1::text, 2
    LOOP
        BEGIN
            -- Fingerprint of the hash of each plaintext: equal before and after, and it reveals nothing.
            EXECUTE format('SELECT count(%1$I), left(encode(public.digest(string_agg(encode(public.digest(public.pgp_sym_decrypt(%1$I, $1), ''sha256''), ''hex''), '','' ORDER BY public.digest(public.pgp_sym_decrypt(%1$I, $1), ''sha256'')), ''sha256''), ''hex''), 8) FROM %2$s', c.attname, c.tbl)
               INTO v_n, v_md5 USING v_key;
        EXCEPTION WHEN external_routine_invocation_exception THEN
            RAISE EXCEPTION 'FAIL: %.% has a value that the key in use cannot decrypt', c.tbl, c.attname;
        END;
        RAISE NOTICE 'DATA %.%: % encrypted value(s), all readable, fingerprint %', c.tbl, c.attname, v_n, coalesce(v_md5, '-');
    END LOOP;

    IF e = 'applied' THEN
        IF NOT v_table OR NOT v_reads THEN RAISE EXCEPTION 'FAIL: fn_pii_key does not read agro_private.pii_keys'; END IF;
        EXECUTE 'SELECT count(*) FROM agro_private.pii_keys k WHERE EXISTS (SELECT 1 FROM pg_proc WHERE strpos(prosrc, k.key_value) > 0) OR EXISTS (SELECT 1 FROM pg_views WHERE strpos(definition, k.key_value) > 0)' INTO v_n;
        IF v_n > 0 THEN RAISE EXCEPTION 'FAIL: a function or a view embeds a key'; END IF;
        IF has_function_privilege('public', 'public.fn_pii_key()', 'EXECUTE') OR has_schema_privilege('public', 'agro_private', 'USAGE') THEN
            RAISE EXCEPTION 'FAIL: PUBLIC can reach the key';
        END IF;
        IF to_regrole('backup_readonly_user') IS NOT NULL THEN
            IF NOT (has_schema_privilege('backup_readonly_user', 'agro_private', 'USAGE') AND has_table_privilege('backup_readonly_user', 'agro_private.pii_keys', 'SELECT')
                    AND has_table_privilege('backup_readonly_user', 'agro_private.pii_key_objects', 'SELECT')) THEN
                RAISE EXCEPTION 'FAIL: backup_readonly_user cannot read agro_private, so its pg_dump would stop';
            END IF;
            RAISE NOTICE 'backup_readonly_user: can dump agro_private';
        END IF;
        IF EXISTS (SELECT 1 FROM public.crud_models WHERE table_name LIKE '%pii_key%') THEN RAISE EXCEPTION 'FAIL: the key table is registered in crud_models'; END IF;
    ELSE
        IF v_reads THEN RAISE EXCEPTION 'FAIL: 122 is applied (fn_pii_key reads agro_private.pii_keys)'; END IF;
        IF e = 'before' AND v_table THEN RAISE EXCEPTION 'FAIL: agro_private.pii_keys exists but expect=before (use rolled_back after a rollback)'; END IF;
        IF e = 'rolled_back' AND NOT v_table THEN RAISE EXCEPTION 'FAIL: agro_private.pii_keys is missing after a rollback (it should stay)'; END IF;
    END IF;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
\if :{?embedded}
\else
ROLLBACK;
\endif
