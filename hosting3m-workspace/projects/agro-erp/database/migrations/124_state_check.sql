-- 124_state_check.sql: READ ONLY. psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 124_state_check.sql
-- The FINGERPRINTS block must be identical before and after (124 only changes the day of 20 expenses), unless somebody registers an expense in between.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT set_config('t124.expect', :'expect', false) AS expect;
\echo === FINGERPRINTS (must not change)
SELECT 'expenses_count' AS fingerprint, count(*)::text AS value FROM public.cattle_expenses
UNION ALL SELECT 'expenses_without_date', md5(string_agg((to_jsonb(e) - 'expense_date' - 'updated_at')::text, '|' ORDER BY e.id)) FROM public.cattle_expenses e
UNION ALL SELECT 'expenses_month', md5(string_agg(e.id::text || to_char(e.expense_date, 'YYYY-MM'), '|' ORDER BY e.id)) FROM public.cattle_expenses e
UNION ALL SELECT 'expenses_other_companies', md5(string_agg(e.id::text || e.expense_date::text, '|' ORDER BY e.id)) FROM public.cattle_expenses e WHERE e.tenant_id NOT IN (5, 6)
UNION ALL SELECT 'expense_triggers', count(*)::text FROM pg_trigger WHERE tgrelid = 'public.cattle_expenses'::regclass AND NOT tgisinternal;
\echo === SHIFTED EXPENSES BY COMPANY (5 and 6 go to zero; 3 is the test company)
SELECT e.tenant_id AS company, count(*) AS shifted
  FROM public.cattle_expenses e CROSS JOIN LATERAL (SELECT e.created_at::timestamptz AT TIME ZONE 'America/Mexico_City' AS captured) c
 WHERE e.expense_date = c.captured::date + 1 AND c.captured::time >= '18:00' GROUP BY 1 ORDER BY 1;
DO $$
DECLARE
    x        text := current_setting('t124.expect');
    v_active integer := 0;
    v_undone integer := 0;
    v_5      integer;
    v_6      integer;
BEGIN
    IF x NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back'; END IF;
    IF to_regclass('public.cattle_expense_date_fixes_124') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FILTER (WHERE rolled_back_at IS NULL), count(*) FILTER (WHERE rolled_back_at IS NOT NULL) FROM public.cattle_expense_date_fixes_124'
           INTO v_active, v_undone;
    END IF;
    SELECT count(*) FILTER (WHERE e.tenant_id = 5), count(*) FILTER (WHERE e.tenant_id = 6) INTO v_5, v_6
      FROM public.cattle_expenses e CROSS JOIN LATERAL (SELECT e.created_at::timestamptz AT TIME ZONE 'America/Mexico_City' AS captured) c
     WHERE e.expense_date = c.captured::date + 1 AND c.captured::time >= '18:00' AND c.captured::date <= DATE '2026-12-24';
    IF (x = 'before'      AND (v_active, v_undone, v_5, v_6) IS DISTINCT FROM (0, 0, 4, 16))
    OR (x = 'applied'     AND (v_active, v_undone, v_5, v_6) IS DISTINCT FROM (20, 0, 0, 0))
    OR (x = 'rolled_back' AND (v_active, v_undone, v_5, v_6) IS DISTINCT FROM (0, 20, 4, 16)) THEN
        RAISE EXCEPTION 'STATE FAIL (%): corrected %, undone %, shifted in company 5: %, in company 6: %', x, v_active, v_undone, v_5, v_6;
    END IF;
    RAISE NOTICE 'STATE OK: %', x;
END $$;
ROLLBACK;
