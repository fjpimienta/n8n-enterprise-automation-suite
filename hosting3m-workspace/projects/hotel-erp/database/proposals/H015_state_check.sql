-- H015_state_check.sql: READ ONLY. Booleans, counts and sums per company; no personal data.
--   before: nothing of H015 exists   applied: everything exists and both models are enabled   disabled: rolled back   unexpected: anything else
-- Usage: psql -X -v ON_ERROR_STOP=1 -v company=1 [-v expect=before|applied|disabled] -f H015_state_check.sql   (a mismatch with expect ends with an error)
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
SELECT set_config('h015.company', :'company', true) AS company;
\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;
\echo === PREREQUISITES (H010, H013, H014)
SELECT to_regclass('public.hotel_booking_payments') IS NOT NULL AS h010_payments, to_regclass('public.hotel_cash_movements') IS NOT NULL AS h010_movements,
       to_regprocedure('public.hotel_audit_row()') IS NOT NULL AS h013_audit_fn, to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NOT NULL AS h013_set_actor,
       to_regprocedure('public.hotel_period_guard()') IS NOT NULL AS h014_guard_fn;
\echo === OBJECTS
SELECT to_regclass('public.hotel_cash_tracking') IS NOT NULL AS tracking_table,
       to_regclass('public.hotel_payment_method_corrections') IS NOT NULL AS corrections_table,
       to_regclass('public.vw_booking_payments_effective') IS NOT NULL AS effective_view,
       to_regclass('public.hotel_cash_movements_one_opening_idx') IS NOT NULL AS one_opening_index,
       EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public.hotel_booking_payments') AND conname = 'hotel_booking_payments_id_id_company_key') AS payments_unique,
       (SELECT count(*) FROM pg_attribute WHERE attrelid = to_regclass('public.hotel_booking_payments') AND attname IN ('card_surcharge', 'fee') AND NOT attisdropped) AS informational_columns,
       (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h015_opening_guard', 'trg_hotel_h015_tracking_lock', 'trg_hotel_h015_corr_before', 'trg_hotel_h015_period_guard')) AS guard_triggers,
       (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h015_audit', 'trg_hotel_h015_immutable', 'trg_hotel_h015_no_truncate')) AS evidence_triggers,
       (SELECT count(*) FROM public.crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections')) AS models,
       (SELECT count(*) FROM public.crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections') AND allowed_ops <> '{}'::text[]) AS models_enabled;
\echo === DATA FOR THE COMPANY (skipped when the tables do not exist)
SELECT (to_regclass('public.hotel_cash_tracking') IS NOT NULL AND to_regclass('public.hotel_payment_method_corrections') IS NOT NULL) AS has_tabs \gset
\if :has_tabs
SELECT (SELECT start_date FROM public.hotel_cash_tracking WHERE id_company = current_setting('h015.company')::integer) AS tracking_start,
       (SELECT count(*) FROM public.hotel_cash_movements WHERE id_company = current_setting('h015.company')::integer AND type = 'OPENING') AS openings,
       (SELECT coalesce(sum(amount), 0) FROM public.hotel_cash_movements WHERE id_company = current_setting('h015.company')::integer AND type = 'OPENING') AS openings_sum,
       (SELECT count(*) FROM public.hotel_payment_method_corrections WHERE id_company = current_setting('h015.company')::integer) AS corrections,
       (SELECT count(*) FROM public.hotel_booking_payments WHERE id_company = current_setting('h015.company')::integer AND (card_surcharge IS NOT NULL OR fee IS NOT NULL)) AS payments_with_card_info,
       (SELECT count(*) FROM public.vw_booking_payment_drift WHERE id_company = current_setting('h015.company')::integer) AS drift_rows;
\endif
\echo === VERDICT
SELECT CASE
  WHEN to_regclass('public.hotel_cash_tracking') IS NULL AND to_regclass('public.hotel_payment_method_corrections') IS NULL AND to_regclass('public.vw_booking_payments_effective') IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections'))
       AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h015_%') THEN 'before'
  WHEN to_regclass('public.hotel_cash_tracking') IS NOT NULL AND to_regclass('public.hotel_payment_method_corrections') IS NOT NULL AND to_regclass('public.vw_booking_payments_effective') IS NOT NULL
       AND to_regclass('public.hotel_cash_movements_one_opening_idx') IS NOT NULL
       AND (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h015_%') = 7
       AND (SELECT count(*) FROM public.crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections') AND allowed_ops <> '{}'::text[]) = 2 THEN 'applied'
  WHEN to_regclass('public.hotel_cash_tracking') IS NOT NULL AND to_regclass('public.hotel_payment_method_corrections') IS NOT NULL
       AND (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h015_opening_guard', 'trg_hotel_h015_tracking_lock', 'trg_hotel_h015_corr_before', 'trg_hotel_h015_period_guard')) = 0
       AND NOT EXISTS (SELECT 1 FROM public.crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections') AND allowed_ops <> '{}'::text[]) THEN 'disabled'
  ELSE 'unexpected' END AS state \gset
SELECT :'state' AS state;
ROLLBACK;
SELECT (:'expect' <> '' AND :'expect' <> :'state') AS mismatch \gset
\if :mismatch
\echo '*** H015 STATE MISMATCH: expected differs from the state above ***'
SELECT 1/0 AS force_nonzero_exit;
\endif
