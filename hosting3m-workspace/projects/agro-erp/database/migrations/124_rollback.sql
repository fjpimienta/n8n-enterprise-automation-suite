-- 124_rollback.sql: puts back the dates that 124 changed. Dry run by default; -v apply=true to commit.
-- An expense whose date was edited after 124 aborts the rollback, so no later edit is lost. The record table stays (rows marked rolled_back_at).
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '10s';
DO $$
DECLARE
    v_active integer;
    v_rows   integer;
BEGIN
    IF to_regclass('public.cattle_expense_date_fixes_124') IS NULL THEN RAISE EXCEPTION 'ABORT: 124 is not applied'; END IF;
    LOCK TABLE public.cattle_expenses IN SHARE ROW EXCLUSIVE MODE;
    SELECT count(*) INTO v_active FROM public.cattle_expense_date_fixes_124 WHERE rolled_back_at IS NULL;
    IF v_active = 0 THEN RAISE NOTICE '124 rollback: nothing to do'; RETURN; END IF;
    UPDATE public.cattle_expenses e SET expense_date = f.old_date
      FROM public.cattle_expense_date_fixes_124 f
     WHERE f.rolled_back_at IS NULL AND e.id = f.expense_id AND e.tenant_id = f.tenant_id AND e.expense_date = f.new_date;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> v_active THEN
        RAISE EXCEPTION 'ABORT: % of % expenses still have the date set by 124; the others were edited later', v_rows, v_active;
    END IF;
    UPDATE public.cattle_expense_date_fixes_124 SET rolled_back_at = now() WHERE rolled_back_at IS NULL;
    RAISE NOTICE '124 rollback: OK, % expenses', v_rows;
END $$;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 124 ROLLBACK COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 124 rollback rolled back ***'
\endif
\endif
