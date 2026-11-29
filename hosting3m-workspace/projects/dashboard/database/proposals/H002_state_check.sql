-- H002_state_check.sql: READ ONLY. Reports which of the four parts of H002_id_company_constraints.sql are applied, and that the objects H002 must not touch are still there.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v expect=before|partial|applied|rolled_back] -f H002_state_check.sql      (rolled_back is the same state as before)
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
WITH
a AS (SELECT count(*) AS n FROM pg_attribute x WHERE x.attrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
        AND x.attname = 'id_company' AND NOT x.attisdropped AND x.attnotnull),
b AS (SELECT count(*) AS n FROM pg_indexes WHERE schemaname = 'public'
        AND indexname IN ('idx_hotel_assets_company','idx_hotel_bookings_company','idx_hotel_capital_injections_company','idx_hotel_expenses_company','idx_hotel_room_inspections_company')),
c AS (SELECT count(*) AS n, count(*) FILTER (WHERE NOT convalidated) AS not_valid FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace
        AND conname IN ('hotel_assets_id_company_fkey','hotel_bookings_id_company_fkey','hotel_capital_injections_id_company_fkey','hotel_expenses_id_company_fkey','hotel_guests_id_company_fkey','hotel_room_inspections_id_company_fkey','hotel_rooms_id_company_fkey')),
d AS (SELECT count(*) AS n FROM pg_constraint WHERE contype = 'u' AND connamespace = 'public'::regnamespace
        AND conname IN ('hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key')),
g AS (SELECT count(*) AS n FROM pg_constraint WHERE contype = 'u' AND connamespace = 'public'::regnamespace
        AND conname IN ('hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key')),
tk AS (SELECT count(*) AS n FROM pg_constraint WHERE conname = 'hotel_maintenance_tickets_id_company_fkey' AND contype = 'f'),
df AS (SELECT count(*) AS n FROM pg_attrdef d JOIN pg_attribute x ON x.attrelid = d.adrelid AND x.attnum = d.adnum
        WHERE x.attname = 'id_company' AND d.adrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[]))
SELECT a.n AS a_not_null, b.n AS b_indexes, c.n AS c_fks, c.not_valid AS c_fks_not_valid, d.n AS d_unique, g.n AS global_unique_present, tk.n AS tickets_fk_present, df.n AS defaults_present,
       CASE WHEN a.n = 5 AND b.n = 5 AND c.n = 7 AND c.not_valid = 0 AND d.n = 3 THEN 'applied'
            WHEN a.n = 0 AND b.n = 0 AND c.n = 0 AND d.n = 0 THEN 'before' ELSE 'partial' END AS state
FROM a, b, c, d, g, tk, df
\gset
\echo state=:state  a_not_null=:a_not_null/5  b_indexes=:b_indexes/5  c_fks=:c_fks/7 (not valid :c_fks_not_valid)  d_unique=:d_unique/3  global_unique=:global_unique_present/3  tickets_fk=:tickets_fk_present/1  defaults=:defaults_present/7
\if :{?expect}
SELECT (:'state' = (CASE WHEN :'expect' = 'rolled_back' THEN 'before' ELSE :'expect' END)) AS state_matches_expectation \gset
\if :state_matches_expectation
\echo STATE OK: :expect
\else
\echo STATE MISMATCH: expected :expect, found :state
\endif
\endif
ROLLBACK;
