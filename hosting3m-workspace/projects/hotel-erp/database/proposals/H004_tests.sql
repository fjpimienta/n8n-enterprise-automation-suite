-- H004_tests.sql: tests for H004_drop_id_company_defaults.sql and H004_rollback.sql. Run ONLY against a disposable database. It refuses to run unless the
-- session carries an explicit sandbox setting (allowlist guard below), the same pattern as H002_tests.sql and H003_tests.sql. Everything runs in ONE transaction and
-- ends in ROLLBACK. If the hotel tables do not exist it creates a MINIMAL stand-in inside the transaction (the same shape as the one of H003_tests.sql, before H002)
-- and applies H002_id_company_constraints.sql and H003_drop_global_guest_room_uniques.sql to it, because H004 starts from the state that H002 and H003 leave. If H002
-- or H003 is not applied in an existing sandbox it is applied inside the transaction too. If H004 is already applied when the tests start, H004_rollback.sql is run
-- first (inside the transaction) to reach the "before" state.
-- Run from this folder:  PGOPTIONS='-c h004.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H004_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
BEGIN;

-- Guard: fail-closed ALLOWLIST. The tests run only when the session carries an explicit setting that a disposable sandbox sets on purpose.
-- The production procedure (H004_RUNBOOK.md) never sets it.
DO $$ BEGIN
    IF coalesce(current_setting('h004.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h004.sandbox=yes). These tests are for a disposable database only.';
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

-- H002 and H003 must be applied (H004 starts from there) ---------------------------------------------------------------------------------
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
-- number of id_company defaults present on the seven tables (7 = before H004, 0 = applied)
CREATE FUNCTION pg_temp.t_defaults() RETURNS bigint LANGUAGE sql AS $f$
  SELECT count(*) FROM pg_attrdef d JOIN pg_attribute x ON x.attrelid = d.adrelid AND x.attnum = d.adnum
   WHERE x.attname = 'id_company' AND d.adrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[]) $f$;
-- the default expressions, by table (a recreated default has a new object id but must have the same definition)
CREATE FUNCTION pg_temp.t_defvals() RETURNS text LANGUAGE sql AS $f$
  SELECT coalesce(string_agg(d.adrelid::regclass::text || '=' || pg_get_expr(d.adbin, d.adrelid), '#' ORDER BY d.adrelid::regclass::text), '')
    FROM pg_attrdef d JOIN pg_attribute x ON x.attrelid = d.adrelid AND x.attnum = d.adnum
   WHERE x.attname = 'id_company' AND d.adrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[]) $f$;
-- columns (with NOT NULL), constraints and indexes of the seven tables, WITHOUT defaults and without object ids
CREATE FUNCTION pg_temp.t_struct() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce(string_agg(x, '#' ORDER BY x), '')) FROM (
    SELECT 'col|' || a.attrelid::regclass::text || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || a.attidentity::text || '|' || a.attgenerated::text AS x
      FROM pg_attribute a WHERE a.attrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
       AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'con|' || c.conrelid::regclass::text || '|' || c.conname || '|' || pg_get_constraintdef(c.oid) || '|' || c.convalidated::text
      FROM pg_constraint c WHERE c.conrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
    UNION ALL
    SELECT 'idx|' || i.tablename || '|' || i.indexdef FROM pg_indexes i WHERE i.schemaname = 'public'
       AND i.tablename IN ('hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms')) q $f$;
CREATE FUNCTION pg_temp.t_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE t text; s text; acc text := '';
BEGIN
    FOREACH t IN ARRAY ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms'] LOOP
        EXECUTE format('SELECT coalesce(string_agg(x::text, %L ORDER BY x::text), %L) FROM public.%I x', '#', '', t) INTO s;
        acc := acc || t || ':' || md5(s) || ';';
    END LOOP;
    RETURN md5(acc);
END $f$;
CREATE FUNCTION pg_temp.t_notnull() RETURNS bigint LANGUAGE sql AS $f$
  SELECT count(*) FROM pg_attribute x WHERE x.attname = 'id_company' AND x.attnotnull AND NOT x.attisdropped
     AND x.attrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[]) $f$;
-- An INSERT that OMITS id_company, one per table. Returns 'ok:<company>' (the default was used) or 'notnull:<column>' (23502) or 'other:<sqlstate>'.
-- The failed statements run in a sub-transaction, so nothing is left behind; the successful ones are removed by the savepoint of the caller.
CREATE FUNCTION pg_temp.t_omit(p_tbl text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v_sql text; v int; v_col text;
BEGIN
    v_sql := CASE p_tbl
      WHEN 'hotel_assets' THEN 'INSERT INTO hotel_assets (name) VALUES (''H4 asset'') RETURNING id_company'
      WHEN 'hotel_bookings' THEN 'INSERT INTO hotel_bookings (check_in, check_out) VALUES (now(), now()) RETURNING id_company'
      WHEN 'hotel_capital_injections' THEN 'INSERT INTO hotel_capital_injections (amount, description) VALUES (1, ''H4'') RETURNING id_company'
      WHEN 'hotel_expenses' THEN 'INSERT INTO hotel_expenses (description, amount, category) VALUES (''H4'', 1, ''X'') RETURNING id_company'
      WHEN 'hotel_guests' THEN 'INSERT INTO hotel_guests (full_name) VALUES (''H4 guest'') RETURNING id_company'
      WHEN 'hotel_room_inspections' THEN 'INSERT INTO hotel_room_inspections (room_id, checklist_data) VALUES ((SELECT id FROM hotel_rooms WHERE room_number = ''H4-R1''), ''{}'') RETURNING id_company'
      WHEN 'hotel_rooms' THEN 'INSERT INTO hotel_rooms (room_number, type, price_night) VALUES (''H4-OMIT'', ''X'', 1) RETURNING id_company' END;
    BEGIN
        EXECUTE v_sql INTO v;
        RETURN 'ok:' || v;
    EXCEPTION
        WHEN not_null_violation THEN
            GET STACKED DIAGNOSTICS v_col = COLUMN_NAME;
            RETURN 'notnull:' || coalesce(v_col, '?');
        WHEN OTHERS THEN
            RETURN 'other:' || SQLSTATE;
    END;
END $f$;
-- 'ok:1' on all seven tables (default present) or 'notnull:id_company' on all seven (default absent): the number of tables that behave like p_expect
CREATE FUNCTION pg_temp.t_omit_all(p_expect text) RETURNS bigint LANGUAGE sql AS $f$
  SELECT count(*) FROM unnest(ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms']) t WHERE pg_temp.t_omit(t) = p_expect $f$;

-- Two test companies (ids from the sequence, rolled back with everything else) and one test room -------------------------------------------------
INSERT INTO companys (company_name) VALUES ('H004 test A'), ('H004 test B');
SELECT id_company AS co_a FROM companys WHERE company_name = 'H004 test A' \gset
SELECT id_company AS co_b FROM companys WHERE company_name = 'H004 test B' \gset
INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H4-R1', 'X', 1, :co_a);

-- Normalise to the "before" state (all seven defaults present, exactly 1) --------------------------------------------------------------------------
SELECT (pg_temp.t_defaults() = 0) AS was_applied, (pg_temp.t_defaults() BETWEEN 1 AND 6) AS was_partial \gset
\if :was_partial
DO $$ BEGIN RAISE EXCEPTION 'TEST SETUP: H004 is partially applied in this database; use a fresh disposable database'; END $$;
\endif
\if :was_applied
\set apply true
\i H004_rollback.sql
\set apply false
\endif
DO $$ BEGIN
    IF pg_temp.t_defaults() <> 7 OR pg_temp.t_notnull() <> 7 THEN RAISE EXCEPTION 'TEST SETUP: could not reach the before state'; END IF;
    RAISE NOTICE 'PASS T0: starting point is the before state (H002 and H003 applied, seven id_company defaults present, NOT NULL on all seven)';
END $$;
SELECT set_config('h004t.struct0', pg_temp.t_struct(), false) AS struct0, set_config('h004t.defvals0', pg_temp.t_defvals(), false) AS defvals0, set_config('h004t.fp0', pg_temp.t_fp(), false) AS fp0,
       set_config('h004t.co_a', :'co_a', false) AS co_a, set_config('h004t.co_b', :'co_b', false) AS co_b;

-- T0b: BEFORE: an INSERT that omits id_company receives the company 1, on every one of the seven tables ------------------------------------------
SAVEPOINT s0b;
SELECT pg_temp.t_omit_all('ok:1') AS n \gset
ROLLBACK TO SAVEPOINT s0b;
SELECT (:n = 7) AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T0b: before H004 an INSERT without id_company gets the default (company 1) on all seven tables'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T0b: the default did not apply on every table'; END $$;
\endif

-- T1: a dry run changes nothing ---------------------------------------------------------------------------------------------------------
SAVEPOINT s1;
\i H004_drop_id_company_defaults.sql
DO $$ BEGIN
    IF pg_temp.t_defvals() <> current_setting('h004t.defvals0') OR pg_temp.t_struct() <> current_setting('h004t.struct0') OR pg_temp.t_fp() <> current_setting('h004t.fp0') OR pg_temp.t_defaults() <> 7 THEN
        RAISE EXCEPTION 'FAIL T1: the dry run changed something';
    END IF;
    RAISE NOTICE 'PASS T1: dry run changed neither the structure nor the defaults nor the data';
END $$;

-- T2: a rehearsal runs the FULL path (the seven defaults are gone inside) and leaves nothing behind after the rollback -------------------------
SAVEPOINT s2;
\set rehearse true
\i H004_drop_id_company_defaults.sql
\set rehearse false
SELECT pg_temp.t_defaults() = 0 AS rehearsal_was_full \gset
ROLLBACK TO SAVEPOINT s2;
DO $$ BEGIN
    IF pg_temp.t_defvals() <> current_setting('h004t.defvals0') OR pg_temp.t_struct() <> current_setting('h004t.struct0') OR pg_temp.t_fp() <> current_setting('h004t.fp0') OR pg_temp.t_defaults() <> 7 THEN
        RAISE EXCEPTION 'FAIL T2: the rehearsal left something behind';
    END IF;
    RAISE NOTICE 'PASS T2: rehearsal rolled back completely';
END $$;
\if :rehearsal_was_full
DO $$ BEGIN RAISE NOTICE 'PASS T2b: inside the rehearsal transaction the seven defaults were gone (full path)'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T2b: the rehearsal did not run the full path'; END $$;
\endif

-- T3: apply and rehearse together abort -------------------------------------------------------------------------------------------------
\set ON_ERROR_STOP off
SAVEPOINT s3;
\set apply true
\set rehearse true
\i H004_drop_id_company_defaults.sql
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

-- T4: preconditions fail closed (each case in its own savepoint; the message is checked, and nothing may have changed) -------------------------------
\set ON_ERROR_STOP off
-- T4a: H003 is not applied (a global unique constraint exists)
SAVEPOINT s4a;
ALTER TABLE hotel_rooms ADD CONSTRAINT hotel_rooms_room_number_key UNIQUE (room_number);
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4a;
SELECT (:'e' = 'true' AND :'m' LIKE '%H003 is not applied%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4a: a global unique constraint that H003 should have dropped aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4a'; END $$;
\endif
-- T4b: H002 is not applied (a per-company unique constraint is missing)
SAVEPOINT s4b;
ALTER TABLE hotel_guests DROP CONSTRAINT hotel_guests_company_email_key;
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4b;
SELECT (:'e' = 'true' AND :'m' LIKE '%H002 is not applied%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4b: a missing per-company constraint aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4b'; END $$;
\endif
-- T4c: a column is nullable
SAVEPOINT s4c;
ALTER TABLE hotel_rooms ALTER COLUMN id_company DROP NOT NULL;
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4c;
SELECT (:'e' = 'true' AND :'m' LIKE '%is nullable%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4c: a nullable id_company aborts the apply (dropping its default would allow silent NULLs)'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4c'; END $$;
\endif
-- T4d: a default other than 1
SAVEPOINT s4d;
ALTER TABLE hotel_guests ALTER COLUMN id_company SET DEFAULT 2;
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4d;
SELECT (:'e' = 'true' AND :'m' LIKE '%different default%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4d: a default other than 1 aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4d'; END $$;
\endif
-- T4e: a trigger on one of the tables
SAVEPOINT s4e;
CREATE FUNCTION public.t_h004_trg() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$;
CREATE TRIGGER t_h004_trg BEFORE INSERT ON hotel_bookings FOR EACH ROW EXECUTE FUNCTION public.t_h004_trg();
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4e;
SELECT (:'e' = 'true' AND :'m' LIKE '%trigger(s)%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4e: a trigger on one of the tables aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4e'; END $$;
\endif
-- T4f: a rewrite rule on one of the tables
SAVEPOINT s4f;
CREATE RULE t_h004_rule AS ON UPDATE TO hotel_assets DO ALSO NOTIFY h004_test;
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4f;
SELECT (:'e' = 'true' AND :'m' LIKE '%rewrite rule(s)%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4f: a rewrite rule on one of the tables aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4f'; END $$;
\endif
-- T4g: the foreign key to companys is missing on one table
SAVEPOINT s4g;
ALTER TABLE hotel_expenses DROP CONSTRAINT hotel_expenses_id_company_fkey;
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4g;
SELECT (:'e' = 'true' AND :'m' LIKE '%no validated foreign key%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4g: a missing company foreign key aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4g'; END $$;
\endif
-- T4h: a H002 index is missing
SAVEPOINT s4h;
DROP INDEX idx_hotel_assets_company;
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s4h;
SELECT (:'e' = 'true' AND :'m' LIKE '%index%is missing%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T4h: a missing H002 index aborts the apply'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T4h'; END $$;
\endif
\set ON_ERROR_STOP on
DO $$ BEGIN
    IF pg_temp.t_defvals() <> current_setting('h004t.defvals0') OR pg_temp.t_struct() <> current_setting('h004t.struct0') OR pg_temp.t_defaults() <> 7 THEN RAISE EXCEPTION 'FAIL T4: a precondition case left the database changed'; END IF;
    RAISE NOTICE 'PASS T4: after every refused apply the defaults, the structure and the data are exactly as before';
END $$;

-- T5: apply: seven defaults gone, NOT NULL, structure and data unchanged; an INSERT without id_company now FAILS (23502 on id_company) on every table ----
SAVEPOINT s5;
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_defaults() <> 0 THEN RAISE EXCEPTION 'FAIL T5: a default is still present'; END IF;
    IF pg_temp.t_notnull() <> 7 THEN RAISE EXCEPTION 'FAIL T5: NOT NULL changed'; END IF;
    IF pg_temp.t_struct() <> current_setting('h004t.struct0') THEN RAISE EXCEPTION 'FAIL T5: the structure (other than the defaults) changed'; END IF;
    IF pg_temp.t_fp() <> current_setting('h004t.fp0') THEN RAISE EXCEPTION 'FAIL T5: data changed'; END IF;
    RAISE NOTICE 'PASS T5: apply dropped the seven defaults; NOT NULL, structure and data unchanged';
END $$;
SELECT set_config('h004t.defvals_applied', pg_temp.t_defvals(), false) AS defvals_applied;
SELECT pg_temp.t_omit_all('notnull:id_company') AS n \gset
SELECT (:n = 7) AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T5b: after H004 an INSERT without id_company fails with not_null_violation on id_company, on all seven tables'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T5b: not every table refused the omitted id_company'; END $$;
\endif
SAVEPOINT s5c;
INSERT INTO hotel_assets (name, id_company) VALUES ('H4 explicit', :co_a);
INSERT INTO hotel_bookings (check_in, check_out, id_company) VALUES (now(), now(), :co_a);
INSERT INTO hotel_capital_injections (amount, description, id_company) VALUES (1, 'H4', :co_a);
INSERT INTO hotel_expenses (description, amount, category, id_company) VALUES ('H4', 1, 'X', :co_a);
INSERT INTO hotel_guests (full_name, id_company) VALUES ('H4 explicit', :co_a);
INSERT INTO hotel_room_inspections (room_id, checklist_data, id_company) VALUES ((SELECT id FROM hotel_rooms WHERE room_number = 'H4-R1'), '{}', :co_a);
INSERT INTO hotel_rooms (room_number, type, price_night, id_company) VALUES ('H4-EXPL', 'X', 1, :co_b);
DO $$ BEGIN RAISE NOTICE 'PASS T5c: inserts that send id_company explicitly still work on all seven tables'; END $$;
ROLLBACK TO SAVEPOINT s5c;

-- T6: idempotent: a second apply says "already applied" and changes nothing --------------------------------------------------------------------------
SELECT pg_temp.t_struct() AS st_before, pg_temp.t_fp() AS fp_before \gset
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
SELECT (coalesce(current_setting('h004.noop', true), '') = 'true' AND pg_temp.t_struct() = :'st_before' AND pg_temp.t_fp() = :'fp_before' AND pg_temp.t_defaults() = 0) AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T6: a second apply is a no-op (already applied)'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T6'; END $$;
\endif

-- T7: rollback (dry run, rehearsal, apply): defaults restored exactly as before, rows untouched -----------------------------------------------------------
\i H004_rollback.sql
DO $$ BEGIN IF pg_temp.t_defaults() <> 0 THEN RAISE EXCEPTION 'FAIL T7a: the rollback dry run changed something'; END IF; RAISE NOTICE 'PASS T7a: rollback dry run changed nothing'; END $$;
SAVEPOINT s7;
\set rehearse true
\i H004_rollback.sql
\set rehearse false
SELECT pg_temp.t_defaults() = 7 AS rb_rehearsal_was_full \gset
ROLLBACK TO SAVEPOINT s7;
\if :rb_rehearsal_was_full
DO $$ BEGIN IF pg_temp.t_defaults() <> 0 THEN RAISE EXCEPTION 'FAIL T7b: the rollback rehearsal left something behind'; END IF; RAISE NOTICE 'PASS T7b: rollback rehearsal ran the full path and was rolled back'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T7b: the rollback rehearsal did not run the full path'; END $$;
\endif
-- a row written while H004 is applied keeps its company after the rollback
INSERT INTO hotel_guests (full_name, id_company) VALUES ('H4 written while applied', :co_b);
\set apply true
\i H004_rollback.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_defaults() <> 7 THEN RAISE EXCEPTION 'FAIL T7c: not every default was restored'; END IF;
    IF pg_temp.t_defvals() <> current_setting('h004t.defvals0') THEN RAISE EXCEPTION 'FAIL T7c: a restored default differs from the original'; END IF;
    IF pg_temp.t_struct() <> current_setting('h004t.struct0') THEN RAISE EXCEPTION 'FAIL T7c: the structure differs from before H004'; END IF;
    IF (SELECT count(*) FROM hotel_guests WHERE full_name = 'H4 written while applied' AND id_company = current_setting('h004t.co_b')::int) <> 1 THEN RAISE EXCEPTION 'FAIL T7c: a row written while H004 was applied changed or disappeared'; END IF;
    RAISE NOTICE 'PASS T7c: the rollback restored the seven defaults (same expressions, same structure) and did not touch any row';
END $$;
SAVEPOINT s7d;
SELECT pg_temp.t_omit_all('ok:1') AS n \gset
ROLLBACK TO SAVEPOINT s7d;
SELECT (:n = 7) AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T7d: after the rollback an INSERT without id_company gets company 1 again on all seven tables'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T7d'; END $$;
\endif
-- a second rollback is a no-op
\set apply true
\i H004_rollback.sql
\set apply false
SELECT (coalesce(current_setting('h004.noop', true), '') = 'true' AND pg_temp.t_defaults() = 7) AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T7e: a second rollback is a no-op'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T7e'; END $$;
\endif
ROLLBACK TO SAVEPOINT s5;

-- T8: the rollback refuses a default other than 1 and a nullable column -----------------------------------------------------------------------------
\set ON_ERROR_STOP off
SAVEPOINT s8a;
ALTER TABLE hotel_guests ALTER COLUMN id_company SET DEFAULT 2;
\set apply true
\i H004_rollback.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s8a;
SELECT (:'e' = 'true' AND :'m' LIKE '%different default%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T8a: the rollback refuses a default other than 1'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T8a'; END $$;
\endif
SAVEPOINT s8b;
ALTER TABLE hotel_rooms ALTER COLUMN id_company DROP NOT NULL;
ALTER TABLE hotel_rooms ALTER COLUMN id_company DROP DEFAULT;
\set apply true
\i H004_rollback.sql
\set apply false
\set e :ERROR
\set m :LAST_ERROR_MESSAGE
ROLLBACK TO SAVEPOINT s8b;
SELECT (:'e' = 'true' AND :'m' LIKE '%is nullable%') AS ok \gset
\if :ok
DO $$ BEGIN RAISE NOTICE 'PASS T8b: the rollback refuses a nullable column'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T8b'; END $$;
\endif
\set ON_ERROR_STOP on

-- T9: partial state: with one default already gone, the apply drops the other six and the rollback restores the missing one ----------------------------
SAVEPOINT s9;
ALTER TABLE hotel_rooms ALTER COLUMN id_company DROP DEFAULT;
\set apply true
\i H004_drop_id_company_defaults.sql
\set apply false
DO $$ BEGIN IF pg_temp.t_defaults() <> 0 OR pg_temp.t_fp() <> current_setting('h004t.fp0') THEN RAISE EXCEPTION 'FAIL T9a'; END IF; RAISE NOTICE 'PASS T9a: from a partial state the apply dropped the remaining six defaults'; END $$;
ROLLBACK TO SAVEPOINT s9;
SAVEPOINT s9b;
\set apply true
\i H004_drop_id_company_defaults.sql
ALTER TABLE hotel_bookings ALTER COLUMN id_company SET DEFAULT 1;
\i H004_rollback.sql
\set apply false
DO $$ BEGIN IF pg_temp.t_defaults() <> 7 OR pg_temp.t_defvals() <> current_setting('h004t.defvals0') THEN RAISE EXCEPTION 'FAIL T9b'; END IF; RAISE NOTICE 'PASS T9b: from a partial state the rollback restored the missing defaults'; END $$;
ROLLBACK TO SAVEPOINT s9b;

-- T10: apply and rollback can alternate, and the database ends exactly where it started ---------------------------------------------------------------
SAVEPOINT s10;
\set apply true
\i H004_drop_id_company_defaults.sql
\i H004_rollback.sql
\i H004_drop_id_company_defaults.sql
\i H004_rollback.sql
\set apply false
DO $$ BEGIN
    IF pg_temp.t_defvals() <> current_setting('h004t.defvals0') OR pg_temp.t_struct() <> current_setting('h004t.struct0') OR pg_temp.t_fp() <> current_setting('h004t.fp0') THEN RAISE EXCEPTION 'FAIL T10'; END IF;
    RAISE NOTICE 'PASS T10: apply, rollback, apply, rollback ends exactly in the starting state';
END $$;
ROLLBACK TO SAVEPOINT s10;

ROLLBACK;
\echo '*** H004 tests finished; everything rolled back ***'
