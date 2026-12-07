-- H007_state_check.sql: READ ONLY. Reports whether the two owner test rows of H007 still exist. It looks ONLY at the two ids it is given (by id and id_company, plus a bare id
-- check so a row of another tenant with the same id is reported); it never reads any other data and prints no row value.
-- state: before (both rows exist for the tenant), applied (neither exists anywhere), partial (only one exists), unexpected (an id exists under another tenant).
-- Usage: psql -X -v ON_ERROR_STOP=1 -v booking_id=<..> -v guest_id=<..> -v id_company=<..> [-v expect=before|partial|applied|rolled_back] -f H007_state_check.sql   (rolled_back is the same state as before)
\if :{?embedded}
\else
\set ON_ERROR_STOP on
\endif
\if :{?booking_id}
\else
\set booking_id ''
\endif
\if :{?guest_id}
\else
\set guest_id ''
\endif
\if :{?id_company}
\else
\set id_company ''
\endif
\if :{?embedded}
\else
BEGIN READ ONLY;
\endif
SET LOCAL statement_timeout = '30s';
SELECT :'booking_id' ~ '^[0-9]{1,18}$' AND :'guest_id' ~ '^[0-9]{1,18}$' AND :'id_company' ~ '^[0-9]{1,9}$' AS h007_vars_ok \gset
\if :h007_vars_ok
\else
\echo 'ABORT: booking_id, guest_id and id_company are required (whole numbers).'
SELECT 1/0 AS stop_here;
\endif
SELECT (SELECT count(*) FROM public.hotel_bookings b WHERE b.id = :booking_id AND b.id_company = :id_company) AS b_tenant,
       (SELECT count(*) FROM public.hotel_guests g WHERE g.id = :guest_id AND g.id_company = :id_company) AS g_tenant,
       (SELECT count(*) FROM public.hotel_bookings b WHERE b.id = :booking_id) AS b_any,
       (SELECT count(*) FROM public.hotel_guests g WHERE g.id = :guest_id) AS g_any
\gset
SELECT CASE WHEN :b_any <> :b_tenant OR :g_any <> :g_tenant THEN 'unexpected'
            WHEN :b_tenant = 1 AND :g_tenant = 1 THEN 'before'
            WHEN :b_tenant = 0 AND :g_tenant = 0 THEN 'applied'
            ELSE 'partial' END AS state
\gset
\echo state=:state  booking_present=:b_tenant  guest_present=:g_tenant  (expected before the apply: before, after the apply: applied)
\if :{?expect}
SELECT (:'state' = (CASE WHEN :'expect' = 'rolled_back' THEN 'before' ELSE :'expect' END)) AS state_matches_expectation \gset
\if :state_matches_expectation
\echo STATE OK: :expect
\else
\echo STATE MISMATCH: expected :expect, found :state
\endif
\endif
\if :{?embedded}
\else
ROLLBACK;
\endif
