-- H013_state_check.sql: READ ONLY (BEGIN READ ONLY ... ROLLBACK). Booleans, counts and per-company counts of audit entries; no row content.
--   before   nothing of H013 exists     applied   table, functions, four triggers and the model (enabled) exist     disabled   rolled back (triggers gone or model off)
--   unexpected  any other state
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v expect=before|applied] -f H013_state_check.sql
\set ON_ERROR_STOP on
\if :{?expect}
\else
\set expect ''
\endif
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SELECT set_config('h013.expect', :'expect', true) AS expect;
\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;
\echo === OBJECTS
SELECT to_regclass('public.hotel_audit_log') IS NOT NULL AS log_table,
       to_regprocedure('public.hotel_audit_row()') IS NOT NULL AS row_fn,
       to_regprocedure('public.hotel_audit_event(integer,text,text,text,jsonb,jsonb)') IS NOT NULL AS event_fn,
       to_regprocedure('public.hotel_audit_immutable()') IS NOT NULL AS immutable_fn,
       to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NOT NULL AS set_actor_fn,
       (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_hotel_audit' AND NOT tgisinternal) AS audit_triggers,
       (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_hotel_audit_log_immutable', 'trg_hotel_audit_log_no_truncate') AND NOT tgisinternal) AS immutability_triggers,
       (SELECT count(*) FROM public.crud_models WHERE model_name = 'hotel_audit_log') AS models,
       (SELECT count(*) FROM public.crud_models WHERE model_name = 'hotel_audit_log' AND allowed_ops <> '{}'::text[]) AS models_enabled;
\echo === ENTRIES PER COMPANY (skipped when the table does not exist)
SELECT to_regclass('public.hotel_audit_log') IS NOT NULL AS has_log \gset
\if :has_log
SELECT id_company, count(*) AS entries, count(*) FILTER (WHERE actor_source = 'DB') AS from_direct_db, min(occurred_at) AS first_entry, max(occurred_at) AS last_entry
  FROM public.hotel_audit_log GROUP BY id_company ORDER BY id_company;
\endif
\echo === VERDICT
SELECT CASE
  WHEN to_regclass('public.hotel_audit_log') IS NULL AND to_regprocedure('public.hotel_audit_row()') IS NULL
       AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_hotel_audit' AND NOT tgisinternal)
       AND NOT EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_audit_log') THEN 'before'
  WHEN to_regclass('public.hotel_audit_log') IS NOT NULL AND to_regprocedure('public.hotel_audit_row()') IS NOT NULL AND to_regprocedure('public.hotel_audit_event(integer,text,text,text,jsonb,jsonb)') IS NOT NULL
       AND to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NOT NULL
       AND (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_hotel_audit' AND NOT tgisinternal) = 4
       AND (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_hotel_audit_log_immutable', 'trg_hotel_audit_log_no_truncate') AND NOT tgisinternal) = 2
       AND EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_audit_log' AND allowed_ops <> '{}'::text[]) THEN 'applied'
  WHEN to_regclass('public.hotel_audit_log') IS NOT NULL
       AND (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_hotel_audit' AND NOT tgisinternal) = 0
       AND NOT EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_audit_log' AND allowed_ops <> '{}'::text[]) THEN 'disabled'
  ELSE 'unexpected' END AS state \gset
SELECT :'state' AS state;
ROLLBACK;
SELECT (:'expect' <> '' AND :'expect' <> :'state') AS mismatch \gset
\if :mismatch
\echo '*** H013 STATE MISMATCH: expected differs from the state above ***'
SELECT 1/0 AS force_nonzero_exit;
\endif
