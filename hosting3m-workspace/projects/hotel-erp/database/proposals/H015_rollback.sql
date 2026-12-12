-- H015_rollback.sql: switches the H015 rules OFF without deleting any row, table or column. Drops ONLY the guard triggers (opening guard, tracking lock, correction
-- BEFORE trigger, correction period guard) and sets allowed_ops = '{}' on the two H015 models. The tables, rows, the view, the two nullable columns, the unique
-- constraint and the index stay; the append-only triggers and the audit trigger of the corrections table stay too (the history is evidence).
-- The relaxed amount check (amount <> 0 OR type = 'OPENING') is not restored: restoring it could fail if an OPENING of 0.00 exists.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v apply=true] -f H015_rollback.sql      (default: dry run, ends in ROLLBACK)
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
SELECT count(*) AS triggers_to_drop FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h015_opening_guard', 'trg_hotel_h015_tracking_lock', 'trg_hotel_h015_corr_before', 'trg_hotel_h015_period_guard');
DO $$ DECLARE r record; BEGIN
    FOR r IN SELECT t.tgname, c.relname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace s ON s.oid = c.relnamespace
              WHERE NOT t.tgisinternal AND s.nspname = 'public'
                AND ((c.relname = 'hotel_cash_movements' AND t.tgname = 'trg_hotel_h015_opening_guard')
                  OR (c.relname = 'hotel_cash_tracking' AND t.tgname = 'trg_hotel_h015_tracking_lock')
                  OR (c.relname = 'hotel_payment_method_corrections' AND t.tgname IN ('trg_hotel_h015_corr_before', 'trg_hotel_h015_period_guard'))) LOOP
        EXECUTE format('DROP TRIGGER %I ON public.%I', r.tgname, r.relname);
    END LOOP;
END $$;
UPDATE public.crud_models SET allowed_ops = '{}'::text[] WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections') AND allowed_ops <> '{}'::text[];
SELECT model_name, allowed_ops FROM public.crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections') ORDER BY model_name;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** H015 ROLLBACK COMMITTED: guard triggers dropped, models disabled; no table, row or column was touched ***'
\else
ROLLBACK;
\echo '*** H015 ROLLBACK DRY RUN: nothing changed ***'
\endif
\endif
