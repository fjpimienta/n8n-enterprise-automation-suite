-- H003_tests.sql: tests for H003_drop_global_guest_room_uniques.sql and H003_rollback.sql. Run ONLY against a disposable database. It refuses to run unless the
-- session carries an explicit sandbox setting (allowlist guard below), the same pattern as H002_tests.sql. Everything runs in ONE transaction and ends in ROLLBACK.
-- If the hotel tables do not exist it creates a MINIMAL stand-in inside the transaction (the same shape as the one of H002_tests.sql, before H002) and applies
-- H002_id_company_constraints.sql to it, because H003 starts from the state that H002 leaves. If H002 is not applied in an existing sandbox it is applied inside
-- the transaction too. If H003 is already applied when the tests start, H003_rollback.sql is run first (inside the transaction) to reach the "before" state.
-- Run from this folder:  PGOPTIONS='-c h003.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H003_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
BEGIN;

-- Guard: fail-closed ALLOWLIST. The tests run only when the session carries an explicit setting that a disposable sandbox sets on purpose.
-- The production procedure (H003_RUNBOOK.md) never sets it.
DO $$ BEGIN
    IF coalesce(current_setting('h003.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h003.sandbox=yes). These tests are for a disposable database only.';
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

-- H002 must be applied (H003 starts from there) ----------------------------------------------------------------------------------------
SELECT (SELECT count(*) FROM pg_constraint WHERE contype = 'u' AND conname IN ('hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key')) = 3 AS h002_ok \gset
\if :h002_ok
\else
\set apply true
\i H002_id_company_constraints.sql
\set apply false
\endif

-- Helpers -------------------------------------------------------------------------------------------------------------------------------
-- number of GLOBAL unique constraints present (3 = before H003, 0 = applied)
CREATE FUNCTION pg_temp.t_globals() RETURNS bigint LANGUAGE sql AS $f$
  SELECT count(*) FROM pg_constraint WHERE contype = 'u' AND connamespace = 'public'::regnamespace AND conname IN ('hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key') $f$;
-- structure fingerprint of the constraints of the two tables WITH object ids (p_all = false leaves out the three global constraints)
CREATE FUNCTION pg_temp.t_cat(p_all boolean) RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce(string_agg(x, '#' ORDER BY x), '')) FROM (
    SELECT c.oid || '|' || c.conname || '|' || pg_get_constraintdef(c.oid) || '|' || c.convalidated AS x FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid
    WHERE r.relname IN ('hotel_guests','hotel_rooms') AND r.relnamespace = 'public'::regnamespace
      AND (p_all OR c.conname NOT IN ('hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key'))) q $f$;
-- the same without object ids: names and definitions (a recreated constraint has a new id but must have the same definition)
CREATE FUNCTION pg_temp.t_defs() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce(string_agg(x, '#' ORDER BY x), '')) FROM (
    SELECT c.conname || '|' || pg_get_constraintdef(c.oid) AS x FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid
    WHERE r.relname IN ('hotel_guests','hotel_rooms') AND r.relnamespace = 'public'::regnamespace) q $f$;
CREATE FUNCTION pg_temp.t_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE t text; s text; acc text := '';
BEGIN
    FOREACH t IN ARRAY ARRAY['hotel_guests','hotel_rooms'] LOOP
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

-- Two test companies (ids from the sequence, rolled back with everything else) ---------------------------------------------------------------
INSERT INTO companys (company_name) VALUES ('H003 test A'), ('H003 test B');
SELECT id_company AS co_a FROM companys WHERE company_name = 'H003 test A' \gset
SELECT id_company AS co_b FROM companys WHERE company_name = 'H003 test B' \gset

-- Normalise to the "before" state (all three global constraints present) ----------------------------------------------------------------------------
SELECT (pg_temp.t_globals() = 0) AS was_applied, (pg_temp.t_globals() IN (1, 2)) AS was_partial \gset
\if :was_partial
DO $$ BEGIN RAISE EXCEPTION 'TEST SETUP: H003 is partially applied in this database; use a fresh disposable database'; END $$;
\endif
\if :was_applied
\set apply true
\i H003_rollback.sql
\set apply false
\endif
DO $$ BEGIN
    IF pg_temp.t_globals() <> 3 THEN RAISE EXCEPTION 'TEST SETUP: could not reach the before state'; END IF;
    RAISE NOTICE 'PASS T0: starting point is the before state (H002 applied, three global unique constraints present)';
END $$;
SELECT set_config('h003t.cat0', pg_temp.t_cat(true), false) AS cat0, set_config('h003t.cat0_noglobal', pg_temp.t_cat(false), false) AS cat0_noglobal, set_config('h003t.defs0', pg_temp.t_defs(), false) AS defs0, set_config('h003t.fp0', pg_temp.t_fp(), false) AS fp0,
       set_config('h003t.co_a', :'co_a', false) AS co_a, set_config('h003t.co_b', :'co_b', false) AS co_b;

-- T1: a dry run changes nothing ---------------------------------------------------------------------------------------------------------
SAVEPOINT s1;
\i H003_drop_global_guest_room_uniques.sql
DO $$ BEGIN
    IF pg_temp.t_cat(true) <> current_setting('h003t.cat0') OR pg_temp.t_fp() <> current_setting('h003t.fp0') OR pg_temp.t_globals() <> 3 THEN RAISE EXCEPTION 'FAIL T1: the dry run changed something'; END IF;
    RAISE NOTICE 'PASS T1: dry run changed neither the structure nor the data';
END $$;

-- T2: a rehearsal runs the FULL path (the three globals are gone inside) and leaves nothing behind after the rollback --------------------------
SAVEPOINT s2;
\set rehearse true
\i H003_drop_global_guest_room_uniques.sql
\set rehearse false
SELECT pg_temp.t_globals() = 0 AS rehearsal_was_full \gset
ROLLBACK TO SAVEPOINT s2;
DO $$ BEGIN
    IF pg_temp.t_cat(true) <> current_setting('h003t.cat0') OR pg_temp.t_fp() <> current_setting('h003t.fp0') OR pg_temp.t_globals() <> 3 THEN RAISE EXCEPTION 'FAIL T2: the rehearsal left something behind'; END IF;
    RAISE NOTICE 'PASS T2: rehearsal rolled back completely';
END $$;
\if :rehearsal_was_full
DO $$ BEGIN RAISE NOTICE 'PASS T2b: inside the rehearsal transaction the three global constraints were gone (full path)'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T2b: the rehearsal did not run the full path'; END $$;
\endif

-- T3: apply and rehearse together abort -------------------------------------------------------------------------------------------------
\set ON_ERROR_STOP off
SAVEPOINT s3;
\set apply true
\set rehearse true
\i H003_drop_global_guest_room_uniques.sql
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
-- T4a: a per-company constraint is missing (H002 not applied or drift)
SAVEPOINT s4a;
ALTER TABLE hotel_guests DROP CONSTRAINT hotel_guests_company_email_key;
\set apply true
\i H003_drop_global_guest_room_uniques.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4a;
SELECT (:'e' = 'true' AND :'m' LIKE '%expected per-company constraint%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4a: a missing per-company constraint aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4a'; END $$;
\endif
-- T4b: a constraint with a global name but another definition
SAVEPOINT s4b;
ALTER TABLE hotel_guests DROP CONSTRAINT hotel_guests_email_unique;
ALTER TABLE hotel_guests ADD CONSTRAINT hotel_guests_email_unique UNIQUE (email, full_name);
\set apply true
\i H003_drop_global_guest_room_uniques.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4b;
SELECT (:'e' = 'true' AND :'m' LIKE '%different definition%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4b: a global-named constraint with another definition aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4b'; END $$;
\endif
-- T4c: a foreign key depends on a global unique index
SAVEPOINT s4c;
CREATE TABLE h3_child (e varchar REFERENCES hotel_guests(email));
\set apply true
\i H003_drop_global_guest_room_uniques.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4c;
SELECT (:'e' = 'true' AND :'m' LIKE '%foreign key(s) depend%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4c: a foreign key that depends on a global unique index aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4c'; END $$;
\endif
\set ON_ERROR_STOP on
DO $$ BEGIN IF pg_temp.t_cat(true) <> current_setting('h003t.cat0') OR to_regclass('public.h3_child') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T4: a precondition case left something behind'; END IF; END $$;

-- T5: APPLY -----------------------------------------------------------------------------------------------------------------------------
\set apply true
\i H003_drop_global_guest_room_uniques.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_globals() <> 0 THEN RAISE EXCEPTION 'FAIL T5: % global constraint(s) still present after apply', pg_temp.t_globals(); END IF;
    IF pg_temp.t_fp() <> current_setting('h003t.fp0') THEN RAISE EXCEPTION 'FAIL T5: the data changed'; END IF;
    RAISE NOTICE 'PASS T5: apply: the three global unique constraints are gone; the row fingerprint is unchanged';
END $$;
SELECT set_config('h003t.cat_applied', pg_temp.t_cat(true), false) AS cat_applied;
DO $$ BEGIN
    -- everything that is not one of the three globals is identical to before the apply (same object ids and definitions): per-company constraints and all others
    IF pg_temp.t_cat(false) <> current_setting('h003t.cat0_noglobal') THEN RAISE EXCEPTION 'FAIL T5b: a constraint other than the three globals changed'; END IF;
    RAISE NOTICE 'PASS T5b: the per-company constraints and every other constraint of the two tables are untouched (same object ids)';
END $$;

-- T6: behaviour after the drop ---------------------------------------------------------------------------------------------------------------
DO $$
DECLARE co_a integer := current_setting('h003t.co_a')::integer; co_b integer := current_setting('h003t.co_b')::integer;
BEGIN
    -- the same room number, e-mail and document id in two companies
    INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H3-S1', 'DOBLE', 1, co_a), ('H3-S1', 'DOBLE', 1, co_b);
    INSERT INTO hotel_guests (full_name, email, doc_id, id_company) VALUES ('h3', 'h3-s1@example.invalid', 'H3-SD1', co_a), ('h3', 'h3-s1@example.invalid', 'H3-SD1', co_b);
    -- twice inside one company still fails, on the per-company constraint
    PERFORM pg_temp.expect_err(format('INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES (''H3-S1'', ''DOBLE'', 1, %s)', co_a), '23505', 'hotel_rooms_company_room_number_key');
    PERFORM pg_temp.expect_err(format('INSERT INTO hotel_guests (full_name, email, id_company) VALUES (''h3'', ''h3-s1@example.invalid'', %s)', co_a), '23505', 'hotel_guests_company_email_key');
    PERFORM pg_temp.expect_err(format('INSERT INTO hotel_guests (full_name, doc_id, id_company) VALUES (''h3'', ''H3-SD1'', %s)', co_a), '23505', 'hotel_guests_company_doc_id_key');
    -- NULL e-mails and NULL document ids never collide
    INSERT INTO hotel_guests (full_name, email, doc_id, id_company) VALUES ('h3 n1', NULL, NULL, co_a), ('h3 n2', NULL, NULL, co_a), ('h3 n3', NULL, NULL, co_b);
    -- the NEW statement of the public booking engine works and acts only inside its company
    INSERT INTO hotel_guests (full_name, email, id_company) VALUES ('h3 changed', 'h3-s1@example.invalid', co_b) ON CONFLICT (id_company, email) DO UPDATE SET full_name = EXCLUDED.full_name;
    IF (SELECT count(*) FROM hotel_guests WHERE email = 'h3-s1@example.invalid') <> 2 OR (SELECT full_name FROM hotel_guests WHERE email = 'h3-s1@example.invalid' AND id_company = co_a) <> 'h3' THEN
        RAISE EXCEPTION 'FAIL T6: ON CONFLICT (id_company, email) touched the wrong company'; END IF;
    -- the OLD statement (ON CONFLICT (email)) no longer has an arbiter: this is exactly the hazard of applying H003 before the workflow change
    PERFORM pg_temp.expect_err(format('INSERT INTO hotel_guests (full_name, email, id_company) VALUES (''h3'', ''h3-s2@example.invalid'', %s) ON CONFLICT (email) DO UPDATE SET email = hotel_guests.email', co_a), '42P10');
    RAISE NOTICE 'PASS T6: after the drop the same room number / e-mail / document id coexist in two companies; twice in one company fails on the per-company constraint; NULLs do not collide; ON CONFLICT (id_company, email) works and is scoped; ON CONFLICT (email) fails';
END $$;

-- T7: idempotent: applying again changes nothing ---------------------------------------------------------------------------------------------
\set apply true
\i H003_drop_global_guest_room_uniques.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_cat(true) <> current_setting('h003t.cat_applied') THEN RAISE EXCEPTION 'FAIL T7: a second apply changed the structure'; END IF;
    RAISE NOTICE 'PASS T7: a second apply changes nothing (same object ids)';
END $$;

-- T8: a partial state is completed -------------------------------------------------------------------------------------------------------------
SAVEPOINT s8;
DELETE FROM hotel_rooms WHERE room_number = 'H3-S1' AND id_company = (SELECT id_company FROM companys WHERE company_name = 'H003 test B');
ALTER TABLE hotel_rooms ADD CONSTRAINT hotel_rooms_room_number_key UNIQUE (room_number);
\set apply true
\i H003_drop_global_guest_room_uniques.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_globals() <> 0 THEN RAISE EXCEPTION 'FAIL T8: the partial state was not completed'; END IF;
    RAISE NOTICE 'PASS T8: a partial state (one global constraint present) is completed by the apply';
END $$;
ROLLBACK TO SAVEPOINT s8;

-- T9: H002_rollback.sql refuses to run once a global constraint is gone (by design) -------------------------------------------------------
\set ON_ERROR_STOP off
SAVEPOINT s9;
\set apply true
\i H002_rollback.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s9;
\set ON_ERROR_STOP on
SELECT (:'e' = 'true' AND :'m' LIKE '%global constraint%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T9: H002_rollback.sql refuses to run while a global unique constraint is missing'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T9'; END $$;
\endif

-- T10: the rollback (no duplicates): recreates the three constraints with the same definitions, touches no row -----------------------------------
SAVEPOINT s10a;
-- remove the cross-company duplicates created by T6 (inside this savepoint only; the savepoint is rolled back after the checks)
DELETE FROM hotel_rooms WHERE room_number = 'H3-S1' AND id_company = (SELECT id_company FROM companys WHERE company_name = 'H003 test B');
DELETE FROM hotel_guests WHERE (email = 'h3-s1@example.invalid' OR doc_id = 'H3-SD1') AND id_company = (SELECT id_company FROM companys WHERE company_name = 'H003 test B');
SELECT pg_temp.t_fp() AS fp_before_rb \gset
\i H003_rollback.sql
DO $$ BEGIN IF pg_temp.t_globals() <> 0 THEN RAISE EXCEPTION 'FAIL T10a: the rollback dry run changed something'; END IF; RAISE NOTICE 'PASS T10a: rollback dry run changed nothing'; END $$;
\set apply true
\i H003_rollback.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_globals() <> 3 THEN RAISE EXCEPTION 'FAIL T10b: % global constraint(s) after the rollback', pg_temp.t_globals(); END IF;
    IF pg_temp.t_defs() <> current_setting('h003t.defs0') THEN RAISE EXCEPTION 'FAIL T10b: names and definitions differ from the structure before H003'; END IF;
    RAISE NOTICE 'PASS T10b: rollback: the three global constraints are back with the same names and definitions; the per-company ones are untouched';
END $$;
SELECT (pg_temp.t_fp() = :'fp_before_rb') AS rows_same \gset
\if :rows_same
DO $$ BEGIN RAISE NOTICE 'PASS T10c: the rollback changed no row'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T10c: rows changed'; END $$;
\endif
-- a second rollback is a no-op
\set apply true
\i H003_rollback.sql
\set apply false
DO $$ BEGIN IF pg_temp.t_globals() <> 3 THEN RAISE EXCEPTION 'FAIL T10d'; END IF; RAISE NOTICE 'PASS T10d: a second rollback is a no-op'; END $$;
ROLLBACK TO SAVEPOINT s10a;

-- T11: the rollback with a seeded cross-company duplicate aborts and changes nothing (one case per constraint) --------------------------------------
\set ON_ERROR_STOP off
SAVEPOINT s11a;
DELETE FROM hotel_rooms WHERE room_number = 'H3-S1'; DELETE FROM hotel_guests WHERE email = 'h3-s1@example.invalid' OR doc_id = 'H3-SD1';
INSERT INTO hotel_guests (full_name, email, id_company) VALUES ('dupA', 'dup@example.invalid', :co_a), ('dupB', 'dup@example.invalid', :co_b);
\set apply true
\i H003_rollback.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s11a;
DO $$ BEGIN IF pg_temp.t_cat(true) <> current_setting('h003t.cat_applied') THEN RAISE EXCEPTION 'FAIL T11: the aborted rollback changed the structure'; END IF; END $$;
SELECT (:'e' = 'true' AND :'m' LIKE '%duplicate group(s) of email%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T11a: a cross-company duplicate e-mail aborts the rollback; nothing was recreated'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T11a'; END $$;
\endif
SAVEPOINT s11b;
DELETE FROM hotel_rooms WHERE room_number = 'H3-S1'; DELETE FROM hotel_guests WHERE email = 'h3-s1@example.invalid' OR doc_id = 'H3-SD1';
INSERT INTO hotel_guests (full_name, doc_id, id_company) VALUES ('dupA', 'DUP-DOC', :co_a), ('dupB', 'DUP-DOC', :co_b);
\set apply true
\i H003_rollback.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s11b;
DO $$ BEGIN IF pg_temp.t_cat(true) <> current_setting('h003t.cat_applied') THEN RAISE EXCEPTION 'FAIL T11: the aborted rollback changed the structure'; END IF; END $$;
SELECT (:'e' = 'true' AND :'m' LIKE '%duplicate group(s) of doc_id%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T11b: a cross-company duplicate document id aborts the rollback; nothing was recreated'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T11b'; END $$;
\endif
SAVEPOINT s11c;
DELETE FROM hotel_rooms WHERE room_number = 'H3-S1'; DELETE FROM hotel_guests WHERE email = 'h3-s1@example.invalid' OR doc_id = 'H3-SD1';
INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H3-DUP', 'DOBLE', 1, :co_a), ('H3-DUP', 'DOBLE', 1, :co_b);
\set apply true
\i H003_rollback.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s11c;
DO $$ BEGIN IF pg_temp.t_cat(true) <> current_setting('h003t.cat_applied') THEN RAISE EXCEPTION 'FAIL T11: the aborted rollback changed the structure'; END IF; END $$;
SELECT (:'e' = 'true' AND :'m' LIKE '%duplicate group(s) of room_number%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T11c: a cross-company duplicate room number aborts the rollback; nothing was recreated'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T11c'; END $$;
\endif
\set ON_ERROR_STOP on
DO $$ BEGIN IF pg_temp.t_cat(true) <> current_setting('h003t.cat_applied') THEN RAISE EXCEPTION 'FAIL T11: a duplicate case left the structure changed'; END IF; END $$;

-- T12: the apply works again after a rollback (without the T6 duplicates) --------------------------------------------------------------------------
SAVEPOINT s12;
DELETE FROM hotel_rooms WHERE room_number = 'H3-S1' AND id_company = (SELECT id_company FROM companys WHERE company_name = 'H003 test B');
DELETE FROM hotel_guests WHERE (email = 'h3-s1@example.invalid' OR doc_id = 'H3-SD1') AND id_company = (SELECT id_company FROM companys WHERE company_name = 'H003 test B');
\set apply true
\i H003_rollback.sql
\i H003_drop_global_guest_room_uniques.sql
\set apply false
DO $$ BEGIN IF pg_temp.t_globals() <> 0 THEN RAISE EXCEPTION 'FAIL T12'; END IF; RAISE NOTICE 'PASS T12: rollback and apply can alternate'; END $$;
ROLLBACK TO SAVEPOINT s12;

ROLLBACK;
\echo '*** H003 tests finished; everything rolled back ***'
