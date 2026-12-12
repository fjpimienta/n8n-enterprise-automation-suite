-- H010_state_check.sql: READ ONLY (BEGIN READ ONLY ... ROLLBACK). Aggregates only: booleans, counts and sums; no personal data.
-- Reports the state of the phase 2 cash ledger (H010 tables/view/models, H011 backfill, H012 derived entries) for ONE company:
--   before    nothing of H010 exists        applied   H010 objects and both models exist      unexpected   a partial or odd state
-- Usage: psql -X -v ON_ERROR_STOP=1 -v company=1 [-v expect=before|applied] -f H010_state_check.sql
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
SELECT set_config('h010.expect', :'expect', true) AS expect, set_config('h010.company', :'company', true) AS company;

\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;

\echo === OBJECTS (true = exists)
SELECT to_regclass('public.hotel_booking_payments') IS NOT NULL AS payments_table,
       to_regclass('public.hotel_cash_movements') IS NOT NULL AS movements_table,
       to_regclass('public.vw_booking_payment_drift') IS NOT NULL AS drift_view,
       EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.hotel_bookings'::regclass AND conname = 'hotel_bookings_id_id_company_key' AND contype = 'u') AS bookings_unique,
       (SELECT count(*) FROM public.crud_models WHERE model_name IN ('hotel_booking_payments', 'hotel_cash_movements')) AS models,
       (SELECT count(*) FROM public.crud_models WHERE model_name IN ('hotel_booking_payments', 'hotel_cash_movements') AND allowed_ops <> '{}'::text[]) AS models_enabled;

\echo === DATA FOR THE COMPANY (counts and sums only; skipped when H010 is not applied)
SELECT (to_regclass('public.hotel_booking_payments') IS NOT NULL AND to_regclass('public.hotel_cash_movements') IS NOT NULL AND to_regclass('public.vw_booking_payment_drift') IS NOT NULL) AS h010_objects \gset
\if :h010_objects
SELECT (SELECT count(*) FROM public.hotel_booking_payments WHERE id_company = current_setting('h010.company')::integer) AS payments,
       (SELECT count(*) FROM public.hotel_booking_payments WHERE id_company = current_setting('h010.company')::integer AND date_source LIKE 'APPROXIMATED%') AS approximated,
       (SELECT coalesce(sum(amount), 0) FROM public.hotel_booking_payments WHERE id_company = current_setting('h010.company')::integer) AS payments_sum,
       (SELECT count(*) FROM public.vw_booking_payment_drift WHERE id_company = current_setting('h010.company')::integer) AS drift_rows,
       (SELECT count(*) FROM public.hotel_cash_movements WHERE id_company = current_setting('h010.company')::integer) AS ledger_rows,
       (SELECT count(*) FROM public.hotel_cash_movements WHERE id_company = current_setting('h010.company')::integer AND derived) AS derived_rows;
\else
\echo 'H010 objects are not (all) present: no data section'
\endif

\echo === VERDICT
WITH s AS (
    SELECT (to_regclass('public.hotel_booking_payments') IS NOT NULL)::int + (to_regclass('public.hotel_cash_movements') IS NOT NULL)::int + (to_regclass('public.vw_booking_payment_drift') IS NOT NULL)::int
           + (SELECT count(*)::int FROM public.crud_models WHERE model_name IN ('hotel_booking_payments', 'hotel_cash_movements')) AS present)
SELECT CASE WHEN present = 0 THEN 'before' WHEN present = 5 THEN 'applied' ELSE 'unexpected' END AS state,
       CASE WHEN current_setting('h010.expect') = '' THEN 'no expectation given'
            WHEN current_setting('h010.expect') = CASE WHEN present = 0 THEN 'before' WHEN present = 5 THEN 'applied' ELSE 'unexpected' END THEN 'MATCHES the expectation'
            ELSE 'DOES NOT MATCH the expectation' END AS check
  FROM s;
ROLLBACK;
