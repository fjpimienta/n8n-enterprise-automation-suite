-- 124_tests.sql: for an EMPTY throwaway database only (it stops if cattle_expenses exists). It builds small tables with made-up rows and rolls back.
-- createdb t124 && psql -X -v ON_ERROR_STOP=1 -d t124 -f 124_tests.sql
\set ON_ERROR_STOP on
BEGIN;
\set embedded true
DO $$ BEGIN IF to_regclass('public.cattle_expenses') IS NOT NULL THEN RAISE EXCEPTION 'This database is not empty: use a throwaway one'; END IF; END $$;
SET LOCAL TIME ZONE 'UTC';
CREATE TABLE public.cattle_expenses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id integer, expense_date date, category text, amount numeric, created_at timestamp);
CREATE TABLE public.expense_invoices (expense_id uuid UNIQUE REFERENCES public.cattle_expenses (id));
-- 4 + 16 shifted: captured at 18:00 sharp, 23:59 and in between (UTC = +6 h)
INSERT INTO public.cattle_expenses (tenant_id, expense_date, category, amount, created_at)
SELECT CASE WHEN n <= 4 THEN 5 ELSE 6 END, DATE '2026-11-02' + n, 'SHIFTED', n,
       (DATE '2026-11-02' + n) + CASE n % 3 WHEN 0 THEN time '00:00' WHEN 1 THEN time '05:59' ELSE time '02:30' END FROM generate_series(1, 20) n;
-- Must stay as they are
INSERT INTO public.cattle_expenses (tenant_id, expense_date, category, amount, created_at) VALUES
    (3, '2026-11-20', 'KEEP other company', 1, '2026-11-20 02:00'),
    (5, '2026-11-20', 'KEEP 17:59',         1, '2026-11-19 23:59'),
    (5, '2026-11-20', 'KEEP same day',      1, '2026-11-21 02:00'),
    (6, '2026-11-20', 'KEEP morning',       1, '2026-11-20 15:00'),
    (6, '2026-11-25', 'KEEP far future',    1, '2026-11-20 02:00'),
    (6, '2026-12-26', 'KEEP after the fix', 1, '2026-12-26 02:00');
CREATE TABLE public.t124_original AS SELECT * FROM public.cattle_expenses;

\ir 124_fix_shifted_expense_dates.sql
DO $$ BEGIN
    IF (SELECT count(*) FROM cattle_expenses e JOIN t124_original o USING (id) WHERE o.category = 'SHIFTED' AND e.expense_date = o.expense_date - 1
           AND e.expense_date = (e.created_at::timestamptz AT TIME ZONE 'America/Mexico_City')::date) <> 20 THEN RAISE EXCEPTION 'FAIL T1 the 20 dates'; END IF;
    IF EXISTS (SELECT 1 FROM cattle_expenses e JOIN t124_original o USING (id) WHERE o.category LIKE 'KEEP%' AND e IS DISTINCT FROM ROW(o.*)::cattle_expenses) THEN
        RAISE EXCEPTION 'FAIL T2 another row changed'; END IF;
    RAISE NOTICE 'OK T1 corrected, T2 the rest untouched';
END $$;
-- T3: a second run does nothing
DROP TABLE IF EXISTS pg_temp.t124;
\ir 124_fix_shifted_expense_dates.sql
DO $$ BEGIN
    IF (SELECT count(*) FROM cattle_expenses e JOIN t124_original o USING (id) WHERE e.expense_date = o.expense_date - 1) <> 20 THEN RAISE EXCEPTION 'FAIL T3 second run'; END IF;
    RAISE NOTICE 'OK T3 safe to run twice';
END $$;
-- T4: the rollback puts back exactly the original rows, and 124 can be applied again
\ir 124_rollback.sql
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM cattle_expenses e JOIN t124_original o USING (id) WHERE e IS DISTINCT FROM ROW(o.*)::cattle_expenses) THEN RAISE EXCEPTION 'FAIL T4 rollback'; END IF;
    RAISE NOTICE 'OK T4 rollback';
END $$;
\ir 124_fix_shifted_expense_dates.sql
-- T5: an expense edited after 124 stops the rollback
UPDATE cattle_expenses SET expense_date = expense_date - 3 WHERE id = (SELECT expense_id FROM cattle_expense_date_fixes_124 ORDER BY 1 LIMIT 1);
SAVEPOINT t5;
\set ON_ERROR_STOP off
\ir 124_rollback.sql
ROLLBACK TO t5;
\set ON_ERROR_STOP on
DO $$ BEGIN
    IF (SELECT count(*) FROM cattle_expense_date_fixes_124 WHERE rolled_back_at IS NULL) <> 20 THEN RAISE EXCEPTION 'FAIL T5 rollback over a later edit'; END IF;
    RAISE NOTICE 'OK T5 rollback refuses a later edit';
    RAISE NOTICE '124 tests: ALL OK';
END $$;
ROLLBACK;
