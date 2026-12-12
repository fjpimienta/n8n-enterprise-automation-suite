-- H014_rollback.sql: switches the period close OFF without deleting any row. Drops ONLY the three triggers named trg_hotel_period_guard (so closed periods become
-- writable again) and sets allowed_ops = '{}' on the hotel_period_closes model. The history table, its rows and the functions stay (the history is evidence).
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v apply=true] -f H014_rollback.sql      (default: dry run, ends in ROLLBACK)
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
SELECT count(*) AS triggers_to_drop FROM pg_trigger WHERE tgname = 'trg_hotel_period_guard' AND NOT tgisinternal;
DO $$ DECLARE r record; BEGIN
    FOR r IN SELECT c.relname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace s ON s.oid = c.relnamespace
              WHERE t.tgname = 'trg_hotel_period_guard' AND NOT t.tgisinternal AND s.nspname = 'public'
                AND c.relname IN ('hotel_expenses', 'hotel_booking_payments', 'hotel_cash_movements') LOOP
        EXECUTE format('DROP TRIGGER trg_hotel_period_guard ON public.%I', r.relname);
    END LOOP;
END $$;
UPDATE public.crud_models SET allowed_ops = '{}'::text[] WHERE model_name = 'hotel_period_closes' AND allowed_ops <> '{}'::text[];
SELECT model_name, allowed_ops FROM public.crud_models WHERE model_name = 'hotel_period_closes';
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** H014 ROLLBACK COMMITTED: guard triggers dropped, model disabled; the history table and its rows were not touched ***'
\else
ROLLBACK;
\echo '*** H014 ROLLBACK DRY RUN: nothing changed ***'
\endif
\endif
