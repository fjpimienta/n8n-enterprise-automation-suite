-- 121_state_check.sql — READ-ONLY state assertions for migration 121 and its rollback.
--   psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 121_state_check.sql
-- The FINGERPRINT lines cover what 121 must never touch (every other crud_models row, companies, memberships):
-- they must be identical before, after apply and after rollback. The seed and the import change companys /
-- user_companies on purpose, so take the "before" fingerprints right before 121 and compare them right after it.
\set ON_ERROR_STOP on
\if :{?embedded}
\else
BEGIN READ ONLY;
\endif
SELECT set_config('t121.expect', :'expect', true) AS expect;

\echo === FINGERPRINTS (must not change across 121 apply / rollback / re-apply)
SELECT 'other_crud_models' AS fingerprint,
       md5(coalesce(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name), '')) AS md5
  FROM crud_models c WHERE coalesce(c.hooks->>'registered_by', '') <> '121_sitdes_production.sql'
UNION ALL
SELECT 'companys_data', md5(coalesce(string_agg(concat_ws('|', id_company::text, company_name, industry, is_active::text, metadata::text),
                                                '#' ORDER BY id_company), ''))
  FROM companys
UNION ALL
SELECT 'user_companies_data', md5(coalesce(string_agg(concat_ws('|', email, id_company::text, role, is_active::text),
                                                      '#' ORDER BY email, id_company), ''))
  FROM user_companies;

\echo === ASSERTIONS
DO $$
DECLARE
    v_expect  text := current_setting('t121.expect');
    v_tables  integer;
    v_views   integer;
    v_models  integer;
    v_enabled integer;
BEGIN
    IF v_expect NOT IN ('before', 'applied', 'rolled_back') THEN
        RAISE EXCEPTION 'expect must be before, applied or rolled_back';
    END IF;
    SELECT count(*) INTO v_tables FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name LIKE 'sitdes\_%' AND table_type = 'BASE TABLE';
    SELECT count(*) INTO v_views FROM information_schema.views
     WHERE table_schema = 'public' AND table_name LIKE 'vw\_sitdes\_%';
    SELECT count(*), count(*) FILTER (WHERE allowed_ops <> '{}')
      INTO v_models, v_enabled
      FROM crud_models WHERE hooks->>'registered_by' = '121_sitdes_production.sql';

    RAISE NOTICE 'tables %, views %, models %, enabled models %', v_tables, v_views, v_models, v_enabled;
    IF v_expect = 'before' AND (v_tables <> 0 OR v_views <> 0 OR v_models <> 0
                               OR EXISTS (SELECT 1 FROM crud_models WHERE model_name LIKE 'sitdes\_%')) THEN
        RAISE EXCEPTION 'STATE FAIL: expected no SITDES objects (before).';
    ELSIF v_expect = 'applied' AND (v_tables <> 18 OR v_views <> 8 OR v_models <> 27 OR v_enabled <> 27) THEN
        RAISE EXCEPTION 'STATE FAIL: expected 18 tables, 8 views, 27 enabled models (applied).';
    ELSIF v_expect = 'rolled_back' AND (v_tables <> 18 OR v_views <> 8 OR v_models <> 27 OR v_enabled <> 0) THEN
        RAISE EXCEPTION 'STATE FAIL: expected 18 tables, 8 views, 27 disabled models (rolled_back).';
    END IF;
    IF v_expect <> 'before' AND EXISTS (
           SELECT 1 FROM crud_models WHERE hooks->>'registered_by' = '121_sitdes_production.sql'
              AND (NOT allowed_fields ? 'id_company' OR allowed_fields ? 'id' OR is_global
                   OR allowed_roles_delete <> 'NONE')) THEN
        RAISE EXCEPTION 'STATE FAIL: a SITDES model lacks id_company, exposes id, is global or deletable.';
    END IF;
    RAISE NOTICE 'STATE OK: %', v_expect;
END $$;
\if :{?embedded}
\else
ROLLBACK;
\endif
