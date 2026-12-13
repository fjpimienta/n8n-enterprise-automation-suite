-- H016_state_check.sql: READ ONLY. Booleans and counts per company; no personal data.
--   before: nothing of H016 exists   applied: everything exists and the model is enabled   disabled: rolled back   unexpected: anything else
-- Usage: psql -X -v ON_ERROR_STOP=1 -v company=1 [-v expect=before|applied|disabled] -f H016_state_check.sql   (a mismatch with expect ends with an error)
\set ON_ERROR_STOP on
\if :{?expect}
\else
\set expect ''
\endif
\if :{?company}
\else
\set company 0
\endif
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SELECT set_config('h016.company', :'company', true) AS company;
\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;
\echo === PREREQUISITES (H013, H014)
SELECT to_regclass('public.hotel_expenses') IS NOT NULL AS expenses_table,
       to_regprocedure('public.hotel_audit_row()') IS NOT NULL AS h013_audit_fn, to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NOT NULL AS h013_set_actor,
       to_regprocedure('public.hotel_period_guard()') IS NOT NULL AS h014_guard_fn;
\echo === OBJECTS
SELECT to_regclass('public.hotel_expense_method_corrections') IS NOT NULL AS corrections_table,
       to_regclass('public.vw_expenses_effective') IS NOT NULL AS effective_view,
       EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = to_regclass('public.hotel_expenses') AND i.indisunique AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnatts = 2
                 AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text) FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)) = ARRAY['id', 'id_company']) AS expenses_unique_id_company,
       (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h016_method_guard', 'trg_hotel_h016_corr_before', 'trg_hotel_h016_period_guard')) AS guard_triggers,
       (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h016_audit', 'trg_hotel_h016_immutable', 'trg_hotel_h016_no_truncate')) AS evidence_triggers,
       (SELECT count(*) FROM public.crud_models WHERE model_name = 'hotel_expense_method_corrections') AS models,
       (SELECT count(*) FROM public.crud_models WHERE model_name = 'hotel_expense_method_corrections' AND allowed_ops <> '{}'::text[]) AS models_enabled;
\echo === LIVE crud_models ROW OF hotel_expenses (NOT versioned in the repo: CONFIRM IT BEFORE APPLYING H016)
\echo Expected (owner report, 2026-12-13): ops SELECT/INSERT/UPDATE/DELETE/GETONE/GETALL; select ADMIN,EDITOR; insert ADMIN,EDITOR; update ADMIN; delete ADMIN; default_filter status != 'DELETED'; sp_requires_tenant true.
SELECT count(*) AS hotel_expenses_model_rows, string_agg(allowed_ops::text, ' | ') AS allowed_ops, string_agg(allowed_roles_select, ' | ') AS roles_select, string_agg(allowed_roles_insert, ' | ') AS roles_insert,
       string_agg(allowed_roles_update, ' | ') AS roles_update, string_agg(allowed_roles_delete, ' | ') AS roles_delete, string_agg(to_jsonb(m) ->> 'default_filter', ' | ') AS default_filter,
       string_agg(sp_requires_tenant::text, ' | ') AS sp_requires_tenant
  FROM public.crud_models m WHERE model_name = 'hotel_expenses';
\echo === DATA FOR THE COMPANY (skipped when the table does not exist)
SELECT (to_regclass('public.hotel_expense_method_corrections') IS NOT NULL) AS has_tab \gset
\if :has_tab
SELECT (SELECT count(*) FROM public.hotel_expense_method_corrections WHERE id_company = current_setting('h016.company')::integer) AS corrections,
       (SELECT count(DISTINCT expense_id) FROM public.hotel_expense_method_corrections WHERE id_company = current_setting('h016.company')::integer) AS corrected_expenses,
       (SELECT count(*) FROM public.hotel_expenses WHERE id_company = current_setting('h016.company')::integer) AS expenses,
       (SELECT count(*) FROM public.hotel_expenses WHERE id_company = current_setting('h016.company')::integer AND payment_method IS NULL) AS expenses_without_method;
\endif
\echo === VERDICT
SELECT CASE
  WHEN to_regclass('public.hotel_expense_method_corrections') IS NULL AND to_regclass('public.vw_expenses_effective') IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_expense_method_corrections')
       AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h016_%') THEN 'before'
  WHEN to_regclass('public.hotel_expense_method_corrections') IS NOT NULL AND to_regclass('public.vw_expenses_effective') IS NOT NULL
       AND (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h016_%') = 6
       AND (SELECT count(*) FROM public.crud_models WHERE model_name = 'hotel_expense_method_corrections' AND allowed_ops <> '{}'::text[]) = 1 THEN 'applied'
  WHEN to_regclass('public.hotel_expense_method_corrections') IS NOT NULL
       AND (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h016_method_guard', 'trg_hotel_h016_corr_before', 'trg_hotel_h016_period_guard')) = 0
       AND NOT EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_expense_method_corrections' AND allowed_ops <> '{}'::text[]) THEN 'disabled'
  ELSE 'unexpected' END AS state \gset
SELECT :'state' AS state;
ROLLBACK;
SELECT (:'expect' <> '' AND :'expect' <> :'state') AS mismatch \gset
\if :mismatch
\echo '*** H016 STATE MISMATCH: expected differs from the state above ***'
SELECT 1/0 AS force_nonzero_exit;
\endif
