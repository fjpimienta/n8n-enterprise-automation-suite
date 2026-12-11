-- H006_rollback.sql  (PROPOSAL: not applied anywhere)
-- Reverts H006_news_ingest_role.sql: revokes the five privileges and drops the news ingestion role, and ONLY that role. It never touches a row, a table or a sequence.
-- Fail-closed: aborts (changes nothing) if the role has an open session, owns any object, holds a privilege outside the five of H006, or is a member of another role.
-- Idempotent: if the role does not exist the script says so and changes nothing.
-- The role name comes from the psql variable "role" (default: news_ingest). Modes: dry run by default; rehearse=true ends in ROLLBACK; apply=true commits.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v role=news_ingest] [-v rehearse=true | -v apply=true] -f H006_rollback.sql
\if :{?embedded}
\else
\set ON_ERROR_STOP on
\endif
\if :{?apply}
\else
\set apply false
\endif
\if :{?rehearse}
\else
\set rehearse false
\endif
\if :{?role}
\else
\set role news_ingest
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h006.apply', :'apply', true) AS apply, set_config('h006.rehearse', :'rehearse', true) AS rehearse,
       set_config('h006.role', :'role', true) AS role, set_config('h006.noop', 'false', true) AS noop;

DO $$
DECLARE
    v_apply    boolean := current_setting('h006.apply')::boolean;
    v_rehearse boolean := current_setting('h006.rehearse')::boolean;
    v_role     text    := current_setting('h006.role');
    v_db       text    := current_database();
    v_oid      oid;
    v_seq      regclass;
    n          bigint;
    fp0 text; fp1 text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    IF v_role !~ '^[a-z_][a-z0-9_]{0,62}$' THEN RAISE EXCEPTION 'ABORT: the role name "%" does not match ^[a-z_][a-z0-9_]{0,62}$.', v_role; END IF;
    SELECT oid INTO v_oid FROM pg_roles WHERE rolname = v_role;
    IF v_oid IS NULL THEN
        PERFORM set_config('h006.noop', 'true', true);
        RAISE NOTICE 'H006 rollback: the role % does not exist; nothing to do.', v_role;
        RETURN;
    END IF;
    SELECT count(*) INTO n FROM pg_stat_activity WHERE usename = v_role;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the role % has % open session(s); deactivate the workflow and wait. Nothing was changed.', v_role, n; END IF;
    SELECT count(*) INTO n FROM pg_auth_members WHERE member = v_oid OR roleid = v_oid;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the role % has role memberships; the owner must decide. Nothing was changed.', v_role; END IF;
    SELECT count(*) INTO n FROM pg_shdepend d WHERE d.refobjid = v_oid AND d.deptype = 'o';
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the role % owns % object(s). Nothing was changed.', v_role, n; END IF;
    v_seq := pg_get_serial_sequence('public.news_articles', 'id')::regclass;
    -- any privilege outside the five of H006 (other tables, other sequences, other schemas) stops the rollback
    SELECT count(*) INTO n FROM pg_class c WHERE c.relkind IN ('r','p','v','m','f','S') AND c.relacl IS NOT NULL
           AND c.oid NOT IN ('public.news_articles'::regclass, v_seq)
           AND EXISTS (SELECT 1 FROM aclexplode(c.relacl) a WHERE a.grantee = v_oid);
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the role % holds explicit privileges on % other relation(s); the owner must decide. Nothing was changed.', v_role, n; END IF;
    SELECT count(*) INTO n FROM pg_attribute x, aclexplode(x.attacl) a WHERE x.attacl IS NOT NULL AND a.grantee = v_oid AND x.attrelid <> 'public.news_articles'::regclass;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the role % holds % column privilege(s) on other relation(s); the owner must decide. Nothing was changed.', v_role, n; END IF;
    RAISE NOTICE 'H006 rollback plan: revoke the five privileges and drop the role %.', v_role;
    IF NOT (v_apply OR v_rehearse) THEN RAISE NOTICE 'H006 rollback dry run: preconditions hold. Nothing was changed.'; RETURN; END IF;

    LOCK TABLE public.news_articles IN SHARE MODE;
    EXECUTE format('SELECT md5(coalesce(string_agg(x::text, %L ORDER BY x::text), %L)) FROM public.news_articles x', '#', '') INTO fp0;
    EXECUTE format('REVOKE ALL ON TABLE public.news_articles FROM %I', v_role);
    EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM %I', v_seq, v_role);
    EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I', v_role);
    EXECUTE format('REVOKE ALL ON DATABASE %I FROM %I', v_db, v_role);
    EXECUTE format('DROP ROLE %I', v_role);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN RAISE EXCEPTION 'ABORT: the role is still present after the rollback.'; END IF;
    EXECUTE format('SELECT md5(coalesce(string_agg(x::text, %L ORDER BY x::text), %L)) FROM public.news_articles x', '#', '') INTO fp1;
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of news_articles changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H006 rollback: role % dropped; no row was modified.', v_role;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h006.noop', true), '') = 'true' AS h006_noop \gset
\if :h006_noop
ROLLBACK;
\echo 'H006 rollback: the role does not exist, nothing changed'
\elif :apply
COMMIT;
\echo '*** H006 ROLLBACK COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H006 ROLLBACK REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H006 ROLLBACK DRY RUN: rolled back, nothing changed ***'
\endif
\endif
