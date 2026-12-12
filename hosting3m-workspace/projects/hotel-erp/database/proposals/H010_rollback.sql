-- H010_rollback.sql: switches the cash ledger OFF without dropping anything. It sets allowed_ops = '{}' on the two crud_models rows created by H010 (the same
-- patron migration 073 uses for retired models), so the gateway answers MODEL_NOT_ALLOWED and the frontend falls back to the phase 1 calculation.
-- Tables, view, unique constraint and every row stay: rows are never deleted. If the models do not exist, nothing happens.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v apply=true] -f H010_rollback.sql      (default: dry run, ends in ROLLBACK)
\if :{?embedded}
\else
\set ON_ERROR_STOP on
\endif
\if :{?apply}
\else
\set apply false
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT count(*) AS models_to_disable FROM public.crud_models WHERE model_name IN ('hotel_booking_payments', 'hotel_cash_movements') AND allowed_ops <> '{}'::text[];
UPDATE public.crud_models SET allowed_ops = '{}'::text[]
 WHERE model_name IN ('hotel_booking_payments', 'hotel_cash_movements') AND allowed_ops <> '{}'::text[];
SELECT model_name, allowed_ops FROM public.crud_models WHERE model_name IN ('hotel_booking_payments', 'hotel_cash_movements') ORDER BY model_name;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** H010 ROLLBACK COMMITTED: both models disabled; no table or row was touched ***'
\else
ROLLBACK;
\echo '*** H010 ROLLBACK DRY RUN: nothing changed ***'
\endif
\endif
