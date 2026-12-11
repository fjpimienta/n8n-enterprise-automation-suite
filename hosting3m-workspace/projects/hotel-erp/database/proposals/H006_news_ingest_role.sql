-- H006_news_ingest_role.sql  (PROPOSAL: not applied anywhere)
-- Creates ONE least-privilege database role for the dedicated news ingestion workflow (workflows/03-rag-news-intelligence/v6/news-ingest.json) and grants it
-- exactly: CONNECT on the current database, USAGE on schema public, INSERT and SELECT on public.news_articles, USAGE on the sequence behind news_articles.id.
-- Nothing else: no UPDATE, DELETE, TRUNCATE, no other table, no other sequence, no ownership. The role is created WITHOUT a password: the owner sets it by hand
-- (psql meta-command password, with a leading backslash) and stores it only in the n8n credential. NEVER put a password in this file or in the repository.
-- The role name comes from the psql variable "role" (default: news_ingest); it must match ^[a-z_][a-z0-9_]{0,62}$.
-- Fail-closed preconditions, re-checked inside the transaction: news_articles has the columns and the UNIQUE (url) constraint (news_articles_url_key) that the
-- workflow statement relies on, and it has NO tenant column (the table is global by owner decision); if the role already exists it has no dangerous attribute.
-- Idempotent: running it again changes nothing. A data fingerprint and a structure fingerprint of news_articles are compared before the end (no row is read for change or written).
-- Modes: dry run by default (reports, changes nothing, takes no table lock); rehearse=true runs the full path and ends in ROLLBACK; apply=true commits.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v role=news_ingest] [-v rehearse=true | -v apply=true] -f H006_news_ingest_role.sql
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

CREATE OR REPLACE FUNCTION pg_temp.h006_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE s text;
BEGIN
    EXECUTE format('SELECT coalesce(string_agg(x::text, %L ORDER BY x::text), %L) FROM public.news_articles x', '#', '') INTO s;
    RETURN md5(s);
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.h006_struct() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce(string_agg(x, '#' ORDER BY x), '')) FROM (
    SELECT 'col|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') AS x
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = 'public.news_articles'::regclass AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'con|' || c.conname || '|' || pg_get_constraintdef(c.oid) || '|' || c.convalidated::text FROM pg_constraint c WHERE c.conrelid = 'public.news_articles'::regclass
    UNION ALL
    SELECT 'idx|' || i.indexdef FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'news_articles') q $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h006.apply')::boolean;
    v_rehearse boolean := current_setting('h006.rehearse')::boolean;
    v_role     text    := current_setting('h006.role');
    v_write    boolean;
    v_db       text    := current_database();
    v_seq      regclass;
    v_oid      oid;
    n          bigint;
    fp0 text; fp1 text; st0 text; st1 text;
    r          record;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    IF v_role !~ '^[a-z_][a-z0-9_]{0,62}$' THEN RAISE EXCEPTION 'ABORT: the role name "%" does not match ^[a-z_][a-z0-9_]{0,62}$.', v_role; END IF;
    v_write := v_apply OR v_rehearse;
    IF to_regclass('public.news_articles') IS NULL THEN RAISE EXCEPTION 'ABORT: the table public.news_articles was not found.'; END IF;
    IF v_write THEN
        LOCK TABLE public.news_articles IN SHARE MODE;
    ELSE
        RAISE NOTICE 'H006 dry run: no table lock is taken, so the checks below are a snapshot, not a guarantee.';
    END IF;

    -- Structural preconditions (fail-closed) -----------------------------------------------------------------------------------------------
    FOR r IN SELECT * FROM (VALUES ('url','character varying(2048)',true), ('title','character varying(255)',true), ('source','character varying(100)',false),
                                   ('image','character varying(2048)',false), ('published_at','timestamp with time zone',false)) v(col, typ, nn) LOOP
        SELECT count(*) INTO n FROM pg_attribute a WHERE a.attrelid = 'public.news_articles'::regclass AND a.attname = r.col AND NOT a.attisdropped
               AND format_type(a.atttypid, a.atttypmod) = r.typ AND a.attnotnull = r.nn;
        IF n <> 1 THEN RAISE EXCEPTION 'ABORT: column news_articles.% is not "%" (not null = %) as the workflow statement expects.', r.col, r.typ, r.nn; END IF;
    END LOOP;
    SELECT count(*) INTO n FROM pg_attribute WHERE attrelid = 'public.news_articles'::regclass AND attnum > 0 AND NOT attisdropped AND attname IN ('id_company','tenant_id');
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: news_articles has a tenant column; the table was decided to be global. The owner must decide before this role is created.'; END IF;
    SELECT count(*) INTO n FROM pg_constraint WHERE conrelid = 'public.news_articles'::regclass AND conname = 'news_articles_url_key' AND contype = 'u'
           AND pg_get_constraintdef(oid) = 'UNIQUE (url)';
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: news_articles_url_key UNIQUE (url) was not found; ON CONFLICT (url) would fail.'; END IF;
    v_seq := pg_get_serial_sequence('public.news_articles', 'id')::regclass;
    IF v_seq IS NULL THEN RAISE EXCEPTION 'ABORT: news_articles.id has no owned sequence.'; END IF;

    fp0 := pg_temp.h006_fp();
    st0 := pg_temp.h006_struct();

    -- Role state ---------------------------------------------------------------------------------------------------------------------------
    SELECT oid INTO v_oid FROM pg_roles WHERE rolname = v_role;
    IF v_oid IS NOT NULL THEN
        SELECT count(*) INTO n FROM pg_roles WHERE oid = v_oid AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls);
        IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the role % exists with a dangerous attribute (superuser, createdb, createrole, replication or bypassrls). Nothing was changed.', v_role; END IF;
        SELECT count(*) INTO n FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') AND c.relname <> 'news_articles'
               AND has_table_privilege(v_oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE');
        IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the role % can already write to % other table(s) (directly, through PUBLIC or through a membership). Nothing was changed.', v_role, n; END IF;
        SELECT count(*) INTO n FROM pg_auth_members WHERE member = v_oid;
        IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the role % is a member of % other role(s). Nothing was changed.', v_role, n; END IF;
        RAISE NOTICE 'H006 plan: the role % exists; the grants are (re)applied idempotently.', v_role;
    ELSE
        RAISE NOTICE 'H006 plan: create the role % (LOGIN, no password, no dangerous attribute) and grant the five privileges.', v_role;
    END IF;

    IF NOT v_write THEN
        RAISE NOTICE 'H006 dry run: preconditions hold. Nothing was changed.';
        RETURN;
    END IF;

    IF v_oid IS NULL THEN
        EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5', v_role);
        EXECUTE format('ALTER ROLE %I SET statement_timeout = %L', v_role, '30s');
    END IF;
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I', v_db, v_role);
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', v_role);
    EXECUTE format('GRANT SELECT, INSERT ON TABLE public.news_articles TO %I', v_role);
    EXECUTE format('GRANT USAGE ON SEQUENCE %s TO %I', v_seq, v_role);

    -- Post-conditions ----------------------------------------------------------------------------------------------------------------------
    SELECT oid INTO v_oid FROM pg_roles WHERE rolname = v_role;
    SELECT count(*) INTO n FROM aclexplode((SELECT relacl FROM pg_class WHERE oid = 'public.news_articles'::regclass)) a WHERE a.grantee = v_oid;
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: the role does not hold exactly two privileges on news_articles (found %).', n; END IF;
    SELECT count(*) INTO n FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') AND c.relname <> 'news_articles'
           AND has_table_privilege(v_oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE');
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the role can write to % other table(s) after the grants.', n; END IF;
    IF has_table_privilege(v_oid, 'public.news_articles'::regclass, 'UPDATE,DELETE,TRUNCATE') THEN RAISE EXCEPTION 'ABORT: the role can update, delete or truncate news_articles.'; END IF;
    fp1 := pg_temp.h006_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of news_articles changed during this transaction (fingerprint differs).'; END IF;
    st1 := pg_temp.h006_struct();
    IF st1 IS DISTINCT FROM st0 THEN RAISE EXCEPTION 'ABORT: the structure of news_articles changed during this transaction.'; END IF;
    RAISE NOTICE 'H006: role % ready (CONNECT, schema USAGE, SELECT+INSERT on news_articles, sequence USAGE); no row was modified. The role has NO password: set it by hand (psql meta-command password, with a leading backslash).', v_role;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h006.noop', true), '') = 'true' AS h006_noop \gset
\if :h006_noop
ROLLBACK;
\echo 'H006: nothing to do'
\elif :apply
COMMIT;
\echo '*** H006 COMMITTED: now set the role password by hand (psql meta-command password, leading backslash) and store it only in the n8n credential ***'
\elif :rehearse
ROLLBACK;
\echo '*** H006 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H006 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
