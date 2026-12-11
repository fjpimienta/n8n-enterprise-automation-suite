-- H008_state_check.sql: READ ONLY (BEGIN READ ONLY ... ROLLBACK). Aggregates only: booleans, counts and hashes; no row values.
-- Reports the state of the composite foreign key hotel_expenses_room_same_company_fkey (hotel_expenses (room_id, id_company) -> hotel_rooms (id, id_company)):
--   before            the constraint does not exist (rolled_back is the same state)
--   applied_not_valid it exists as expected and is NOT VALID (after phase=add)
--   validated         it exists as expected and is valid (after phase=validate)
--   unexpected        a constraint of that name exists with another definition, or hotel_expenses.room_id has another foreign key
-- It also prints the counts that decide whether the key can be validated (expenses with a room_id without a room, expenses whose room belongs to another company,
-- expenses without a room_id) and an aggregate md5 over every row of both tables: it must be identical in every state.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v expect=before|applied_not_valid|validated|rolled_back] -f H008_state_check.sql
\set ON_ERROR_STOP on
\if :{?expect}
\else
\set expect ''
\endif
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SELECT set_config('h008.expect', :'expect', true) AS expect;

\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;

\echo === THE CONSTRAINT AND ITS PREREQUISITES (aggregates)
WITH k AS (
    SELECT c.convalidated, replace(pg_get_constraintdef(c.oid), ' NOT VALID', '') = 'FOREIGN KEY (room_id, id_company) REFERENCES hotel_rooms(id, id_company)' AS def_ok,
           (pg_get_constraintdef(c.oid) LIKE '% NOT VALID') AS def_not_valid
      FROM pg_constraint c WHERE c.conrelid = 'public.hotel_expenses'::regclass AND c.conname = 'hotel_expenses_room_same_company_fkey' AND c.contype = 'f'),
named AS (SELECT count(*) AS n FROM pg_constraint c WHERE c.conrelid = 'public.hotel_expenses'::regclass AND c.conname = 'hotel_expenses_room_same_company_fkey'),
others AS (
    SELECT count(*) AS n FROM pg_constraint c
     WHERE c.conrelid = 'public.hotel_expenses'::regclass AND c.contype = 'f' AND c.conname <> 'hotel_expenses_room_same_company_fkey'
       AND c.conkey @> ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.hotel_expenses'::regclass AND attname = 'room_id' AND NOT attisdropped)]::smallint[]),
uq AS (
    SELECT count(*) AS n FROM pg_constraint WHERE conrelid = 'public.hotel_rooms'::regclass AND conname = 'hotel_rooms_id_id_company_key' AND contype = 'u'
       AND convalidated AND pg_get_constraintdef(oid) = 'UNIQUE (id, id_company)'),
trg AS (SELECT count(*) AS n FROM pg_trigger WHERE tgrelid = ANY (ARRAY['public.hotel_expenses', 'public.hotel_rooms']::regclass[]) AND NOT tgisinternal),
cnt AS (
    SELECT count(*) FILTER (WHERE e.room_id IS NOT NULL AND r.id IS NULL) AS orphan_room,
           count(*) FILTER (WHERE r.id IS NOT NULL AND r.id_company <> e.id_company) AS other_company,
           count(*) FILTER (WHERE e.room_id IS NULL) AS room_null,
           count(*) AS expenses
      FROM public.hotel_expenses e LEFT JOIN public.hotel_rooms r ON r.id = e.room_id)
SELECT CASE WHEN named.n = 0 AND others.n = 0 THEN 'before'
            WHEN named.n = 1 AND others.n = 0 AND (SELECT count(*) FROM k WHERE def_ok AND NOT convalidated AND def_not_valid) = 1 THEN 'applied_not_valid'
            WHEN named.n = 1 AND others.n = 0 AND (SELECT count(*) FROM k WHERE def_ok AND convalidated AND NOT def_not_valid) = 1 THEN 'validated'
            ELSE 'unexpected' END AS state,
       named.n AS constraint_present, others.n AS other_foreign_keys_on_room_id, uq.n AS rooms_unique_present, trg.n AS triggers_on_both_tables,
       cnt.expenses, cnt.room_null, cnt.orphan_room, cnt.other_company
  FROM named, others, uq, trg, cnt
\gset
\echo state=:state  constraint_present=:constraint_present  other_foreign_keys_on_room_id=:other_foreign_keys_on_room_id  rooms_unique_present=:rooms_unique_present  triggers=:triggers_on_both_tables
\echo counts: expenses=:expenses  without_room_id=:room_null  room_id_without_room=:orphan_room  room_of_another_company=:other_company   (the last two must be 0 to add and to validate)

\echo === FINGERPRINT OF THE DATA (must be identical at every step; save it with the other outputs)
SELECT 'hotel_expenses' AS tbl, count(*) AS row_count, md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) AS md5 FROM public.hotel_expenses x
UNION ALL
SELECT 'hotel_rooms', count(*), md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM public.hotel_rooms x;

\echo === ASSERTION
SELECT set_config('h008.state', :'state', true) AS state_recorded \gset
DO $$
DECLARE
    v_expect text := current_setting('h008.expect');
    v_state  text := current_setting('h008.state');
BEGIN
    IF v_expect = '' THEN
        RAISE NOTICE 'H008 state check: state=% (no expectation was given)', v_state;
    ELSIF v_expect NOT IN ('before', 'applied_not_valid', 'validated', 'rolled_back') THEN
        RAISE EXCEPTION 'expect must be before, applied_not_valid, validated or rolled_back (got %)', v_expect;
    ELSIF v_state <> (CASE WHEN v_expect = 'rolled_back' THEN 'before' ELSE v_expect END) THEN
        RAISE EXCEPTION 'FAIL: expected %, found %', v_expect, v_state;
    ELSE
        RAISE NOTICE 'H008 state check OK (expect=%)', v_expect;
    END IF;
END $$;

ROLLBACK;
