-- H005_tests.sql: tests for H005_composite_company_fks.sql and H005_rollback.sql. Run ONLY against a disposable database. It refuses to run unless the session carries an
-- explicit sandbox setting (allowlist guard below), the same pattern as H002_tests.sql, H003_tests.sql and H004_tests.sql. Everything runs in ONE transaction and ends in
-- ROLLBACK. If the hotel tables do not exist it creates a MINIMAL stand-in inside the transaction (the shape of H003_tests.sql plus the columns H005 needs) and applies
-- H002_id_company_constraints.sql and H003_drop_global_guest_room_uniques.sql to it, because H005 starts from the state that H002 and H003 leave. If H002 or H003 is not
-- applied in an existing sandbox it is applied inside the transaction too. If H005 is already applied when the tests start, H005_rollback.sql is run first (inside the
-- transaction) to reach the "before" state. The tests create their own two test companies, parents and children, and a "historical" booking: a booking of one company whose
-- room belongs to the other company (the shape of the one historical cross-company booking of the real database); its id is never a real id.
-- Run from this folder:  PGOPTIONS='-c h005.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H005_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
BEGIN;

-- Guard: fail-closed ALLOWLIST. The tests run only when the session carries an explicit setting that a disposable sandbox sets on purpose.
-- The production procedure (H005_RUNBOOK.md) never sets it.
DO $$ BEGIN
    IF coalesce(current_setting('h005.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h005.sandbox=yes). These tests are for a disposable database only.';
    END IF;
    RAISE NOTICE 'PASS T-1: the explicit sandbox setting is present';
END $$;

-- Stand-in structure when the hotel tables are absent (pre-H002 shape) -----------------------------------------------------------------
SELECT (to_regclass('public.hotel_rooms') IS NULL) AS need_structure \gset
\if :need_structure
CREATE TABLE companys (id_company serial PRIMARY KEY, company_name varchar NOT NULL);
CREATE TABLE hotel_rooms (id serial PRIMARY KEY, room_number varchar NOT NULL, type varchar NOT NULL, price_night numeric NOT NULL, id_company integer DEFAULT 1);
CREATE TABLE hotel_guests (id serial PRIMARY KEY, full_name varchar NOT NULL, email varchar, doc_id varchar, id_company integer DEFAULT 1);
CREATE TABLE hotel_bookings (id serial PRIMARY KEY, room_id integer REFERENCES hotel_rooms(id), guest_id integer REFERENCES hotel_guests(id), check_in timestamptz NOT NULL, check_out timestamptz NOT NULL, id_company integer DEFAULT 1);
CREATE TABLE hotel_assets (id serial PRIMARY KEY, name varchar NOT NULL, current_room_id integer REFERENCES hotel_rooms(id), id_company integer DEFAULT 1);
CREATE TABLE hotel_room_inspections (id serial PRIMARY KEY, room_id integer NOT NULL REFERENCES hotel_rooms(id), checklist_data jsonb NOT NULL, id_company integer DEFAULT 1);
CREATE TABLE hotel_expenses (id serial PRIMARY KEY, id_company integer NOT NULL DEFAULT 1, description varchar NOT NULL, amount numeric NOT NULL, category varchar NOT NULL);
CREATE TABLE hotel_capital_injections (id serial PRIMARY KEY, id_company integer NOT NULL DEFAULT 1, amount numeric NOT NULL, description text NOT NULL);
CREATE TABLE hotel_maintenance_tickets (id serial PRIMARY KEY, room_id integer REFERENCES hotel_rooms(id), id_company integer NOT NULL);
ALTER TABLE hotel_guests ADD CONSTRAINT hotel_guests_doc_id_key UNIQUE (doc_id);
ALTER TABLE hotel_guests ADD CONSTRAINT hotel_guests_email_unique UNIQUE (email);
ALTER TABLE hotel_rooms ADD CONSTRAINT hotel_rooms_room_number_key UNIQUE (room_number);
ALTER TABLE hotel_maintenance_tickets ADD CONSTRAINT hotel_maintenance_tickets_id_company_fkey FOREIGN KEY (id_company) REFERENCES companys(id_company);
CREATE INDEX idx_rooms_company ON hotel_rooms USING btree (id_company);
CREATE INDEX idx_hotel_maintenance_tickets_company ON hotel_maintenance_tickets USING btree (id_company);
INSERT INTO companys (company_name) SELECT 'Company ' || g FROM generate_series(1, 3) g;
INSERT INTO hotel_rooms (room_number, type, price_night, id_company) SELECT 'R-' || g, 'DOBLE', 800, 1 FROM generate_series(1, 3) g;
INSERT INTO hotel_guests (full_name, email, doc_id, id_company) VALUES ('Guest 1', 'g1@example.invalid', 'DOC-1', 1), ('Guest 2', 'g2@example.invalid', 'DOC-2', 1),
       ('Guest NULL a', NULL, NULL, 1), ('Guest NULL b', NULL, NULL, 1), ('Guest in company 3', 'g3@example.invalid', 'DOC-3', 3);
INSERT INTO hotel_bookings (room_id, guest_id, check_in, check_out, id_company) VALUES (1, 1, now(), now() + interval '1 day', 1), (2, 5, now(), now() + interval '2 days', 3);
INSERT INTO hotel_assets (name, current_room_id, id_company) VALUES ('Asset', 1, 1);
INSERT INTO hotel_room_inspections (room_id, checklist_data, id_company) VALUES (1, '{}', 1);
INSERT INTO hotel_expenses (description, amount, category, id_company) VALUES ('Expense', 10, 'X', 1);
INSERT INTO hotel_capital_injections (amount, description, id_company) VALUES (10, 'Capital', 1);
INSERT INTO hotel_maintenance_tickets (room_id, id_company) VALUES (1, 1);
\endif

-- The stand-in needs the three columns that link tickets, inspections and expenses (the real tables have them) -------------------------------------------
\if :need_structure
ALTER TABLE hotel_maintenance_tickets ADD COLUMN inspection_id integer REFERENCES hotel_room_inspections(id), ADD COLUMN expense_id integer REFERENCES hotel_expenses(id);
ALTER TABLE hotel_expenses ADD COLUMN maintenance_ticket_id integer REFERENCES hotel_maintenance_tickets(id);
\endif

-- H002 and H003 must be applied (H005 starts from there) ---------------------------------------------------------------------------------
SELECT (SELECT count(*) FROM pg_constraint WHERE contype = 'u' AND conname IN ('hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key')) = 3 AS h002_ok \gset
\if :h002_ok
\else
\set apply true
\i H002_id_company_constraints.sql
\set apply false
\endif
SELECT (SELECT count(*) FROM pg_constraint WHERE contype = 'u' AND conname IN ('hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key')) = 0 AS h003_ok \gset
\if :h003_ok
\else
\set apply true
\i H003_drop_global_guest_room_uniques.sql
\set apply false
\endif

-- Helpers -------------------------------------------------------------------------------------------------------------------------------
-- number of the thirteen H005 objects present (0 = before, 13 = applied)
CREATE FUNCTION pg_temp.t_objs() RETURNS bigint LANGUAGE sql AS $f$
  SELECT count(*) FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND (conname ~ '_same_company_fkey$' OR conname ~ '_id_id_company_key$') $f$;
CREATE FUNCTION pg_temp.t_fks() RETURNS bigint LANGUAGE sql AS $f$ SELECT count(*) FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype = 'f' AND conname ~ '_same_company_fkey$' $f$;
CREATE FUNCTION pg_temp.t_valid() RETURNS bigint LANGUAGE sql AS $f$ SELECT count(*) FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype = 'f' AND conname ~ '_same_company_fkey$' AND convalidated $f$;
-- the whole structure of the seven tables, INCLUDING the H005 objects, without object ids (a recreated constraint must have the same definition)
CREATE FUNCTION pg_temp.t_full() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce(string_agg(x, '#' ORDER BY x), '')) FROM (
    SELECT 'col|' || a.attrelid::regclass::text || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') AS x
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_expenses','public.hotel_guests','public.hotel_maintenance_tickets','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
       AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'con|' || c.conrelid::regclass::text || '|' || c.conname || '|' || pg_get_constraintdef(c.oid) || '|' || c.convalidated::text
      FROM pg_constraint c WHERE c.conrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_expenses','public.hotel_guests','public.hotel_maintenance_tickets','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
    UNION ALL
    SELECT 'idx|' || i.tablename || '|' || i.indexdef FROM pg_indexes i WHERE i.schemaname = 'public'
       AND i.tablename IN ('hotel_assets','hotel_bookings','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms')) q $f$;
-- the same WITHOUT the H005 objects (what H005 must never change)
CREATE FUNCTION pg_temp.t_base() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce(string_agg(x, '#' ORDER BY x), '')) FROM (
    SELECT 'col|' || a.attrelid::regclass::text || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') AS x
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_expenses','public.hotel_guests','public.hotel_maintenance_tickets','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
       AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'con|' || c.conrelid::regclass::text || '|' || c.conname || '|' || pg_get_constraintdef(c.oid) || '|' || c.convalidated::text
      FROM pg_constraint c WHERE c.conrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_expenses','public.hotel_guests','public.hotel_maintenance_tickets','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
       AND c.conname !~ '_same_company_fkey$' AND c.conname !~ '_id_id_company_key$'
    UNION ALL
    SELECT 'idx|' || i.tablename || '|' || i.indexdef FROM pg_indexes i WHERE i.schemaname = 'public'
       AND i.tablename IN ('hotel_assets','hotel_bookings','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms') AND i.indexname !~ '_id_id_company_key$') q $f$;
CREATE FUNCTION pg_temp.t_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE t text; s text; acc text := '';
BEGIN
    FOREACH t IN ARRAY ARRAY['hotel_assets','hotel_bookings','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'] LOOP
        EXECUTE format('SELECT coalesce(string_agg(x::text, %L ORDER BY x::text), %L) FROM public.%I x', '#', '', t) INTO s;
        acc := acc || t || ':' || md5(s) || ';';
    END LOOP;
    RETURN md5(acc);
END $f$;
CREATE FUNCTION pg_temp.expect_err(p_sql text, p_state text, p_constraint text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v_state text; v_con text;
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_con = CONSTRAINT_NAME;
        IF v_state <> p_state OR (p_constraint IS NOT NULL AND v_con IS DISTINCT FROM p_constraint) THEN
            RAISE EXCEPTION 'wrong error: sqlstate %, constraint %, expected % %: %', v_state, v_con, p_state, coalesce(p_constraint, '(any)'), p_sql;
        END IF;
        RETURN;
    END;
    RAISE EXCEPTION 'the statement succeeded but had to fail (expected %): %', p_state, p_sql;
END $f$;

-- Normalise to the "before" state (none of the thirteen objects) -----------------------------------------------------------------------------------
SELECT (pg_temp.t_objs() > 0) AS was_applied \gset
\if :was_applied
\set apply true
\i H005_rollback.sql
\set apply false
\endif
DO $$ BEGIN
    IF pg_temp.t_objs() <> 0 THEN RAISE EXCEPTION 'TEST SETUP: could not reach the before state'; END IF;
    RAISE NOTICE 'PASS T0: starting point is the before state (H002 and H003 applied, none of the thirteen H005 objects exists)';
END $$;

-- Two test companies, a family of parents in each, and the "historical" booking ----------------------------------------------------------------
INSERT INTO companys (company_name) VALUES ('H005 test A'), ('H005 test B');
SELECT id_company AS co_a FROM companys WHERE company_name = 'H005 test A' \gset
SELECT id_company AS co_b FROM companys WHERE company_name = 'H005 test B' \gset
INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H5-A1', 'X', 1, :co_a), ('H5-A2', 'X', 1, :co_a), ('H5-B1', 'X', 1, :co_b);
SELECT id AS rA FROM hotel_rooms WHERE room_number = 'H5-A1' AND id_company = :co_a \gset
SELECT id AS rA2 FROM hotel_rooms WHERE room_number = 'H5-A2' AND id_company = :co_a \gset
SELECT id AS rB FROM hotel_rooms WHERE room_number = 'H5-B1' AND id_company = :co_b \gset
INSERT INTO hotel_guests (full_name, email, id_company) VALUES ('H5 guest A', 'h5a@example.invalid', :co_a), ('H5 guest B', 'h5b@example.invalid', :co_b);
SELECT id AS gA FROM hotel_guests WHERE email = 'h5a@example.invalid' \gset
SELECT id AS gB FROM hotel_guests WHERE email = 'h5b@example.invalid' \gset
INSERT INTO hotel_room_inspections (room_id, checklist_data, id_company) VALUES (:ra, '{}', :co_a), (:rb, '{}', :co_b);
SELECT id AS iA FROM hotel_room_inspections WHERE room_id = :ra AND id_company = :co_a \gset
SELECT id AS iB FROM hotel_room_inspections WHERE room_id = :rb AND id_company = :co_b \gset
INSERT INTO hotel_expenses (description, amount, category, id_company) VALUES ('H5 exp A', 1, 'X', :co_a), ('H5 exp B', 1, 'X', :co_b);
SELECT id AS eA FROM hotel_expenses WHERE description = 'H5 exp A' \gset
SELECT id AS eB FROM hotel_expenses WHERE description = 'H5 exp B' \gset
INSERT INTO hotel_maintenance_tickets (room_id, id_company) VALUES (:ra, :co_a), (:rb, :co_b);
SELECT id AS tA FROM hotel_maintenance_tickets WHERE room_id = :ra AND id_company = :co_a \gset
SELECT id AS tB FROM hotel_maintenance_tickets WHERE room_id = :rb AND id_company = :co_b \gset
-- the historical booking: a booking of company B whose room belongs to company A (the guest is of company B, so only the room link crosses companies)
INSERT INTO hotel_bookings (room_id, guest_id, check_in, check_out, id_company) VALUES (:ra, :gb, now(), now() + interval '1 day', :co_b);
SELECT id AS hist FROM hotel_bookings WHERE room_id = :ra AND guest_id = :gb AND id_company = :co_b \gset
-- the live allowance: how many bookings point to a room of another company (the stand-in may carry one more of its own)
SELECT count(*) AS allow_br FROM hotel_bookings c JOIN hotel_rooms p ON p.id = c.room_id WHERE c.id_company <> p.id_company \gset
\set allow_bookings_room :allow_br
SELECT count(*) AS other_cross FROM (
  SELECT 1 FROM hotel_bookings c JOIN hotel_guests p ON p.id = c.guest_id WHERE c.id_company <> p.id_company
  UNION ALL SELECT 1 FROM hotel_room_inspections c JOIN hotel_rooms p ON p.id = c.room_id WHERE c.id_company <> p.id_company
  UNION ALL SELECT 1 FROM hotel_assets c JOIN hotel_rooms p ON p.id = c.current_room_id WHERE c.id_company <> p.id_company
  UNION ALL SELECT 1 FROM hotel_maintenance_tickets c JOIN hotel_rooms p ON p.id = c.room_id WHERE c.id_company <> p.id_company
  UNION ALL SELECT 1 FROM hotel_maintenance_tickets c JOIN hotel_room_inspections p ON p.id = c.inspection_id WHERE c.id_company <> p.id_company
  UNION ALL SELECT 1 FROM hotel_maintenance_tickets c JOIN hotel_expenses p ON p.id = c.expense_id WHERE c.id_company <> p.id_company
  UNION ALL SELECT 1 FROM hotel_expenses c JOIN hotel_maintenance_tickets p ON p.id = c.maintenance_ticket_id WHERE c.id_company <> p.id_company) q \gset
SELECT (:other_cross = 0) AS ok \gset
\if :ok
\else
DO $$ BEGIN RAISE EXCEPTION 'TEST SETUP: this database already has cross-company rows in a relationship other than bookings-room; use a fresh disposable database'; END $$;
\endif

SELECT set_config('h005t.full0', pg_temp.t_full(), false) AS full0, set_config('h005t.base0', pg_temp.t_base(), false) AS base0, set_config('h005t.fp0', pg_temp.t_fp(), false) AS fp0,
       set_config('h005t.hist_id', :'hist', false) AS hist_id, set_config('h005t.co_a', :'co_a', false) AS co_a;
-- the v5 "Get" query (workflows/06-dynamic-crud-engine/v5/v5-crud.json, node Get; used when a model is auto-registered), run for the seven child tables, BEFORE H005
CREATE TEMP TABLE h5_meta0 AS
  SELECT c.table_name::text AS t, c.column_name::text AS col, c.data_type::text AS dt, kcu.table_name::text AS ft, kcu.column_name::text AS fc
    FROM information_schema.columns c LEFT JOIN information_schema.key_column_usage kcu
      ON c.table_name = kcu.table_name AND c.column_name = kcu.column_name AND kcu.position_in_unique_constraint IS NOT NULL
   WHERE c.table_name IN ('hotel_assets','hotel_bookings','hotel_expenses','hotel_maintenance_tickets','hotel_room_inspections');

-- T1: a dry run changes nothing and prints the counts; it needs no allowance ---------------------------------------------------------------------
SAVEPOINT s1;
\unset allow_bookings_room
\i H005_composite_company_fks.sql
\set allow_bookings_room :allow_br
\i H005_composite_company_fks.sql
DO $$ BEGIN
    IF pg_temp.t_full() <> current_setting('h005t.full0') OR pg_temp.t_fp() <> current_setting('h005t.fp0') OR pg_temp.t_objs() <> 0 THEN RAISE EXCEPTION 'FAIL T1: the dry run changed something'; END IF;
    RAISE NOTICE 'PASS T1: dry run (with and without the allowance) changed neither the structure nor the data';
END $$;

-- T2: a rehearsal runs the FULL path (13 objects inside) and leaves nothing behind after the rollback ------------------------------------------------
SAVEPOINT s2;
\set rehearse true
\i H005_composite_company_fks.sql
\set rehearse false
SELECT (pg_temp.t_objs() = 13) AS rehearsal_was_full \gset
ROLLBACK TO SAVEPOINT s2;
DO $$ BEGIN
    IF pg_temp.t_full() <> current_setting('h005t.full0') OR pg_temp.t_fp() <> current_setting('h005t.fp0') OR pg_temp.t_objs() <> 0 THEN RAISE EXCEPTION 'FAIL T2: the rehearsal left something behind'; END IF;
    RAISE NOTICE 'PASS T2: rehearsal rolled back completely';
END $$;
\if :rehearsal_was_full
DO $$ BEGIN RAISE NOTICE 'PASS T2b: inside the rehearsal transaction the thirteen objects existed (full path)'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T2b: the rehearsal did not run the full path'; END $$;
\endif

-- T3: apply and rehearse together abort -------------------------------------------------------------------------------------------------
\set ON_ERROR_STOP off
SAVEPOINT s3;
\set apply true
\set rehearse true
\i H005_composite_company_fks.sql
\set e_both :ERROR
\set m_both :LAST_ERROR_MESSAGE
\set apply false
\set rehearse false
ROLLBACK TO SAVEPOINT s3;
\set ON_ERROR_STOP on
SELECT (:'e_both' = 'true' AND :'m_both' LIKE '%cannot be combined%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T3: apply=true together with rehearse=true aborts'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T3: apply and rehearse together were accepted'; END $$;
\endif

-- T4: the allowance is explicit and exact (each case in its own savepoint; the message is checked, and nothing may have changed) ---------------------
\set ON_ERROR_STOP off
-- T4a: apply without the allowance
SAVEPOINT s4a;
\unset allow_bookings_room
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
\set allow_bookings_room :allow_br
ROLLBACK TO SAVEPOINT s4a;
SELECT (:'e' = 'true' AND :'m' LIKE '%allow_bookings_room=<n> is required%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4a: an apply without the explicit allowance refuses to run'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4a'; END $$;
\endif
-- T4b: the allowance is too high
SAVEPOINT s4b;
SELECT (:allow_br + 1) AS wrong \gset
\set allow_bookings_room :wrong
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
\set allow_bookings_room :allow_br
ROLLBACK TO SAVEPOINT s4b;
SELECT (:'e' = 'true' AND :'m' LIKE '%unexpected cross-company rows%bookings_room=%(allowed%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4b: an allowance that differs from the live count (too high) aborts'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4b'; END $$;
\endif
-- T4c: the allowance is too low (zero), while the historical booking exists
SAVEPOINT s4c;
\set allow_bookings_room 0
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
\set allow_bookings_room :allow_br
ROLLBACK TO SAVEPOINT s4c;
SELECT (:'e' = 'true' AND :'m' LIKE '%unexpected cross-company rows%bookings_room=%(allowed 0)%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4c: allowance 0 aborts while the historical booking exists'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4c'; END $$;
\endif
-- T4d: a non-numeric allowance
SAVEPOINT s4d;
\set allow_bookings_room abc
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
\set allow_bookings_room :allow_br
ROLLBACK TO SAVEPOINT s4d;
SELECT (:'e' = 'true' AND :'m' LIKE '%non-negative integer%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4d: a non-numeric allowance aborts'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4d'; END $$;
\endif
-- T4e: a NEW cross-company row in another relationship (an asset of A in a room of B) aborts even with the correct allowance
SAVEPOINT s4e;
INSERT INTO hotel_assets (name, current_room_id, id_company) VALUES ('H5 cross asset', :rb, :co_a);
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4e;
SELECT (:'e' = 'true' AND :'m' LIKE '%assets_room=1 (allowed 0)%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4e: a cross-company row in any other relationship aborts (names the relationship)'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4e'; END $$;
\endif
-- T4f: a second cross-company BOOKING-ROOM row aborts (the allowance is exact, not "at most")
SAVEPOINT s4f;
INSERT INTO hotel_bookings (room_id, guest_id, check_in, check_out, id_company) VALUES (:rb, :ga, now(), now(), :co_a);
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4f;
SELECT (:'e' = 'true' AND :'m' LIKE '%bookings_room=%(allowed%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4f: a second cross-company booking aborts'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4f'; END $$;
\endif

-- T5: structural preconditions fail closed -------------------------------------------------------------------------------------------------------------
-- T5a: H003 is not applied
SAVEPOINT s5a;
ALTER TABLE hotel_rooms ADD CONSTRAINT hotel_rooms_room_number_key UNIQUE (room_number);
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s5a;
SELECT (:'e' = 'true' AND :'m' LIKE '%H003 is not applied%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T5a: H003 not applied aborts'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T5a'; END $$;
\endif
-- T5b: H002 is not applied (a per-company constraint is missing)
SAVEPOINT s5b;
ALTER TABLE hotel_guests DROP CONSTRAINT hotel_guests_company_email_key;
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s5b;
SELECT (:'e' = 'true' AND :'m' LIKE '%H002 is not applied%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T5b: H002 not applied aborts'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T5b'; END $$;
\endif
-- T5c: a nullable id_company on a child
SAVEPOINT s5c;
ALTER TABLE hotel_assets ALTER COLUMN id_company DROP NOT NULL;
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s5c;
SELECT (:'e' = 'true' AND :'m' LIKE '%nullable%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T5c: a nullable id_company aborts'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T5c'; END $$;
\endif
-- T5d: the existing single-column foreign key is missing
SAVEPOINT s5d;
ALTER TABLE hotel_room_inspections DROP CONSTRAINT hotel_room_inspections_room_id_fkey;
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s5d;
SELECT (:'e' = 'true' AND :'m' LIKE '%existing single-column foreign key%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T5d: a missing single-column foreign key aborts'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T5d'; END $$;
\endif
-- T5e: a constraint with an H005 name but another definition
SAVEPOINT s5e;
ALTER TABLE hotel_rooms ADD CONSTRAINT hotel_rooms_id_id_company_key UNIQUE (id);
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s5e;
SELECT (:'e' = 'true' AND :'m' LIKE '%different definition%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T5e: an H005-named constraint with another definition aborts'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T5e'; END $$;
\endif
-- T5f: an H005-named foreign key with the wrong validation state (a VALID one where NOT VALID is expected)
SAVEPOINT s5f;
ALTER TABLE hotel_guests ADD CONSTRAINT hotel_guests_id_id_company_key UNIQUE (id, id_company);
ALTER TABLE hotel_bookings ADD CONSTRAINT hotel_bookings_guest_same_company_fkey FOREIGN KEY (guest_id, id_company) REFERENCES hotel_guests (id, id_company) NOT VALID;
\set apply true
\i H005_composite_company_fks.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s5f;
SELECT (:'e' = 'true' AND :'m' LIKE '%another validation state%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T5f: an H005-named foreign key in the wrong validation state aborts'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T5f'; END $$;
\endif
\set ON_ERROR_STOP on
DO $$ BEGIN
    IF pg_temp.t_full() <> current_setting('h005t.full0') OR pg_temp.t_objs() <> 0 THEN RAISE EXCEPTION 'FAIL T4/T5: a refused apply left the database changed'; END IF;
    RAISE NOTICE 'PASS T5: after every refused apply the structure and the data are exactly as before';
END $$;

-- T6: apply: 5 unique constraints, 8 composite foreign keys, 7 valid and 1 not valid; structure and data unchanged ------------------------------------
SAVEPOINT s6;
\set apply true
\i H005_composite_company_fks.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_objs() <> 13 OR pg_temp.t_fks() <> 8 THEN RAISE EXCEPTION 'FAIL T6: not every object was created'; END IF;
    IF pg_temp.t_valid() <> 7 THEN RAISE EXCEPTION 'FAIL T6: expected 7 valid foreign keys, found %', pg_temp.t_valid(); END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hotel_bookings_room_same_company_fkey' AND convalidated) THEN RAISE EXCEPTION 'FAIL T6: the bookings-room foreign key must NOT be validated'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hotel_bookings_room_same_company_fkey' AND NOT convalidated AND pg_get_constraintdef(oid) LIKE '%NOT VALID') THEN RAISE EXCEPTION 'FAIL T6: the bookings-room foreign key is not NOT VALID'; END IF;
    IF pg_temp.t_base() <> current_setting('h005t.base0') THEN RAISE EXCEPTION 'FAIL T6: the existing structure changed'; END IF;
    IF pg_temp.t_fp() <> current_setting('h005t.fp0') THEN RAISE EXCEPTION 'FAIL T6: data changed'; END IF;
    IF (SELECT count(*) FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype = 'f' AND conname ~ '_fkey$' AND conname !~ 'same_company' AND conrelid::regclass::text LIKE 'hotel%') < 8 THEN RAISE EXCEPTION 'FAIL T6: the existing single-column foreign keys are not all still there'; END IF;
    RAISE NOTICE 'PASS T6: apply created 5 unique constraints and 8 composite foreign keys (7 valid, the bookings-room one NOT VALID); existing structure and data unchanged; single-column foreign keys kept';
END $$;
SELECT set_config('h005t.full_applied', pg_temp.t_full(), false) AS full_applied;

-- T6b: parents of the SAME company are accepted by every one of the eight relationships ---------------------------------------------------------------
SAVEPOINT s6b;
INSERT INTO hotel_bookings (room_id, guest_id, check_in, check_out, id_company) VALUES (:ra, :ga, now(), now(), :co_a);
INSERT INTO hotel_room_inspections (room_id, checklist_data, id_company) VALUES (:ra, '{}', :co_a);
INSERT INTO hotel_assets (name, current_room_id, id_company) VALUES ('H5 asset A', :ra, :co_a);
INSERT INTO hotel_maintenance_tickets (room_id, inspection_id, expense_id, id_company) VALUES (:ra, :ia, :ea, :co_a);
INSERT INTO hotel_expenses (description, amount, category, maintenance_ticket_id, id_company) VALUES ('H5 exp A2', 1, 'X', :ta, :co_a);
-- a NULL parent column still passes (MATCH SIMPLE): a booking without a room, an asset without a room
INSERT INTO hotel_bookings (room_id, guest_id, check_in, check_out, id_company) VALUES (NULL, :ga, now(), now(), :co_a);
INSERT INTO hotel_bookings (room_id, guest_id, check_in, check_out, id_company) VALUES (:ra, NULL, now(), now(), :co_a);
INSERT INTO hotel_assets (name, current_room_id, id_company) VALUES ('H5 asset no room', NULL, :co_a);
DO $$ BEGIN RAISE NOTICE 'PASS T6b: same-company parents are accepted on all eight relationships, and a NULL parent column still passes'; END $$;
ROLLBACK TO SAVEPOINT s6b;

-- T6c: a parent of ANOTHER company fails with 23503 and the name of the composite constraint, on each of the eight relationships -----------------------
SAVEPOINT s6c;
INSERT INTO hotel_assets (name, current_room_id, id_company) VALUES ('H5 asset A', :ra, :co_a);
SELECT pg_temp.expect_err(format('INSERT INTO hotel_bookings (room_id, guest_id, check_in, check_out, id_company) VALUES (%s, %s, now(), now(), %s)', :rb, :ga, :co_a), '23503', 'hotel_bookings_room_same_company_fkey');
SELECT pg_temp.expect_err(format('INSERT INTO hotel_bookings (room_id, guest_id, check_in, check_out, id_company) VALUES (%s, %s, now(), now(), %s)', :ra, :gb, :co_a), '23503', 'hotel_bookings_guest_same_company_fkey');
SELECT pg_temp.expect_err(format('INSERT INTO hotel_room_inspections (room_id, checklist_data, id_company) VALUES (%s, ''{}'', %s)', :rb, :co_a), '23503', 'hotel_room_inspections_room_same_company_fkey');
SELECT pg_temp.expect_err(format('INSERT INTO hotel_assets (name, current_room_id, id_company) VALUES (''H5 x'', %s, %s)', :rb, :co_a), '23503', 'hotel_assets_room_same_company_fkey');
SELECT pg_temp.expect_err(format('INSERT INTO hotel_maintenance_tickets (room_id, id_company) VALUES (%s, %s)', :rb, :co_a), '23503', 'hotel_maintenance_tickets_room_same_company_fkey');
SELECT pg_temp.expect_err(format('INSERT INTO hotel_maintenance_tickets (room_id, inspection_id, id_company) VALUES (%s, %s, %s)', :ra, :ib, :co_a), '23503', 'hotel_maintenance_tickets_inspection_same_company_fkey');
SELECT pg_temp.expect_err(format('INSERT INTO hotel_maintenance_tickets (room_id, expense_id, id_company) VALUES (%s, %s, %s)', :ra, :eb, :co_a), '23503', 'hotel_maintenance_tickets_expense_same_company_fkey');
SELECT pg_temp.expect_err(format('INSERT INTO hotel_expenses (description, amount, category, maintenance_ticket_id, id_company) VALUES (''H5 x'', 1, ''X'', %s, %s)', :tb, :co_a), '23503', 'hotel_expenses_ticket_same_company_fkey');
-- an UPDATE that changes the key to a parent of another company fails as well
SELECT pg_temp.expect_err(format('UPDATE hotel_assets SET current_room_id = %s WHERE id_company = %s', :rb, :co_a), '23503', NULL);
DO $$ BEGIN RAISE NOTICE 'PASS T6c: a parent of another company is refused (23503, composite constraint name) on all eight relationships, for inserts and for key-changing updates'; END $$;
ROLLBACK TO SAVEPOINT s6c;

-- T6d: THE HISTORICAL BOOKING stays present and updatable; a change of its keys to a cross-company value fails; it is never validated ----------------
SAVEPOINT s6d;
-- NOTE: the proof that an UPDATE which leaves room_id and id_company unchanged SUCCEEDS on the historical booking cannot run in this single transaction: PostgreSQL re-checks
-- a not-valid foreign key for a row that was inserted by the CURRENT transaction, whatever the update changes, and this fixture row is written here. The real historical row was
-- written long ago, so that proof runs in PART 2 below, on COMMITTED rows (needs the extra sandbox setting h005.sandbox_commit=yes), and on the restored copy of the runbook.
SELECT pg_temp.expect_err(format('UPDATE hotel_bookings SET room_id = %s WHERE id = %s', :ra2, :hist), '23503', 'hotel_bookings_room_same_company_fkey');
SELECT pg_temp.expect_err(format('UPDATE hotel_bookings SET room_id = %s, id_company = %s WHERE id = %s', :ra2, :co_a, :hist), '23503', NULL);
SELECT pg_temp.expect_err('ALTER TABLE hotel_bookings VALIDATE CONSTRAINT hotel_bookings_room_same_company_fkey', '23503', NULL);
DO $$ BEGIN
    IF (SELECT count(*) FROM hotel_bookings WHERE id = current_setting('h005t.hist_id')::int AND room_id IS NOT NULL) <> 1 THEN RAISE EXCEPTION 'FAIL T6d: the historical booking is gone'; END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hotel_bookings_room_same_company_fkey' AND convalidated) THEN RAISE EXCEPTION 'FAIL T6d: the constraint got validated'; END IF;
    RAISE NOTICE 'PASS T6d2: a change of the historical booking to a cross-company key fails (23503); VALIDATE is refused while it exists; the booking is still present and the constraint still NOT VALID';
END $$;
ROLLBACK TO SAVEPOINT s6d;

-- T6e: the v5 auto-registration metadata path (information_schema.key_column_usage) with the composite foreign keys present ---------------------------------
CREATE TEMP TABLE h5_meta1 AS
  SELECT c.table_name::text AS t, c.column_name::text AS col, c.data_type::text AS dt, kcu.table_name::text AS ft, kcu.column_name::text AS fc
    FROM information_schema.columns c LEFT JOIN information_schema.key_column_usage kcu
      ON c.table_name = kcu.table_name AND c.column_name = kcu.column_name AND kcu.position_in_unique_constraint IS NOT NULL
   WHERE c.table_name IN ('hotel_assets','hotel_bookings','hotel_expenses','hotel_maintenance_tickets','hotel_room_inspections');
DO $$
DECLARE n_added bigint; n_dups bigint; n_lost bigint; n_cols0 bigint; n_cols1 bigint; n_new_cols bigint; n_bad bigint; n_nofk_dups bigint;
BEGIN
    SELECT count(DISTINCT (t, col)) INTO n_cols0 FROM h5_meta0;
    SELECT count(DISTINCT (t, col)) INTO n_cols1 FROM h5_meta1;
    IF n_cols0 <> n_cols1 THEN RAISE EXCEPTION 'FAIL T6e: the set of columns the query returns changed (% before, % after)', n_cols0, n_cols1; END IF;
    -- every (column, foreign table, foreign column) row of the "before" result is still in the "after" result
    SELECT count(*) INTO n_lost FROM (SELECT t, col, dt, ft, fc FROM h5_meta0 EXCEPT SELECT t, col, dt, ft, fc FROM h5_meta1) q;
    IF n_lost <> 0 THEN RAISE EXCEPTION 'FAIL T6e: % row(s) of the metadata disappeared', n_lost; END IF;
    -- rows that are NEW: only for the columns that now belong to a composite foreign key, and only toward the parent tables and their id / id_company
    SELECT count(*) INTO n_added FROM (SELECT t, col, dt, ft, fc FROM h5_meta1 EXCEPT SELECT t, col, dt, ft, fc FROM h5_meta0) q;
    SELECT count(*) INTO n_bad FROM (SELECT t, col, dt, ft, fc FROM h5_meta1 EXCEPT SELECT t, col, dt, ft, fc FROM h5_meta0) q
     WHERE NOT (q.col IN ('room_id','guest_id','current_room_id','inspection_id','expense_id','maintenance_ticket_id','id_company')
                AND q.ft IN ('hotel_rooms','hotel_guests','hotel_room_inspections','hotel_expenses','hotel_maintenance_tickets') AND q.fc IN ('id','id_company'));
    IF n_bad <> 0 THEN RAISE EXCEPTION 'FAIL T6e: % unexpected new metadata row(s)', n_bad; END IF;
    -- the query returns one row per (column, foreign key); a composite key repeats the rows of its columns. Count the extra DUPLICATE rows (the foreign_table / foreign_column the query reports are those of the child itself)
    SELECT (SELECT count(*) FROM h5_meta1) - (SELECT count(*) FROM h5_meta0) INTO n_dups;
    -- a column that has no foreign key at all is still returned exactly once
    SELECT count(*) INTO n_nofk_dups FROM (SELECT t, col FROM h5_meta1 WHERE ft IS NULL GROUP BY t, col HAVING count(*) > 1) q;
    IF n_nofk_dups <> 0 THEN RAISE EXCEPTION 'FAIL T6e: a column without a foreign key is returned more than once'; END IF;
    RAISE NOTICE 'PASS T6e: v5 metadata path: the set of columns and every distinct row of the earlier result are unchanged (% new distinct row(s)); the query returns % extra DUPLICATE row(s), only for composite-key columns (informational: the auto-registration path, which only runs for an unregistered model, would list those columns more than once)', n_added, n_dups;
END $$;
DROP TABLE h5_meta1;

-- T7: idempotent: a second apply says "already applied" and changes nothing --------------------------------------------------------------------------------
SELECT pg_temp.t_full() AS full_before_2nd, pg_temp.t_fp() AS fp_before_2nd \gset
\set apply true
\i H005_composite_company_fks.sql
\set apply false
SELECT (coalesce(current_setting('h005.noop', true), '') = 'true' AND pg_temp.t_full() = :'full_before_2nd' AND pg_temp.t_fp() = :'fp_before_2nd') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T7: a second apply is a no-op (already applied)'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T7'; END $$;
\endif

-- T8: partial state: with one foreign key missing the apply adds only that one ---------------------------------------------------------------------------
SAVEPOINT s8;
ALTER TABLE hotel_assets DROP CONSTRAINT hotel_assets_room_same_company_fkey;
\set apply true
\i H005_composite_company_fks.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_full() <> current_setting('h005t.full_applied') THEN RAISE EXCEPTION 'FAIL T8: the apply from a partial state did not restore the full set'; END IF;
    RAISE NOTICE 'PASS T8: from a partial state the apply added the missing foreign key and nothing else';
END $$;
ROLLBACK TO SAVEPOINT s8;

-- T9: rollback (dry run, rehearsal, apply): drops only the H005 objects, no row touched, structure identical to before H005 ----------------------------
\i H005_rollback.sql
DO $$ BEGIN IF pg_temp.t_objs() <> 13 THEN RAISE EXCEPTION 'FAIL T9a: the rollback dry run changed something'; END IF; RAISE NOTICE 'PASS T9a: rollback dry run changed nothing'; END $$;
SAVEPOINT s9;
\set rehearse true
\i H005_rollback.sql
\set rehearse false
SELECT (pg_temp.t_objs() = 0) AS rb_rehearsal_was_full \gset
ROLLBACK TO SAVEPOINT s9;
\if :rb_rehearsal_was_full
DO $$ BEGIN IF pg_temp.t_objs() <> 13 THEN RAISE EXCEPTION 'FAIL T9b'; END IF; RAISE NOTICE 'PASS T9b: rollback rehearsal ran the full path and was rolled back'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T9b: the rollback rehearsal did not run the full path'; END $$;
\endif
INSERT INTO hotel_guests (full_name, email, id_company) VALUES ('H5 written while applied', 'h5w@example.invalid', :co_a);
\set apply true
\i H005_rollback.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_objs() <> 0 THEN RAISE EXCEPTION 'FAIL T9c: an H005 object is still present'; END IF;
    IF pg_temp.t_base() <> current_setting('h005t.base0') THEN RAISE EXCEPTION 'FAIL T9c: the existing structure changed'; END IF;
    IF pg_temp.t_full() <> current_setting('h005t.full0') THEN RAISE EXCEPTION 'FAIL T9c: the structure differs from before H005'; END IF;
    IF (SELECT count(*) FROM hotel_guests WHERE email = 'h5w@example.invalid' AND id_company = current_setting('h005t.co_a')::int) <> 1 THEN RAISE EXCEPTION 'FAIL T9c: a row written while H005 was applied changed or disappeared'; END IF;
    IF (SELECT count(*) FROM hotel_bookings WHERE id = current_setting('h005t.hist_id')::int) <> 1 THEN RAISE EXCEPTION 'FAIL T9c: the historical booking is gone'; END IF;
    RAISE NOTICE 'PASS T9c: the rollback dropped the thirteen H005 objects only; the structure equals the one before H005; no row was touched';
END $$;
\set apply true
\i H005_rollback.sql
\set apply false
SELECT (coalesce(current_setting('h005.noop', true), '') = 'true' AND pg_temp.t_objs() = 0) AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T9d: a second rollback is a no-op'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T9d'; END $$;
\endif
ROLLBACK TO SAVEPOINT s6;

-- T10: the rollback refuses to drop a unique constraint that another foreign key depends on; and it refuses a changed definition -------------------------
\set ON_ERROR_STOP off
SAVEPOINT s10a;
\set apply true
\i H005_composite_company_fks.sql
\set apply false
ALTER TABLE hotel_assets ADD CONSTRAINT t_h005_dependent FOREIGN KEY (id, id_company) REFERENCES hotel_rooms (id, id_company) NOT VALID;
\set apply true
\i H005_rollback.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s10a;
SELECT (:'e' = 'true' AND :'m' LIKE '%other than the eight of H005 depend%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T10a: a foreign key of another origin that depends on a unique constraint aborts the rollback'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T10a'; END $$;
\endif
SAVEPOINT s10b;
ALTER TABLE hotel_assets ADD CONSTRAINT hotel_assets_room_same_company_fkey FOREIGN KEY (current_room_id) REFERENCES hotel_rooms (id);
\set apply true
\i H005_rollback.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s10b;
SELECT (:'e' = 'true' AND :'m' LIKE '%different definition%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T10b: an object with an H005 name but another definition aborts the rollback'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T10b'; END $$;
\endif
\set ON_ERROR_STOP on

-- T11: apply, rollback, apply, rollback ends exactly in the starting state ----------------------------------------------------------------------------
SAVEPOINT s11;
\set apply true
\i H005_composite_company_fks.sql
\i H005_rollback.sql
\i H005_composite_company_fks.sql
\i H005_rollback.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_full() <> current_setting('h005t.full0') OR pg_temp.t_fp() <> current_setting('h005t.fp0') OR pg_temp.t_objs() <> 0 THEN RAISE EXCEPTION 'FAIL T11'; END IF;
    RAISE NOTICE 'PASS T11: apply, rollback, apply, rollback ends exactly in the starting state';
END $$;
ROLLBACK TO SAVEPOINT s11;

ROLLBACK;
\echo '*** H005 tests, PART 1 (one transaction) finished; everything rolled back ***'

-- PART 2: the historical booking on COMMITTED rows (disposable sandbox only) ----------------------------------------------------------------------------
-- It COMMITS its own fixture rows (two test companies, a few rooms and guests, one historical-shaped booking) and H005 itself, proves the behaviour that a single
-- transaction cannot prove, then rolls H005 back and removes ONLY the fixture rows it created (by id). It runs only if the session carries BOTH
-- h005.sandbox=yes and h005.sandbox_commit=yes AND the hotel tables already exist with H002 and H003 applied; otherwise it says "skipped".
SELECT (coalesce(current_setting('h005.sandbox', true), '') = 'yes' AND coalesce(current_setting('h005.sandbox_commit', true), '') = 'yes') AS p2_allowed,
       (to_regclass('public.hotel_rooms') IS NOT NULL AND to_regclass('public.hotel_maintenance_tickets') IS NOT NULL) AS p2_tables \gset
\if :p2_allowed
\if :p2_tables
SELECT ((SELECT count(*) FROM pg_constraint WHERE contype = 'u' AND conname IN ('hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key')) = 3
        AND (SELECT count(*) FROM pg_constraint WHERE contype = 'u' AND conname IN ('hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key')) = 0) AS p2_ready \gset
\if :p2_ready
CREATE FUNCTION pg_temp.expect_err(p_sql text, p_state text, p_constraint text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v_state text; v_con text;
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_con = CONSTRAINT_NAME;
        IF v_state <> p_state OR (p_constraint IS NOT NULL AND v_con IS DISTINCT FROM p_constraint) THEN
            RAISE EXCEPTION 'wrong error: sqlstate %, constraint %, expected % %: %', v_state, v_con, p_state, coalesce(p_constraint, '(any)'), p_sql;
        END IF;
        RETURN;
    END;
    RAISE EXCEPTION 'the statement succeeded but had to fail (expected %): %', p_state, p_sql;
END $f$;
-- P2-0: H005 absent first (a committed apply from an earlier run would refuse the cross-company fixture row)
BEGIN;
\set apply true
\i H005_rollback.sql
\set apply false
COMMIT;
-- P2-1: committed fixture
BEGIN;
INSERT INTO companys (company_name) VALUES ('H005 committed A'), ('H005 committed B');
SELECT id_company AS p2_a FROM companys WHERE company_name = 'H005 committed A' ORDER BY id_company DESC LIMIT 1 \gset
SELECT id_company AS p2_b FROM companys WHERE company_name = 'H005 committed B' ORDER BY id_company DESC LIMIT 1 \gset
INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H5C-A1', 'X', 1, :p2_a), ('H5C-A2', 'X', 1, :p2_a);
INSERT INTO hotel_guests (full_name, email, id_company) VALUES ('H5C guest B', 'h5c-b@example.invalid', :p2_b);
SELECT id AS p2_ra FROM hotel_rooms WHERE room_number = 'H5C-A1' AND id_company = :p2_a \gset
SELECT id AS p2_ra2 FROM hotel_rooms WHERE room_number = 'H5C-A2' AND id_company = :p2_a \gset
SELECT id AS p2_gb FROM hotel_guests WHERE email = 'h5c-b@example.invalid' AND id_company = :p2_b \gset
INSERT INTO hotel_bookings (room_id, guest_id, check_in, check_out, id_company) VALUES (:p2_ra, :p2_gb, now(), now() + interval '1 day', :p2_b);
SELECT id AS p2_hist FROM hotel_bookings WHERE room_id = :p2_ra AND guest_id = :p2_gb AND id_company = :p2_b \gset
COMMIT;
-- P2-3: apply (committed) with the exact live allowance
SELECT count(*) AS p2_allow FROM hotel_bookings c JOIN hotel_rooms p ON p.id = c.room_id WHERE c.id_company <> p.id_company \gset
\set allow_bookings_room :p2_allow
\set ON_ERROR_STOP off
BEGIN;
\set apply true
\i H005_composite_company_fks.sql
\set apply false
COMMIT;
\set ON_ERROR_STOP on
SELECT (SELECT count(*) FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND (conname ~ '_same_company_fkey$' OR conname ~ '_id_id_company_key$')) = 13 AS p2_applied \gset
\if :p2_applied
-- P2-3: on COMMITTED rows, in transactions that end in ROLLBACK
BEGIN;
UPDATE hotel_bookings SET check_out = check_out + interval '1 hour' WHERE id = :p2_hist;
DO $$ BEGIN RAISE NOTICE 'PASS P2a1: on a COMMITTED historical booking, a plain UPDATE that leaves room_id and id_company unchanged succeeds'; END $$;
ROLLBACK;
-- (a second statement on the same row in the SAME transaction would be re-checked by PostgreSQL, so the upsert path runs in its own transaction)
BEGIN;
INSERT INTO hotel_bookings (id, room_id, guest_id, check_in, check_out, id_company)
  SELECT id, room_id, guest_id, check_in, check_out + interval '1 hour', id_company FROM hotel_bookings WHERE id = :p2_hist
  ON CONFLICT (id) DO UPDATE SET check_out = EXCLUDED.check_out;
DO $$ BEGIN RAISE NOTICE 'PASS P2a2: on a COMMITTED historical booking, the v5 insert-as-upsert path with unchanged room_id and id_company succeeds'; END $$;
ROLLBACK;
BEGIN;
SELECT pg_temp.expect_err(format('UPDATE hotel_bookings SET room_id = %s WHERE id = %s', :p2_ra2, :p2_hist), '23503', 'hotel_bookings_room_same_company_fkey');
DO $$ BEGIN RAISE NOTICE 'PASS P2b: on the committed historical booking, changing room_id to a room of ANOTHER company fails (23503, hotel_bookings_room_same_company_fkey)'; END $$;
ROLLBACK;
BEGIN;
SELECT pg_temp.expect_err('ALTER TABLE hotel_bookings VALIDATE CONSTRAINT hotel_bookings_room_same_company_fkey', '23503', NULL);
DO $$ BEGIN RAISE NOTICE 'PASS P2c: VALIDATE of the bookings-room constraint is refused while the historical booking exists'; END $$;
ROLLBACK;
SELECT (SELECT count(*) FROM hotel_bookings WHERE id = :p2_hist) = 1 AS p2_present,
       (SELECT NOT convalidated FROM pg_constraint WHERE conname = 'hotel_bookings_room_same_company_fkey') AS p2_notvalid \gset
\if :p2_present
\if :p2_notvalid
DO $$ BEGIN RAISE NOTICE 'PASS P2d: the historical booking is still present and the constraint is still NOT VALID'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL P2d: the constraint got validated'; END $$;
\endif
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL P2d: the historical booking is gone'; END $$;
\endif
\else
DO $$ BEGIN RAISE NOTICE 'P2 SKIPPED: the apply did not go through in this sandbox (it holds other cross-company rows); see the messages above'; END $$;
\endif
-- P2-4: clean up: H005 off again, then ONLY the fixture rows created above (by id), in this disposable sandbox
BEGIN;
\set apply true
\i H005_rollback.sql
\set apply false
DELETE FROM hotel_bookings WHERE id = :p2_hist;
DELETE FROM hotel_guests WHERE id = :p2_gb;
DELETE FROM hotel_rooms WHERE id IN (:p2_ra, :p2_ra2);
DELETE FROM companys WHERE id_company IN (:p2_a, :p2_b);
COMMIT;
\echo '*** H005 tests, PART 2 (committed rows, disposable sandbox) finished; its fixture rows were removed ***'
\else
\echo 'P2 SKIPPED: H002 and H003 must already be applied (committed) in this sandbox'
\endif
\else
\echo 'P2 SKIPPED: the hotel tables do not exist as committed tables in this sandbox'
\endif
\else
\echo 'P2 SKIPPED: PART 2 commits fixture rows; it needs the extra setting h005.sandbox_commit=yes (PGOPTIONS=''-c h005.sandbox=yes -c h005.sandbox_commit=yes'')'
\endif
\echo '*** H005 tests finished ***'
