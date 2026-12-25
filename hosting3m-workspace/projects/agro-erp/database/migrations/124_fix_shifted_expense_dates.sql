-- 124_fix_shifted_expense_dates.sql
-- One-off data fix: 20 ranch expenses (company 5: 4, company 6: 16) stored with the day after the real one.
--
-- Why: until 2026-12-24 the expense form and register_ranch_expense took "today" in UTC, so from 18:00 in Mexico City they stored tomorrow
-- (docs/FECHAS_Y_ZONA_HORARIA.md). An expense cannot be dated after the day it was captured, so these dates are wrong without guessing.
--
-- What changes: cattle_expenses.expense_date - 1 day, only where ALL of this holds:
--   company 5 or 6, captured from 18:00 to 24:00 (Mexico City) up to 2026-12-24, and dated exactly one day after the capture day.
-- Nothing else changes: no amount, no other column, no other company (3 is the test company and stays as it is), no other table.
-- New table cattle_expense_date_fixes_124: expense, company, old and new date. It is the record of the fix and what the rollback uses.
-- It is not registered in crud_models.
--
-- GUARDS: aborts and changes nothing unless it finds exactly 4 and 16 expenses, none of them linked to an invoice, and unless every other column,
-- every other row and the month of each expense stay the same. If 124 is already applied it does nothing (safe to run twice).
-- Rollback: 124_rollback.sql. State: 124_state_check.sql. Tests: 124_tests.sql. Runbook: 124_RUNBOOK.md.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 124_fix_shifted_expense_dates.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 124_fix_shifted_expense_dates.sql  (COMMIT)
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
SET LOCAL TIME ZONE 'UTC';

CREATE TABLE IF NOT EXISTS public.cattle_expense_date_fixes_124 (
    expense_id     uuid PRIMARY KEY REFERENCES public.cattle_expenses (id) ON DELETE CASCADE,
    tenant_id      integer NOT NULL,
    old_date       date NOT NULL,
    new_date       date NOT NULL,
    fixed_at       timestamptz NOT NULL DEFAULT now(),
    rolled_back_at timestamptz,
    CHECK (new_date = old_date - 1)
);
REVOKE ALL ON public.cattle_expense_date_fixes_124 FROM PUBLIC;
COMMENT ON TABLE public.cattle_expense_date_fixes_124 IS '124: expenses whose date was moved one day back (UTC day stored after 18:00). Used by 124_rollback.sql.';

DO $$
DECLARE
    v_active integer;
    v_5      integer;
    v_6      integer;
    v_linked integer;
    v_rows   integer;
    v_before text;
    v_after  text;
BEGIN
    -- Nobody writes expenses while the fix runs; readers are not blocked.
    LOCK TABLE public.cattle_expenses IN SHARE ROW EXCLUSIVE MODE;

    SELECT count(*) INTO v_active FROM public.cattle_expense_date_fixes_124 WHERE rolled_back_at IS NULL;
    IF v_active = 20 THEN
        RAISE NOTICE '124: already applied, nothing to do';
        RETURN;
    ELSIF v_active <> 0 THEN
        RAISE EXCEPTION 'ABORT: the record table has % active rows, expected 0 or 20', v_active;
    END IF;

    CREATE TEMP TABLE t124 ON COMMIT DROP AS
    SELECT e.id, e.tenant_id::integer AS tenant_id, e.expense_date::date AS old_date
      FROM public.cattle_expenses e
     CROSS JOIN LATERAL (SELECT e.created_at::timestamptz AT TIME ZONE 'America/Mexico_City' AS captured) c
     WHERE e.tenant_id IN (5, 6)
       AND e.expense_date = c.captured::date + 1
       AND c.captured::time >= '18:00'
       AND c.captured::date <= DATE '2026-12-24';

    SELECT count(*) FILTER (WHERE tenant_id = 5), count(*) FILTER (WHERE tenant_id = 6) INTO v_5, v_6 FROM t124;
    IF v_5 <> 4 OR v_6 <> 16 THEN
        RAISE EXCEPTION 'ABORT: expected 4 expenses in company 5 and 16 in company 6, found % and %. Somebody may have edited them: count again.', v_5, v_6;
    END IF;
    SELECT count(*) INTO v_linked FROM public.expense_invoices i JOIN t124 ON t124.id = i.expense_id;
    IF v_linked <> 0 THEN
        RAISE EXCEPTION 'ABORT: % of the expenses come from an invoice; its date must be checked against the invoice', v_linked;
    END IF;

    -- Everything that must stay the same: all columns but the date (and updated_at, if there is one), the date of the other rows, the month of all.
    SELECT md5(string_agg((to_jsonb(e) - 'expense_date' - 'updated_at')::text || CASE WHEN t.id IS NULL THEN e.expense_date::text ELSE '' END
               || date_trunc('month', e.expense_date)::date::text, '|' ORDER BY e.id))
      INTO v_before FROM public.cattle_expenses e LEFT JOIN t124 t ON t.id = e.id;

    INSERT INTO public.cattle_expense_date_fixes_124 (expense_id, tenant_id, old_date, new_date)
    SELECT id, tenant_id, old_date, old_date - 1 FROM t124
    ON CONFLICT (expense_id) DO UPDATE SET old_date = EXCLUDED.old_date, new_date = EXCLUDED.new_date, fixed_at = now(), rolled_back_at = NULL;

    UPDATE public.cattle_expenses e SET expense_date = t.old_date - 1
      FROM t124 t WHERE e.id = t.id AND e.tenant_id = t.tenant_id AND e.expense_date = t.old_date;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 20 THEN RAISE EXCEPTION 'ABORT: % rows updated, expected 20', v_rows; END IF;

    SELECT md5(string_agg((to_jsonb(e) - 'expense_date' - 'updated_at')::text || CASE WHEN t.id IS NULL THEN e.expense_date::text ELSE '' END
               || date_trunc('month', e.expense_date)::date::text, '|' ORDER BY e.id))
      INTO v_after FROM public.cattle_expenses e LEFT JOIN t124 t ON t.id = e.id;
    IF v_after IS DISTINCT FROM v_before THEN
        RAISE EXCEPTION 'ABORT: something other than the date of the 20 expenses changed';
    END IF;
    IF EXISTS (SELECT 1 FROM t124 t JOIN public.cattle_expenses e ON e.id = t.id
                WHERE e.expense_date <> (e.created_at::timestamptz AT TIME ZONE 'America/Mexico_City')::date) THEN
        RAISE EXCEPTION 'ABORT: a corrected date is not the capture day';
    END IF;
    RAISE NOTICE '124: OK, 20 expenses corrected (company 5: %, company 6: %)', v_5, v_6;
END $$;

\echo === CORRECTED EXPENSES (company, capture time in Mexico City, wrong date, right date)
SELECT f.tenant_id AS company, to_char(e.created_at::timestamptz AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS captured, f.old_date, e.expense_date AS new_date
  FROM public.cattle_expense_date_fixes_124 f JOIN public.cattle_expenses e ON e.id = f.expense_id
 WHERE f.rolled_back_at IS NULL ORDER BY 1, 2;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 124 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 124 rolled back ***'
\endif
\endif
