-- H004_state_check.sql: READ ONLY. Reports whether the seven id_company defaults of H004 exist, and the H002/H003 prerequisites H004 needs.
-- state: before (all seven defaults are exactly 1), applied (none present), partial (some present), unexpected (a default other than 1 exists on one of the seven).
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v expect=before|partial|applied|rolled_back] -f H004_state_check.sql      (rolled_back is the same state as before)
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
WITH
d AS (SELECT count(*) AS n, count(*) FILTER (WHERE pg_get_expr(d.adbin, d.adrelid) <> '1') AS other
        FROM pg_attrdef d JOIN pg_attribute x ON x.attrelid = d.adrelid AND x.attnum = d.adnum
        WHERE x.attname = 'id_company' AND d.adrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[])),
nn AS (SELECT count(*) AS n FROM pg_attribute x
        WHERE x.attname = 'id_company' AND x.attnotnull AND NOT x.attisdropped AND x.attrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[])),
p AS (SELECT count(*) AS n FROM pg_constraint WHERE contype = 'u' AND connamespace = 'public'::regnamespace
        AND conname IN ('hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key')),
g AS (SELECT count(*) AS n FROM pg_constraint WHERE contype = 'u' AND connamespace = 'public'::regnamespace
        AND conname IN ('hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key'))
SELECT d.n AS defaults_present, d.other AS defaults_other, nn.n AS not_null, p.n AS per_company_unique, g.n AS global_unique_present,
       CASE WHEN d.other > 0 THEN 'unexpected' WHEN d.n = 7 THEN 'before' WHEN d.n = 0 THEN 'applied' ELSE 'partial' END AS state
FROM d, nn, p, g
\gset
\echo state=:state  defaults=:defaults_present/7 (other than 1: :defaults_other)  not_null=:not_null/7  per_company_unique=:per_company_unique/3  global_unique=:global_unique_present/3
\if :{?expect}
SELECT (:'state' = (CASE WHEN :'expect' = 'rolled_back' THEN 'before' ELSE :'expect' END)) AS state_matches_expectation \gset
\if :state_matches_expectation
\echo STATE OK: :expect
\else
\echo STATE MISMATCH: expected :expect, found :state
\endif
\endif
ROLLBACK;
