-- H017_state_check.sql: READ ONLY. Booleans and counts; no amounts and no personal data.
--   before: nothing of H017 exists   applied: everything exists and both models are enabled   disabled: rolled back   unexpected: anything else
-- Usage: psql -X -v ON_ERROR_STOP=1 -v company=1 [-v expect=before|applied|disabled] -f H017_state_check.sql   (a mismatch with expect ends with an error)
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
SELECT set_config('h017.company', :'company', true) AS company;
\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;
\echo === PREREQUISITES (H010, H013, H015, H016)
SELECT to_regclass('public.hotel_booking_payments') IS NOT NULL AS h010_payments, to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NOT NULL AS h013_set_actor,
       to_regclass('public.vw_booking_payments_effective') IS NOT NULL AS h015_view, to_regclass('public.vw_expenses_effective') IS NOT NULL AS h016_view,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.hotel_bookings') AND tgname = 'trg_hotel_audit' AND tgenabled = 'O') AS bookings_audited;
\echo === OBJECTS
SELECT to_regclass('public.hotel_shift_cuts') IS NOT NULL AS cuts_table, to_regclass('public.vw_hotel_shift_open') IS NOT NULL AS open_view,
       to_regprocedure('public.hotel_shift_state(integer)') IS NOT NULL AS state_function,
       (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h017_%') AS triggers,
       (SELECT count(*) FROM public.crud_models WHERE model_name IN ('hotel_shift_cuts', 'hotel_shift_open')) AS models,
       (SELECT count(*) FROM public.crud_models WHERE model_name IN ('hotel_shift_cuts', 'hotel_shift_open') AND allowed_ops <> '{}'::text[]) AS models_enabled;
\echo === DATA FOR THE COMPANY (skipped when the table does not exist)
SELECT (to_regclass('public.hotel_shift_cuts') IS NOT NULL) AS has_tab \gset
\if :has_tab
SELECT count(*) AS cuts, count(*) FILTER (WHERE difference <> 0) AS cuts_with_difference, max(created_at) AT TIME ZONE 'America/Mexico_City' AS last_cut_cdmx
  FROM public.hotel_shift_cuts WHERE id_company = current_setting('h017.company')::integer;
\endif
\echo === VERDICT
SELECT CASE
  WHEN q.tab IS NULL AND q.vw IS NULL AND q.fn IS NULL AND q.trg = 0 AND q.models = 0 THEN 'before'
  WHEN q.tab IS NOT NULL AND q.vw IS NOT NULL AND q.fn IS NOT NULL AND q.trg = 4 AND q.models = 2 AND q.enabled = 2 THEN 'applied'
  WHEN q.tab IS NOT NULL AND q.vw IS NOT NULL AND q.fn IS NOT NULL AND q.trg = 4 AND q.models = 2 AND q.enabled = 0 THEN 'disabled'
  ELSE 'unexpected' END AS state
  FROM (SELECT to_regclass('public.hotel_shift_cuts') AS tab, to_regclass('public.vw_hotel_shift_open') AS vw, to_regprocedure('public.hotel_shift_state(integer)') AS fn,
               (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h017_%') AS trg,
               (SELECT count(*) FROM public.crud_models WHERE model_name IN ('hotel_shift_cuts', 'hotel_shift_open')) AS models,
               (SELECT count(*) FROM public.crud_models WHERE model_name IN ('hotel_shift_cuts', 'hotel_shift_open') AND allowed_ops <> '{}'::text[]) AS enabled) q \gset
SELECT :'state' AS state;
ROLLBACK;
SELECT (:'expect' <> '' AND :'expect' <> :'state') AS mismatch \gset
\if :mismatch
\echo '*** H017 STATE MISMATCH: expected differs from the state above ***'
SELECT 1/0 AS force_nonzero_exit;
\endif
