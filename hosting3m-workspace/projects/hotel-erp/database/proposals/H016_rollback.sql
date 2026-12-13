-- H016_rollback.sql: switches the H016 rules OFF without deleting any row, table, column or constraint. Drops ONLY the guard triggers (the method guard on hotel_expenses,
-- the correction BEFORE trigger and the correction period guard) and sets allowed_ops = '{}' on the model. The table, its rows, the view, the unique constraint, the audit
-- trigger and the append-only triggers stay (the history is evidence).
-- WARNING: after this script payment_method of an expense can be changed directly again (by an UPDATE or by the upsert of an EDITOR), with no reason. Corrections already
-- written stay in the table, but nothing shows them any more once the model is disabled: the screens go back to the original method.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v apply=true] -f H016_rollback.sql      (default: dry run, ends in ROLLBACK)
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
SELECT count(*) AS triggers_to_drop FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h016_method_guard', 'trg_hotel_h016_corr_before', 'trg_hotel_h016_period_guard');
DO $$ DECLARE r record; BEGIN
    FOR r IN SELECT t.tgname, c.relname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace s ON s.oid = c.relnamespace
              WHERE NOT t.tgisinternal AND s.nspname = 'public'
                AND ((c.relname = 'hotel_expenses' AND t.tgname = 'trg_hotel_h016_method_guard')
                  OR (c.relname = 'hotel_expense_method_corrections' AND t.tgname IN ('trg_hotel_h016_corr_before', 'trg_hotel_h016_period_guard'))) LOOP
        EXECUTE format('DROP TRIGGER %I ON public.%I', r.tgname, r.relname);
    END LOOP;
END $$;
UPDATE public.crud_models SET allowed_ops = '{}'::text[] WHERE model_name = 'hotel_expense_method_corrections' AND allowed_ops <> '{}'::text[];
SELECT model_name, allowed_ops FROM public.crud_models WHERE model_name = 'hotel_expense_method_corrections';
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** H016 ROLLBACK COMMITTED: guard triggers dropped, model disabled; no table, row or constraint was removed ***'
\else
ROLLBACK;
\echo '*** H016 ROLLBACK DRY RUN: nothing changed ***'
\endif
\endif
