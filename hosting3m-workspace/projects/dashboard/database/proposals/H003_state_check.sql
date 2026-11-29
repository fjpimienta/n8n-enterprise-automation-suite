-- H003_state_check.sql: READ ONLY. Reports whether the three GLOBAL unique constraints of H003 exist, and that the per-company ones (H002) are still there.
-- state: before (3 global constraints present), applied (none present), partial (one or two present).
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v expect=before|partial|applied|rolled_back] -f H003_state_check.sql      (rolled_back is the same state as before)
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
WITH
g AS (SELECT count(*) AS n FROM pg_constraint WHERE contype = 'u' AND connamespace = 'public'::regnamespace
        AND conname IN ('hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key')),
p AS (SELECT count(*) AS n FROM pg_constraint WHERE contype = 'u' AND connamespace = 'public'::regnamespace
        AND conname IN ('hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key')),
d AS (SELECT count(*) AS n FROM pg_attrdef d JOIN pg_attribute x ON x.attrelid = d.adrelid AND x.attnum = d.adnum
        WHERE x.attname = 'id_company' AND d.adrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[]))
SELECT g.n AS global_unique_present, p.n AS per_company_unique_present, d.n AS defaults_present,
       CASE WHEN g.n = 3 THEN 'before' WHEN g.n = 0 THEN 'applied' ELSE 'partial' END AS state
FROM g, p, d
\gset
\echo state=:state  global_unique=:global_unique_present/3  per_company_unique=:per_company_unique_present/3  defaults=:defaults_present/7
\if :{?expect}
SELECT (:'state' = (CASE WHEN :'expect' = 'rolled_back' THEN 'before' ELSE :'expect' END)) AS state_matches_expectation \gset
\if :state_matches_expectation
\echo STATE OK: :expect
\else
\echo STATE MISMATCH: expected :expect, found :state
\endif
\endif
ROLLBACK;
