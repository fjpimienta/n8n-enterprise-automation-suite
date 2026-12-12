-- H013_rollback.sql: switches the audit OFF without deleting any audit row. Drops ONLY the four triggers named trg_hotel_audit and sets allowed_ops = '{}' on the
-- hotel_audit_log model. The log table, its rows and the three functions stay (the log is evidence; drop it only by a separate, reviewed decision).
-- Period close (if applied) depends on hotel_audit_event(), which this script does not touch.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v apply=true] -f H013_rollback.sql      (default: dry run, ends in ROLLBACK)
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
SELECT count(*) AS triggers_to_drop FROM pg_trigger WHERE tgname = 'trg_hotel_audit' AND NOT tgisinternal;
DO $$ DECLARE r record; BEGIN
    FOR r IN SELECT c.relname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace s ON s.oid = c.relnamespace
              WHERE t.tgname = 'trg_hotel_audit' AND NOT t.tgisinternal AND s.nspname = 'public'
                AND c.relname IN ('hotel_bookings', 'hotel_expenses', 'hotel_booking_payments', 'hotel_cash_movements') LOOP
        EXECUTE format('DROP TRIGGER trg_hotel_audit ON public.%I', r.relname);
    END LOOP;
END $$;
UPDATE public.crud_models SET allowed_ops = '{}'::text[] WHERE model_name = 'hotel_audit_log' AND allowed_ops <> '{}'::text[];
SELECT model_name, allowed_ops FROM public.crud_models WHERE model_name = 'hotel_audit_log';
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** H013 ROLLBACK COMMITTED: triggers dropped, model disabled; the log table and its rows were not touched ***'
\else
ROLLBACK;
\echo '*** H013 ROLLBACK DRY RUN: nothing changed ***'
\endif
\endif
