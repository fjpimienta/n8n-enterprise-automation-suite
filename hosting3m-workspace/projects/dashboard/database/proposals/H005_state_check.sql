-- H005_state_check.sql: READ ONLY. Reports which of the five unique constraints UNIQUE (id, id_company) and the eight composite foreign keys of H005 exist, how many of
-- the foreign keys are validated, and whether the validation state is the expected one: every composite foreign key valid EXCEPT hotel_bookings (room_id, id_company) ->
-- hotel_rooms, which is NOT VALID on purpose (one historical cross-company booking exists) and is never validated by these scripts.
-- state: before (none of the thirteen objects exists), applied (the five unique constraints and the eight foreign keys exist), partial (anything else).
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v expect=before|partial|applied|rolled_back] -f H005_state_check.sql      (rolled_back is the same state as before)
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
WITH
u AS (SELECT count(*) AS n FROM pg_constraint WHERE contype = 'u' AND connamespace = 'public'::regnamespace AND pg_get_constraintdef(oid) = 'UNIQUE (id, id_company)'
        AND conname IN ('hotel_expenses_id_id_company_key','hotel_guests_id_id_company_key','hotel_maintenance_tickets_id_id_company_key','hotel_room_inspections_id_id_company_key','hotel_rooms_id_id_company_key')),
f AS (SELECT count(*) AS n, count(*) FILTER (WHERE convalidated) AS valid, count(*) FILTER (WHERE NOT convalidated) AS notvalid,
             count(*) FILTER (WHERE NOT convalidated AND conname = 'hotel_bookings_room_same_company_fkey') AS notvalid_expected,
             count(*) FILTER (WHERE convalidated AND conname = 'hotel_bookings_room_same_company_fkey') AS room_valid
        FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace
        AND conname IN ('hotel_bookings_room_same_company_fkey','hotel_bookings_guest_same_company_fkey','hotel_room_inspections_room_same_company_fkey','hotel_assets_room_same_company_fkey',
                        'hotel_maintenance_tickets_room_same_company_fkey','hotel_maintenance_tickets_inspection_same_company_fkey','hotel_maintenance_tickets_expense_same_company_fkey','hotel_expenses_ticket_same_company_fkey'))
SELECT u.n AS unique_present, f.n AS fk_present, f.valid AS fk_valid, f.notvalid AS fk_not_valid,
       CASE WHEN u.n = 0 AND f.n = 0 THEN 'before' WHEN u.n = 5 AND f.n = 8 THEN 'applied' ELSE 'partial' END AS state,
       CASE WHEN f.n = 0 THEN 'n/a' WHEN f.n = 8 AND f.valid = 7 AND f.notvalid = 1 AND f.notvalid_expected = 1 THEN 'as expected' ELSE 'DIFFERENT FROM EXPECTED' END AS validation
FROM u, f
\gset
\echo state=:state  unique=:unique_present/5  composite_fk=:fk_present/8  validated=:fk_valid/8  not_validated=:fk_not_valid  (expected after the apply: validated=7/8, not_validated=1: the bookings-room one)
\echo validation=:validation
\if :{?expect}
SELECT (:'state' = (CASE WHEN :'expect' = 'rolled_back' THEN 'before' ELSE :'expect' END)) AS state_matches_expectation \gset
\if :state_matches_expectation
\echo STATE OK: :expect
\else
\echo STATE MISMATCH: expected :expect, found :state
\endif
\endif
ROLLBACK;
