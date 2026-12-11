-- H002_tests.sql: tests for H002_id_company_constraints.sql and H002_rollback.sql. Run ONLY against a disposable database. It refuses to run unless the session carries
-- an explicit sandbox setting (allowlist guard below). Everything runs in ONE transaction and ends in ROLLBACK, so the database is left exactly as it was found.
-- If the hotel tables do not exist it creates a MINIMAL stand-in inside the transaction (only the columns the batch touches or the tests need; the names of the
-- existing constraints and indexes mirror production). If they exist (a prepared sandbox) it uses them and adds its own rows, which are rolled back too.
-- If batch 1 is already applied when it starts, it first runs the rollback script inside the transaction to get to the "before" state.
-- Run from this folder:  PGOPTIONS='-c h002.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H002_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
BEGIN;

-- Guard: fail-closed ALLOWLIST. The tests run only when the session carries an explicit setting that a disposable sandbox sets on purpose, for example
--   PGOPTIONS='-c h002.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H002_tests.sql
-- Without it they abort before doing anything. The production procedure (H002_RUNBOOK.md) never sets it.
DO $$ BEGIN
    IF coalesce(current_setting('h002.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h002.sandbox=yes). These tests are for a disposable database only.';
    END IF;
    RAISE NOTICE 'PASS T-1: the explicit sandbox setting is present';
END $$;

-- Stand-in structure when the hotel tables are absent ---------------------------------------------------------------------------------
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
-- the second booking belongs to company 3 and points to a room of company 1 (a cross-company link): the batch must leave it alone
INSERT INTO hotel_bookings (room_id, guest_id, check_in, check_out, id_company) VALUES (1, 1, now(), now() + interval '1 day', 1), (2, 5, now(), now() + interval '2 days', 3);
INSERT INTO hotel_assets (name, current_room_id, id_company) VALUES ('Asset', 1, 1);
INSERT INTO hotel_room_inspections (room_id, checklist_data, id_company) VALUES (1, '{}', 1);
INSERT INTO hotel_expenses (description, amount, category, id_company) VALUES ('Expense', 10, 'X', 1);
INSERT INTO hotel_capital_injections (amount, description, id_company) VALUES (10, 'Capital', 1);
INSERT INTO hotel_maintenance_tickets (room_id, id_company) VALUES (1, 1);
\endif

-- Helpers -------------------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION pg_temp.t_state() RETURNS text LANGUAGE sql AS $f$
  SELECT CASE WHEN a = 5 AND b = 5 AND c = 7 AND nv = 0 AND d = 3 THEN 'applied' WHEN a = 0 AND b = 0 AND c = 0 AND d = 0 THEN 'before' ELSE 'partial' END
  FROM (SELECT
     (SELECT count(*) FROM pg_attribute x WHERE x.attrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
        AND x.attname = 'id_company' AND NOT x.attisdropped AND x.attnotnull) AS a,
     (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('idx_hotel_assets_company','idx_hotel_bookings_company','idx_hotel_capital_injections_company','idx_hotel_expenses_company','idx_hotel_room_inspections_company')) AS b,
     (SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace AND conname IN ('hotel_assets_id_company_fkey','hotel_bookings_id_company_fkey','hotel_capital_injections_id_company_fkey','hotel_expenses_id_company_fkey','hotel_guests_id_company_fkey','hotel_room_inspections_id_company_fkey','hotel_rooms_id_company_fkey')) AS c,
     (SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND NOT convalidated AND connamespace = 'public'::regnamespace AND conname LIKE 'hotel\_%\_id_company_fkey') AS nv,
     (SELECT count(*) FROM pg_constraint WHERE contype = 'u' AND connamespace = 'public'::regnamespace AND conname IN ('hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key')) AS d) s $f$;
-- Fingerprint of the structure. p_all = false leaves out every object H002 creates and the NOT NULL flag, i.e. what H002 must NEVER change.
CREATE FUNCTION pg_temp.t_cat(p_all boolean) RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce(string_agg(x, '#' ORDER BY x), '')) FROM (
    SELECT 'con|' || c.oid || '|' || c.conname || '|' || pg_get_constraintdef(c.oid) || '|' || c.convalidated AS x FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid
      WHERE r.relname LIKE 'hotel\_%' AND r.relnamespace = 'public'::regnamespace
        AND (p_all OR c.conname NOT IN ('hotel_assets_id_company_fkey','hotel_bookings_id_company_fkey','hotel_capital_injections_id_company_fkey','hotel_expenses_id_company_fkey','hotel_guests_id_company_fkey','hotel_room_inspections_id_company_fkey','hotel_rooms_id_company_fkey','hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key'))
    UNION ALL SELECT 'idx|' || i.indexrelid || '|' || pi.indexdef FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid JOIN pg_indexes pi ON pi.indexname = ic.relname AND pi.schemaname = 'public'
      WHERE pi.tablename LIKE 'hotel\_%' AND (p_all OR pi.indexname NOT IN ('idx_hotel_assets_company','idx_hotel_bookings_company','idx_hotel_capital_injections_company','idx_hotel_expenses_company','idx_hotel_room_inspections_company','hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key'))
    UNION ALL SELECT 'col|' || a.attrelid::regclass || '|' || a.attname || '|' || CASE WHEN p_all THEN a.attnotnull::text ELSE '' END || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
      FROM pg_attribute a JOIN pg_class r ON r.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE r.relname LIKE 'hotel\_%' AND r.relnamespace = 'public'::regnamespace AND r.relkind = 'r' AND a.attname = 'id_company' AND NOT a.attisdropped
  ) q $f$;
CREATE FUNCTION pg_temp.t_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE t text; s text; acc text := '';
BEGIN
    FOREACH t IN ARRAY ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'] LOOP
        EXECUTE format('SELECT coalesce(string_agg(x::text, %L ORDER BY x::text), %L) FROM public.%I x', '#', '', t) INTO s;
        acc := acc || t || ':' || md5(s) || ';';
    END LOOP;
    RETURN md5(acc);
END $f$;
-- Runs a statement that must fail with the given SQLSTATE (and constraint name, when given).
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

-- Two test companies (ids from the sequence, rolled back with everything else) ---------------------------------------------------------------
INSERT INTO companys (company_name) VALUES ('H002 test A'), ('H002 test B');
SELECT id_company AS co_a FROM companys WHERE company_name = 'H002 test A' \gset
SELECT id_company AS co_b FROM companys WHERE company_name = 'H002 test B' \gset

-- Normalise to the "before" state ------------------------------------------------------------------------------------------------------
SELECT (pg_temp.t_state() = 'applied') AS was_applied, (pg_temp.t_state() = 'partial') AS was_partial \gset
\if :was_partial
DO $$ BEGIN RAISE EXCEPTION 'TEST SETUP: batch 1 is partially applied in this database; use a fresh disposable database'; END $$;
\endif
\if :was_applied
\set apply true
\i H002_rollback.sql
\set apply false
\endif
DO $$ BEGIN
    IF pg_temp.t_state() <> 'before' THEN RAISE EXCEPTION 'TEST SETUP: could not reach the before state'; END IF;
    RAISE NOTICE 'PASS T0: starting point is the before state';
END $$;
SELECT set_config('h002t.cat0', pg_temp.t_cat(true), false) AS cat0, set_config('h002t.base0', pg_temp.t_cat(false), false) AS base0, set_config('h002t.fp0', pg_temp.t_fp(), false) AS fp0,
       set_config('h002t.co_a', :'co_a', false) AS co_a, set_config('h002t.co_b', :'co_b', false) AS co_b;

-- T1: a dry run changes nothing ---------------------------------------------------------------------------------------------------------
SAVEPOINT s1;
\i H002_id_company_constraints.sql
DO $$ BEGIN
    IF pg_temp.t_cat(true) <> current_setting('h002t.cat0') OR pg_temp.t_fp() <> current_setting('h002t.fp0') OR pg_temp.t_state() <> 'before' THEN RAISE EXCEPTION 'FAIL T1: the dry run changed something'; END IF;
    RAISE NOTICE 'PASS T1: dry run changed neither the structure nor the data';
END $$;

-- T2: a rehearsal runs the FULL path (the state inside is "applied") and leaves nothing behind after the rollback --------------------------------------
SAVEPOINT s2;
\set rehearse true
\i H002_id_company_constraints.sql
\set rehearse false
SELECT pg_temp.t_state() = 'applied' AS rehearsal_was_full \gset
ROLLBACK TO SAVEPOINT s2;
DO $$ BEGIN
    IF pg_temp.t_cat(true) <> current_setting('h002t.cat0') OR pg_temp.t_fp() <> current_setting('h002t.fp0') OR pg_temp.t_state() <> 'before' THEN RAISE EXCEPTION 'FAIL T2: the rehearsal left something behind'; END IF;
    RAISE NOTICE 'PASS T2: rehearsal rolled back completely';
END $$;
\if :rehearsal_was_full
DO $$ BEGIN RAISE NOTICE 'PASS T2b: inside the rehearsal transaction all four parts were applied (full path)'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T2b: the rehearsal did not run the full path'; END $$;
\endif

-- T3: apply and rehearse together abort -------------------------------------------------------------------------------------------------
\set ON_ERROR_STOP off
SAVEPOINT s3;
\set apply true
\set rehearse true
\i H002_id_company_constraints.sql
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

-- T4: preconditions fail closed (each case in its own savepoint; the message is checked) -----------------------------------------------------------
\set ON_ERROR_STOP off
-- T4a: a row with NULL id_company
SAVEPOINT s4a;
INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H2-NULL', 'DOBLE', 1, NULL);
\set apply true
\i H002_id_company_constraints.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4a;
SELECT (:'e' = 'true' AND :'m' LIKE '%have NULL id_company%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4a: a NULL id_company aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4a'; END $$;
\endif
-- T4b: an orphan id_company
SAVEPOINT s4b;
INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H2-ORPHAN', 'DOBLE', 1, 987654);
\set apply true
\i H002_id_company_constraints.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4b;
SELECT (:'e' = 'true' AND :'m' LIKE '%orphan id_company%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4b: an orphan id_company aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4b'; END $$;
\endif
-- T4c: a per-company duplicate (the global constraint is dropped inside the savepoint only to be able to create the duplicate)
SAVEPOINT s4c;
ALTER TABLE hotel_rooms DROP CONSTRAINT hotel_rooms_room_number_key;
INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H2-DUP', 'DOBLE', 1, :co_a), ('H2-DUP', 'DOBLE', 1, :co_a);
\set apply true
\i H002_id_company_constraints.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4c;
SELECT (:'e' = 'true' AND :'m' LIKE '%duplicate group%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4c: a per-company duplicate aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4c'; END $$;
\endif
-- T4d: drift: an expected global constraint is missing
SAVEPOINT s4d;
ALTER TABLE hotel_guests DROP CONSTRAINT hotel_guests_email_unique;
\set apply true
\i H002_id_company_constraints.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4d;
SELECT (:'e' = 'true' AND :'m' LIKE '%expected global constraint%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4d: a missing global constraint (drift) aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4d'; END $$;
\endif
-- T4e: an object with the name H002 would create but another definition
SAVEPOINT s4e;
ALTER TABLE hotel_rooms ADD CONSTRAINT hotel_rooms_company_room_number_key UNIQUE (room_number, id_company);
\set apply true
\i H002_id_company_constraints.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4e;
SELECT (:'e' = 'true' AND :'m' LIKE '%different definition%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4e: an object with an unexpected definition aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4e'; END $$;
\endif
-- T4f: a foreign key on id_company already exists under another name
SAVEPOINT s4f;
ALTER TABLE hotel_rooms ADD CONSTRAINT some_other_fk FOREIGN KEY (id_company) REFERENCES companys(id_company);
\set apply true
\i H002_id_company_constraints.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4f;
SELECT (:'e' = 'true' AND :'m' LIKE '%under another name%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4f: a second foreign key on id_company is refused'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4f'; END $$;
\endif
\set ON_ERROR_STOP on
-- T4g: an earlier interrupted run left a foreign key NOT VALID: the apply validates it and completes
SAVEPOINT s4g;
ALTER TABLE hotel_rooms ADD CONSTRAINT hotel_rooms_id_company_fkey FOREIGN KEY (id_company) REFERENCES companys(id_company) ON UPDATE RESTRICT ON DELETE RESTRICT NOT VALID;
\set apply true
\i H002_id_company_constraints.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_state() <> 'applied' THEN RAISE EXCEPTION 'FAIL T4g: state is % after finishing an interrupted run', pg_temp.t_state(); END IF;
    RAISE NOTICE 'PASS T4g: a NOT VALID foreign key left by an interrupted run is validated and the batch completes';
END $$;
ROLLBACK TO SAVEPOINT s4g;
DO $$ BEGIN IF pg_temp.t_cat(true) <> current_setting('h002t.cat0') THEN RAISE EXCEPTION 'FAIL T4: a precondition case left something behind'; END IF; END $$;

-- T5: APPLY -----------------------------------------------------------------------------------------------------------------------------
\set apply true
\i H002_id_company_constraints.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_state() <> 'applied' THEN RAISE EXCEPTION 'FAIL T5: state is % after apply', pg_temp.t_state(); END IF;
    IF pg_temp.t_fp() <> current_setting('h002t.fp0') THEN RAISE EXCEPTION 'FAIL T5: the data changed'; END IF;
    IF pg_temp.t_cat(false) <> current_setting('h002t.base0') THEN RAISE EXCEPTION 'FAIL T5: an object that H002 must not touch changed (global constraints, indexes, tickets foreign key, defaults)'; END IF;
    RAISE NOTICE 'PASS T5: apply: all four parts present; data fingerprint, global unique constraints, existing indexes, tickets foreign key and defaults unchanged';
END $$;
SELECT set_config('h002t.cat1', pg_temp.t_cat(true), false) AS cat1;

-- T6: NOT NULL (5 tables), foreign key to a company that does not exist (7 tables) ----------------------------------------------------------------
DO $$
DECLARE
    co_a integer := current_setting('h002t.co_a')::integer;
    ins constant text[][] := ARRAY[
      ['hotel_assets',          'INSERT INTO hotel_assets (name, id_company) VALUES (''h2'', %s)'],
      ['hotel_bookings',        'INSERT INTO hotel_bookings (check_in, check_out, id_company) VALUES (now(), now(), %s)'],
      ['hotel_guests',          'INSERT INTO hotel_guests (full_name, id_company) VALUES (''h2'', %s)'],
      ['hotel_room_inspections','INSERT INTO hotel_room_inspections (room_id, checklist_data, id_company) VALUES ((SELECT min(id) FROM hotel_rooms), ''{}'', %s)'],
      ['hotel_rooms',           'INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES (''H2-X'', ''DOBLE'', 1, %s)'],
      ['hotel_expenses',        'INSERT INTO hotel_expenses (description, amount, category, id_company) VALUES (''h2'', 1, ''X'', %s)'],
      ['hotel_capital_injections','INSERT INTO hotel_capital_injections (amount, description, id_company) VALUES (1, ''h2'', %s)']];
    i int; tbl text;
BEGIN
    FOR i IN 1..5 LOOP   -- NOT NULL is new on the first five tables (expenses and capital already had it)
        PERFORM pg_temp.expect_err(format(ins[i][2], 'NULL'), '23502');
    END LOOP;
    FOR i IN 1..7 LOOP
        tbl := ins[i][1];
        PERFORM pg_temp.expect_err(format(ins[i][2], '987654'), '23503', tbl || '_id_company_fkey');
        EXECUTE format(ins[i][2], co_a);   -- and a valid company works
    END LOOP;
    RAISE NOTICE 'PASS T6: NULL id_company is refused on the 5 tables made NOT NULL; a non-existent company is refused by each of the 7 new foreign keys; a valid company still inserts';
END $$;

-- T7: RESTRICT: a company with hotel rows cannot be deleted or renumbered (one throwaway company per table) --------------------------------------------
DO $$
DECLARE
    ins constant text[][] := ARRAY[
      ['hotel_assets',          'INSERT INTO hotel_assets (name, id_company) VALUES (''h2'', %s)'],
      ['hotel_bookings',        'INSERT INTO hotel_bookings (check_in, check_out, id_company) VALUES (now(), now(), %s)'],
      ['hotel_guests',          'INSERT INTO hotel_guests (full_name, id_company) VALUES (''h2'', %s)'],
      ['hotel_room_inspections','INSERT INTO hotel_room_inspections (room_id, checklist_data, id_company) VALUES ((SELECT min(id) FROM hotel_rooms), ''{}'', %s)'],
      ['hotel_rooms',           'INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES (''H2-R'' || %s, ''DOBLE'', 1, %s)'],
      ['hotel_expenses',        'INSERT INTO hotel_expenses (description, amount, category, id_company) VALUES (''h2'', 1, ''X'', %s)'],
      ['hotel_capital_injections','INSERT INTO hotel_capital_injections (amount, description, id_company) VALUES (1, ''h2'', %s)']];
    i int; tbl text; co integer;
BEGIN
    FOR i IN 1..7 LOOP
        tbl := ins[i][1];
        INSERT INTO companys (company_name) VALUES ('H002 restrict ' || tbl) RETURNING id_company INTO co;
        IF tbl = 'hotel_rooms' THEN EXECUTE format(ins[i][2], co, co); ELSE EXECUTE format(ins[i][2], co); END IF;
        PERFORM pg_temp.expect_err(format('DELETE FROM companys WHERE id_company = %s', co), '23503', tbl || '_id_company_fkey');
        PERFORM pg_temp.expect_err(format('UPDATE companys SET id_company = id_company + 500000 WHERE id_company = %s', co), '23503', tbl || '_id_company_fkey');
    END LOOP;
    RAISE NOTICE 'PASS T7: a company that has rows in any of the 7 tables can be neither deleted nor renumbered (RESTRICT)';
END $$;

-- T8: uniqueness. The batch leaves the uniqueness behaviour unchanged for writers: the global constraints still decide. -----------------------------------------------
DO $$
DECLARE co_a integer := current_setting('h002t.co_a')::integer; co_b integer := current_setting('h002t.co_b')::integer;
BEGIN
    INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H2-U1', 'DOBLE', 1, co_a);
    INSERT INTO hotel_guests (full_name, email, doc_id, id_company) VALUES ('h2', 'h2-u1@example.invalid', 'H2-DOC-1', co_a);
    -- still global: the same value in another company fails on the GLOBAL constraint, exactly as before the batch
    PERFORM pg_temp.expect_err(format('INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES (''H2-U1'', ''DOBLE'', 1, %s)', co_b), '23505', 'hotel_rooms_room_number_key');
    PERFORM pg_temp.expect_err(format('INSERT INTO hotel_guests (full_name, email, id_company) VALUES (''h2'', ''h2-u1@example.invalid'', %s)', co_b), '23505', 'hotel_guests_email_unique');
    PERFORM pg_temp.expect_err(format('INSERT INTO hotel_guests (full_name, doc_id, id_company) VALUES (''h2'', ''H2-DOC-1'', %s)', co_b), '23505', 'hotel_guests_doc_id_key');
    -- the existing ON CONFLICT (email) of the public booking engine still works; the future target (id_company, email) works too
    INSERT INTO hotel_guests (full_name, email, id_company) VALUES ('h2 again', 'h2-u1@example.invalid', co_a) ON CONFLICT (email) DO UPDATE SET email = hotel_guests.email;
    INSERT INTO hotel_guests (full_name, email, id_company) VALUES ('h2 again', 'h2-u1@example.invalid', co_a) ON CONFLICT (id_company, email) DO UPDATE SET email = hotel_guests.email;
    RAISE NOTICE 'PASS T8: with the global constraints in place uniqueness behaves as before (cross-company duplicates still fail on the global constraints; ON CONFLICT (email) still works; ON CONFLICT (id_company, email) is available)';
END $$;

-- T9: what the per-company constraints themselves allow and forbid. The global ones are dropped INSIDE a savepoint only, to simulate the later batch. -------------
SAVEPOINT s9;
ALTER TABLE hotel_rooms  DROP CONSTRAINT hotel_rooms_room_number_key;
ALTER TABLE hotel_guests DROP CONSTRAINT hotel_guests_email_unique;
ALTER TABLE hotel_guests DROP CONSTRAINT hotel_guests_doc_id_key;
DO $$
DECLARE co_a integer := current_setting('h002t.co_a')::integer; co_b integer := current_setting('h002t.co_b')::integer;
BEGIN
    -- the same room number, e-mail and document id can exist in two different companies
    INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H2-S1', 'DOBLE', 1, co_a), ('H2-S1', 'DOBLE', 1, co_b);
    INSERT INTO hotel_guests (full_name, email, doc_id, id_company) VALUES ('h2', 'h2-s1@example.invalid', 'H2-SD1', co_a), ('h2', 'h2-s1@example.invalid', 'H2-SD1', co_b);
    -- twice inside one company fails, and the failing constraint is the new per-company one
    PERFORM pg_temp.expect_err(format('INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES (''H2-S1'', ''DOBLE'', 1, %s)', co_a), '23505', 'hotel_rooms_company_room_number_key');
    PERFORM pg_temp.expect_err(format('INSERT INTO hotel_guests (full_name, email, id_company) VALUES (''h2'', ''h2-s1@example.invalid'', %s)', co_a), '23505', 'hotel_guests_company_email_key');
    PERFORM pg_temp.expect_err(format('INSERT INTO hotel_guests (full_name, doc_id, id_company) VALUES (''h2'', ''H2-SD1'', %s)', co_a), '23505', 'hotel_guests_company_doc_id_key');
    -- NULL e-mails and NULL document ids do not collide, inside one company or across companies
    INSERT INTO hotel_guests (full_name, email, doc_id, id_company) VALUES ('h2 n1', NULL, NULL, co_a), ('h2 n2', NULL, NULL, co_a), ('h2 n3', NULL, NULL, co_b);
    -- the conflict target of the later workflow change resolves per company
    INSERT INTO hotel_guests (full_name, email, id_company) VALUES ('h2 changed', 'h2-s1@example.invalid', co_b) ON CONFLICT (id_company, email) DO UPDATE SET full_name = EXCLUDED.full_name;
    IF (SELECT count(*) FROM hotel_guests WHERE email = 'h2-s1@example.invalid') <> 2 OR (SELECT full_name FROM hotel_guests WHERE email = 'h2-s1@example.invalid' AND id_company = co_b) <> 'h2 changed'
       OR (SELECT full_name FROM hotel_guests WHERE email = 'h2-s1@example.invalid' AND id_company = co_a) <> 'h2' THEN RAISE EXCEPTION 'FAIL T9: ON CONFLICT (id_company, email) touched the wrong company'; END IF;
    RAISE NOTICE 'PASS T9: per company, the same room number / e-mail / document id coexist in two companies; twice in one company fails on the new constraint; NULLs do not collide; ON CONFLICT (id_company, email) acts only inside its company';
END $$;
ROLLBACK TO SAVEPOINT s9;
DO $$ BEGIN
    IF pg_temp.t_cat(true) <> current_setting('h002t.cat1') THEN RAISE EXCEPTION 'FAIL T9: the simulation left the structure changed'; END IF;
END $$;

-- T10: idempotent: applying again changes nothing -----------------------------------------------------------------------------------------------------
\set apply true
\i H002_id_company_constraints.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_cat(true) <> current_setting('h002t.cat1') OR pg_temp.t_state() <> 'applied' THEN RAISE EXCEPTION 'FAIL T10: a second apply changed the structure (object ids differ)'; END IF;
    RAISE NOTICE 'PASS T10: a second apply reports "already applied" and keeps every object (same object ids)';
END $$;

-- T11: the rollback script ----------------------------------------------------------------------------------------------------------------------------
\i H002_rollback.sql
DO $$ BEGIN
    IF pg_temp.t_cat(true) <> current_setting('h002t.cat1') THEN RAISE EXCEPTION 'FAIL T11a: the rollback dry run changed something'; END IF;
    RAISE NOTICE 'PASS T11a: rollback dry run changed nothing';
END $$;
\set apply true
\i H002_rollback.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_state() <> 'before' THEN RAISE EXCEPTION 'FAIL T11b: state is % after the rollback', pg_temp.t_state(); END IF;
    IF pg_temp.t_cat(false) <> current_setting('h002t.base0') THEN RAISE EXCEPTION 'FAIL T11b: the rollback changed an object that is not part of H002'; END IF;
    IF pg_temp.t_cat(true) <> current_setting('h002t.cat0') THEN RAISE EXCEPTION 'FAIL T11b: the structure after the rollback differs from the structure before the batch (nullability, names, ids)'; END IF;
    IF (SELECT count(*) FROM hotel_rooms WHERE room_number LIKE 'H2-%') = 0 THEN RAISE EXCEPTION 'FAIL T11b: rows created by the tests are gone (the rollback must not delete rows)'; END IF;
    RAISE NOTICE 'PASS T11b: rollback: structure identical to before H002 (column nullability restored, original constraints/indexes/defaults with the same object ids); no row removed';
END $$;
-- second rollback: nothing to do
\set apply true
\i H002_rollback.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_cat(true) <> current_setting('h002t.cat0') THEN RAISE EXCEPTION 'FAIL T11c: a second rollback changed something'; END IF;
    RAISE NOTICE 'PASS T11c: a second rollback is a no-op';
END $$;
-- the batch can be applied again after a rollback
\set apply true
\i H002_id_company_constraints.sql
\set apply false
DO $$ BEGIN IF pg_temp.t_state() <> 'applied' THEN RAISE EXCEPTION 'FAIL T11d: re-apply after rollback'; END IF; RAISE NOTICE 'PASS T11d: the batch applies again after a rollback'; END $$;

-- T12: the rollback refuses when a global unique constraint is missing (a later batch changed it) -------------------------------------------------------
\set ON_ERROR_STOP off
SAVEPOINT s12;
ALTER TABLE hotel_guests DROP CONSTRAINT hotel_guests_doc_id_key;
\set apply true
\i H002_rollback.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s12;
\set ON_ERROR_STOP on
SELECT (:'e' = 'true' AND :'m' LIKE '%global constraint%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T12: the rollback refuses to run when a global unique constraint is missing'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T12'; END $$;
\endif

-- T13: the rollback never drops an object that is not H002's ----------------------------------------------------------------------------------------------
\set ON_ERROR_STOP off
SAVEPOINT s13;
ALTER TABLE hotel_rooms DROP CONSTRAINT hotel_rooms_company_room_number_key;
ALTER TABLE hotel_rooms ADD CONSTRAINT hotel_rooms_company_room_number_key UNIQUE (room_number, id_company);
\set apply true
\i H002_rollback.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s13;
\set ON_ERROR_STOP on
SELECT (:'e' = 'true' AND :'m' LIKE '%not the constraint H002 created%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T13: the rollback refuses to drop a same-named object with another definition'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T13'; END $$;
\endif

ROLLBACK;
\echo '*** H002 tests finished; everything rolled back ***'
