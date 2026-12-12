-- H014_state_check.sql: READ ONLY. Booleans, counts and the effective closed-through date per company; no personal data.
--   before: nothing of H014 exists   applied: table, functions, three guard triggers and the enabled model exist   disabled: rolled back   unexpected: anything else
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v expect=before|applied|disabled] -f H014_state_check.sql   (a mismatch with expect ends with an error)
\set ON_ERROR_STOP on
\if :{?expect}
\else
\set expect ''
\endif
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;
\echo === OBJECTS
SELECT to_regclass('public.hotel_period_closes') IS NOT NULL AS history_table,
       to_regprocedure('public.hotel_closed_through(integer)') IS NOT NULL AS closed_through_fn,
       to_regprocedure('public.hotel_period_guard()') IS NOT NULL AS guard_fn,
       to_regprocedure('public.hotel_period_close_row()') IS NOT NULL AS close_row_fn,
       (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_hotel_period_guard' AND NOT tgisinternal) AS guard_triggers,
       (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_hotel_period_close_before', 'trg_hotel_period_close_after', 'trg_hotel_period_closes_immutable', 'trg_hotel_period_closes_no_truncate') AND NOT tgisinternal) AS history_triggers,
       (SELECT count(*) FROM public.crud_models WHERE model_name = 'hotel_period_closes') AS models,
       (SELECT count(*) FROM public.crud_models WHERE model_name = 'hotel_period_closes' AND allowed_ops <> '{}'::text[]) AS models_enabled;
\echo === GUARDED COLUMNS (type, accepts NULL, rows with a NULL date: those rows can not be changed once a period is closed)
SELECT v.t AS table_name, v.c AS date_column, to_regclass('public.' || v.t) IS NOT NULL AS table_exists,
       (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = to_regclass('public.' || v.t) AND a.attname = v.c AND NOT a.attisdropped) AS column_type,
       (SELECT NOT a.attnotnull FROM pg_attribute a WHERE a.attrelid = to_regclass('public.' || v.t) AND a.attname = v.c AND NOT a.attisdropped) AS accepts_null,
       CASE WHEN to_regclass('public.' || v.t) IS NULL THEN NULL
            ELSE (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I where %I is null', v.t, v.c), false, true, '')))[1]::text::bigint END AS rows_with_null_date
  FROM (VALUES ('hotel_booking_payments', 'paid_at'), ('hotel_cash_movements', 'movement_date'), ('hotel_expenses', 'expense_date')) v(t, c);
\echo === PREREQUISITES (H013 applied?)
SELECT to_regclass('public.hotel_audit_log') IS NOT NULL AS audit_log_table,
       to_regprocedure('public.hotel_audit_event(integer,text,text,text,jsonb,jsonb)') IS NOT NULL AS audit_event_fn,
       to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NOT NULL AS set_actor_fn;
\echo === EFFECTIVE STATE PER COMPANY (skipped when the table does not exist)
SELECT to_regclass('public.hotel_period_closes') IS NOT NULL AS has_tab \gset
\if :has_tab
SELECT id_company, count(*) AS history_rows, count(*) FILTER (WHERE action = 'REOPEN') AS reopens,
       (SELECT c2.closed_through FROM public.hotel_period_closes c2 WHERE c2.id_company = c.id_company ORDER BY c2.id DESC LIMIT 1) AS closed_through_now
  FROM public.hotel_period_closes c GROUP BY id_company ORDER BY id_company;
\endif
\echo === VERDICT
SELECT CASE
  WHEN to_regclass('public.hotel_period_closes') IS NULL AND to_regprocedure('public.hotel_period_guard()') IS NULL
       AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_hotel_period_guard' AND NOT tgisinternal)
       AND NOT EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_period_closes') THEN 'before'
  WHEN to_regclass('public.hotel_period_closes') IS NOT NULL AND to_regprocedure('public.hotel_period_guard()') IS NOT NULL
       AND to_regprocedure('public.hotel_period_close_row()') IS NOT NULL AND to_regprocedure('public.hotel_closed_through(integer)') IS NOT NULL
       AND (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_hotel_period_guard' AND NOT tgisinternal) = 3
       AND (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_hotel_period_close_before', 'trg_hotel_period_close_after', 'trg_hotel_period_closes_immutable', 'trg_hotel_period_closes_no_truncate') AND NOT tgisinternal) = 4
       AND EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_period_closes' AND allowed_ops <> '{}'::text[]) THEN 'applied'
  WHEN to_regclass('public.hotel_period_closes') IS NOT NULL
       AND (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_hotel_period_guard' AND NOT tgisinternal) = 0
       AND NOT EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_period_closes' AND allowed_ops <> '{}'::text[]) THEN 'disabled'
  ELSE 'unexpected' END AS state \gset
SELECT :'state' AS state;
ROLLBACK;
SELECT (:'expect' <> '' AND :'expect' <> :'state') AS mismatch \gset
\if :mismatch
\echo '*** H014 STATE MISMATCH: expected differs from the state above ***'
SELECT 1/0 AS force_nonzero_exit;
\endif
