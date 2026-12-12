-- H015_rollback.sql: switches the H015 rules OFF without deleting any row, table or column. Drops ONLY the guard triggers (opening guard, tracking lock, correction
-- BEFORE trigger, correction period guard) and sets allowed_ops = '{}' on the two H015 models. The tables, rows, the view, the two nullable columns, the unique
-- constraint and the index stay; the append-only triggers and the audit trigger of the corrections table stay too (the history is evidence).
-- It also restores the ORIGINAL amount check of hotel_cash_movements (amount <> 0), because H015 had relaxed it for OPENING rows. If an OPENING row with amount 0.00
-- exists the original check can not hold: the script then ABORTS BEFORE CHANGING ANYTHING with a clear message. Resolve it first (an opening of 0.00 can only be
-- removed or changed by the database owner, and only if the owner decides so); until then H015 can not be fully rolled back.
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
-- Guard first: nothing below runs if the original amount check can not be restored.
DO $$ DECLARE n bigint; BEGIN
    SELECT count(*) INTO n FROM public.hotel_cash_movements WHERE type = 'OPENING' AND amount = 0;
    IF n <> 0 THEN
        RAISE EXCEPTION 'ABORT: % OPENING row(s) with amount 0.00 exist, so the original check (amount <> 0) can not be restored. Nothing was changed. Decide what to do with those rows first.', n;
    END IF;
END $$;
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
ALTER TABLE public.hotel_cash_movements DROP CONSTRAINT IF EXISTS hotel_cash_movements_amount_chk;
ALTER TABLE public.hotel_cash_movements ADD CONSTRAINT hotel_cash_movements_amount_chk CHECK (amount <> 0);
UPDATE public.crud_models SET allowed_ops = '{}'::text[] WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections') AND allowed_ops <> '{}'::text[];
SELECT model_name, allowed_ops FROM public.crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections') ORDER BY model_name;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** H015 ROLLBACK COMMITTED: guard triggers dropped, models disabled; no table, row or column was removed; the original amount check is back ***'
\else
ROLLBACK;
\echo '*** H015 ROLLBACK DRY RUN: nothing changed ***'
\endif
\endif
