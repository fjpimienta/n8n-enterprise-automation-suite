-- H018_state_check.sql: READ ONLY. Booleans and counts; no amounts and no personal data.
--   before: nothing of H018 exists   applied: everything exists and the gateway accepts corrections   disabled: rolled back   unexpected: anything else
-- Usage: psql -X -v ON_ERROR_STOP=1 -v company=1 [-v expect=before|applied|disabled] -f H018_state_check.sql   (a mismatch with expect ends with an error)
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
SELECT set_config('h018.company', :'company', true) AS company;
\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;
\echo === PREREQUISITES (H010, H013, H014, H015)
SELECT to_regclass('public.hotel_booking_payments') IS NOT NULL AS h010_payments, to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NOT NULL AS h013_set_actor,
       (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O' AND tgname = 'trg_hotel_audit'
           AND tgrelid IN (to_regclass('public.hotel_booking_payments'), to_regclass('public.hotel_bookings'))) = 2 AS both_audited,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_hotel_period_guard' AND tgenabled = 'O' AND tgrelid = to_regclass('public.hotel_booking_payments')) AS h014_guard,
       to_regclass('public.vw_booking_payments_effective') IS NOT NULL AS h015_view;
\echo === OBJECTS
SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hotel_booking_payments' AND column_name IN ('reason', 'corrected_total')) AS columns,
       (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O' AND tgname LIKE 'trg_hotel_h018_%') AS triggers,
       (SELECT count(*) FROM public.crud_models WHERE model_name = 'hotel_booking_payments' AND allowed_fields @> '["reason", "corrected_total"]'::jsonb) AS model_enabled;
\echo === DATA FOR THE COMPANY (skipped when the columns do not exist)
SELECT count(*) = 2 AS has_cols FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hotel_booking_payments' AND column_name IN ('reason', 'corrected_total') \gset
\if :has_cols
SELECT count(*) AS corrections, max(created_at) AT TIME ZONE 'America/Mexico_City' AS last_correction_cdmx
  FROM public.hotel_booking_payments WHERE id_company = current_setting('h018.company')::integer AND corrected_total IS NOT NULL;
\endif
\echo === VERDICT
SELECT CASE
  WHEN q.cols = 0 AND q.fns = 0 AND q.trg = 0 AND q.enabled = 0 THEN 'before'
  WHEN q.cols = 2 AND q.fns = 2 AND q.trg = 2 AND q.enabled = 1 THEN 'applied'
  WHEN q.cols = 2 AND q.fns = 2 AND q.trg = 2 AND q.enabled = 0 THEN 'disabled'
  ELSE 'unexpected' END AS state
  FROM (SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hotel_booking_payments' AND column_name IN ('reason', 'corrected_total')) AS cols,
               (to_regprocedure('public.hotel_h018_correction_before()') IS NOT NULL)::int + (to_regprocedure('public.hotel_h018_correction_after()') IS NOT NULL)::int AS fns,
               (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O' AND tgname LIKE 'trg_hotel_h018_%') AS trg,
               (SELECT count(*) FROM public.crud_models WHERE model_name = 'hotel_booking_payments' AND allowed_fields @> '["reason", "corrected_total"]'::jsonb) AS enabled) q \gset
SELECT :'state' AS state;
ROLLBACK;
SELECT (:'expect' <> '' AND :'expect' <> :'state') AS mismatch \gset
\if :mismatch
\echo '*** H018 STATE MISMATCH: expected differs from the state above ***'
SELECT 1/0 AS force_nonzero_exit;
\endif
