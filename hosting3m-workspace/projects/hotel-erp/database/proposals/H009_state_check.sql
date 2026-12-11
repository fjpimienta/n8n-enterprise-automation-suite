-- H009_state_check.sql: READ ONLY (BEGIN READ ONLY ... ROLLBACK). Aggregates only: booleans, counts and hashes; no row values, no e-mail, no name.
-- Reports the delete rule of the two foreign keys of public.user_companies, (email) -> users(email) and (id_company) -> companys(id_company):
--   before      both keys are ON DELETE CASCADE, ON UPDATE NO ACTION, MATCH SIMPLE, not deferrable, validated (rolled_back is the same state)
--   applied     both keys are ON DELETE RESTRICT, with the same other properties and validated
--   unexpected  any other combination: a different number of keys, a mixed state, another rule, another shape, a key that is not validated
-- It also prints the number of memberships (total and active), the orphans in both directions (both must be 0), the non internal triggers on the three tables (must be 0),
-- whether the backup table of H009 exists and holds 2 rows, and an aggregate md5 over every row of user_companies, users and companys: it must be identical in every state.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v expect=before|applied|rolled_back] -f H009_state_check.sql
\set ON_ERROR_STOP on
\if :{?expect}
\else
\set expect ''
\endif
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SELECT set_config('h009.expect', :'expect', true) AS expect;

\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;

\echo === THE TWO FOREIGN KEYS (aggregates)
WITH k AS (
    SELECT c.conname, c.confdeltype, c.confupdtype, c.confmatchtype, c.condeferrable, c.condeferred, c.convalidated, cardinality(c.conkey) AS ncols,
           CASE WHEN c.confrelid = 'public.users'::regclass AND ca.attname = 'email' AND pa.attname = 'email' THEN 'user'
                WHEN c.confrelid = 'public.companys'::regclass AND ca.attname = 'id_company' AND pa.attname = 'id_company' THEN 'company'
                ELSE 'other' END AS fk_role
      FROM pg_constraint c
      LEFT JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = c.conkey[1]
      LEFT JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
     WHERE c.conrelid = 'public.user_companies'::regclass AND c.contype = 'f'),
shape AS (SELECT count(*) AS total,
                 count(*) FILTER (WHERE ncols = 1 AND fk_role IN ('user', 'company') AND confupdtype = 'a' AND confmatchtype = 's' AND NOT condeferrable AND NOT condeferred AND convalidated) AS shape_ok,
                 count(DISTINCT fk_role) FILTER (WHERE fk_role IN ('user', 'company')) AS roles,
                 count(*) FILTER (WHERE confdeltype = 'c') AS n_cascade,
                 count(*) FILTER (WHERE confdeltype = 'r') AS n_restrict
            FROM k),
trg AS (SELECT count(*) AS n FROM pg_trigger WHERE tgrelid = ANY (ARRAY['public.user_companies', 'public.users', 'public.companys']::regclass[]) AND NOT tgisinternal),
cnt AS (SELECT count(*) AS memberships, count(*) FILTER (WHERE is_active) AS active_memberships,
               count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.email = uc.email)) AS orphan_users,
               count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.companys c WHERE c.id_company = uc.id_company)) AS orphan_companies
          FROM public.user_companies uc),
bk AS (SELECT CASE WHEN to_regclass('public.h009_user_companies_fk_backup') IS NULL THEN -1
                   ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.h009_user_companies_fk_backup', false, true, '')))[1]::text::int END AS rows)
SELECT CASE WHEN shape.total = 2 AND shape.shape_ok = 2 AND shape.roles = 2 AND shape.n_cascade = 2 THEN 'before'
            WHEN shape.total = 2 AND shape.shape_ok = 2 AND shape.roles = 2 AND shape.n_restrict = 2 THEN 'applied'
            ELSE 'unexpected' END AS state,
       shape.total AS foreign_keys, shape.n_cascade, shape.n_restrict, trg.n AS triggers_on_the_three_tables,
       cnt.memberships, cnt.active_memberships, cnt.orphan_users, cnt.orphan_companies, bk.rows AS backup_rows
  FROM shape, trg, cnt, bk
\gset
\echo state=:state  foreign_keys=:foreign_keys  on_delete_cascade=:n_cascade  on_delete_restrict=:n_restrict  triggers=:triggers_on_the_three_tables
\echo counts: memberships=:memberships  active=:active_memberships  orphan_users=:orphan_users  orphan_companies=:orphan_companies   (both orphan counts must be 0)  backup_rows=:backup_rows (-1 = the backup table does not exist)

\echo === FINGERPRINT OF THE DATA (must be identical at every step; save it with the other outputs)
SELECT 'user_companies' AS tbl, count(*) AS row_count, md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) AS md5 FROM public.user_companies x
UNION ALL
SELECT 'users', count(*), md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM public.users x
UNION ALL
SELECT 'companys', count(*), md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM public.companys x;

\echo === ASSERTION
SELECT set_config('h009.state', :'state', true) AS state_recorded \gset
DO $$
DECLARE
    v_expect text := current_setting('h009.expect');
    v_state  text := current_setting('h009.state');
BEGIN
    IF v_expect = '' THEN
        RAISE NOTICE 'H009 state check: state=% (no expectation was given)', v_state;
    ELSIF v_expect NOT IN ('before', 'applied', 'rolled_back') THEN
        RAISE EXCEPTION 'expect must be before, applied or rolled_back (got %)', v_expect;
    ELSIF v_state <> (CASE WHEN v_expect = 'rolled_back' THEN 'before' ELSE v_expect END) THEN
        RAISE EXCEPTION 'FAIL: expected %, found %', v_expect, v_state;
    ELSE
        RAISE NOTICE 'H009 state check OK (expect=%)', v_expect;
    END IF;
END $$;

ROLLBACK;
