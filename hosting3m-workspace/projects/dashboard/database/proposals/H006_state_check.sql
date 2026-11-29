-- H006_state_check.sql: READ ONLY. Reports whether the news ingestion role of H006 exists and holds exactly its five privileges.
-- state: before (the role does not exist), applied (the role exists, has no dangerous attribute, holds exactly CONNECT, schema USAGE, SELECT+INSERT on news_articles and
-- USAGE on its sequence, and has NO other explicit privilege on any relation or column), partial (the role exists but a privilege is missing),
-- unexpected (a dangerous attribute, ANY extra privilege on another table, sequence, view or column - including a plain SELECT -, write access through PUBLIC, or a membership).
-- With the psql variable "embedded" set (H006_tests.sql) it does not open or end a transaction.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v role=news_ingest] [-v expect=before|partial|applied|rolled_back] -f H006_state_check.sql      (rolled_back is the same state as before)
\if :{?embedded}
\else
\set ON_ERROR_STOP on
\endif
\if :{?role}
\else
\set role news_ingest
\endif
\if :{?embedded}
\else
BEGIN READ ONLY;
\endif
SET LOCAL statement_timeout = '30s';
WITH
r AS (SELECT oid, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = :'role'),
seq AS (SELECT pg_get_serial_sequence('public.news_articles', 'id')::regclass AS s)
SELECT (SELECT count(*) FROM r) AS role_present,
       coalesce((SELECT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) FROM r), false) AS dangerous,
       coalesce((SELECT rolcanlogin FROM r), false) AS can_login,
       (SELECT count(*) FROM r, pg_database d, aclexplode(d.datacl) a WHERE d.datname = current_database() AND a.grantee = r.oid AND a.privilege_type = 'CONNECT') AS db_connect,
       (SELECT count(*) FROM r, pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname = 'public' AND a.grantee = r.oid AND a.privilege_type = 'USAGE') AS schema_usage,
       coalesce((SELECT string_agg(a.privilege_type, ',' ORDER BY a.privilege_type) FROM r, pg_class c, aclexplode(c.relacl) a
                  WHERE c.oid = 'public.news_articles'::regclass AND a.grantee = r.oid), '') AS table_privs,
       coalesce((SELECT string_agg(a.privilege_type, ',' ORDER BY a.privilege_type) FROM r, seq, pg_class c, aclexplode(c.relacl) a
                  WHERE c.oid = seq.s AND a.grantee = r.oid), '') AS seq_privs,
       (SELECT count(*) FROM r, pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') AND c.relname <> 'news_articles'
           AND has_table_privilege(r.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE')) AS other_writable,
       (SELECT count(*) FROM r, seq, pg_class c, aclexplode(c.relacl) a WHERE a.grantee = r.oid AND c.oid NOT IN ('public.news_articles'::regclass, seq.s)) AS extra_relation_acl,
       (SELECT count(*) FROM r, pg_attribute x, aclexplode(x.attacl) a WHERE x.attacl IS NOT NULL AND a.grantee = r.oid) AS column_acl,
       (SELECT count(*) FROM r, pg_auth_members m WHERE m.member = r.oid) AS memberships
\gset
SELECT CASE WHEN :role_present = 0 THEN 'before'
            WHEN (:'dangerous')::boolean OR :other_writable > 0 OR :extra_relation_acl > 0 OR :column_acl > 0 OR :memberships > 0 OR (:'table_privs' !~ '^(INSERT|SELECT|INSERT,SELECT)?$') OR (:'seq_privs' NOT IN ('', 'USAGE')) THEN 'unexpected'
            WHEN (:'can_login')::boolean AND :db_connect = 1 AND :schema_usage = 1 AND :'table_privs' = 'INSERT,SELECT' AND :'seq_privs' = 'USAGE' THEN 'applied'
            ELSE 'partial' END AS state
\gset
\echo state=:state  role_present=:role_present  can_login=:can_login  dangerous=:dangerous  db_connect=:db_connect  schema_usage=:schema_usage  table_privs=:table_privs  seq_privs=:seq_privs  other_writable_tables=:other_writable  extra_relation_privileges=:extra_relation_acl  column_privileges=:column_acl  memberships=:memberships
\if :{?expect}
SELECT (:'state' = (CASE WHEN :'expect' = 'rolled_back' THEN 'before' ELSE :'expect' END)) AS state_matches_expectation \gset
\if :state_matches_expectation
\echo STATE OK: :expect
\else
\echo STATE MISMATCH: expected :expect, found :state
\endif
\endif
\if :{?embedded}
\else
ROLLBACK;
\endif
