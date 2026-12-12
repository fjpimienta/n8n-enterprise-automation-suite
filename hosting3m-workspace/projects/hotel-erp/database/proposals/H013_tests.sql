-- H013_tests.sql: tests for H013_hotel_audit_log.sql and H013_rollback.sql (uses H010 to build the payments and movements tables).
-- Run ONLY against a disposable EMPTY database. Refuses to run without the explicit sandbox setting. One transaction, ends in ROLLBACK. It creates a MINIMAL
-- stand-in of the hotel tables inside the transaction (production shapes, only the columns the scripts read).
-- Run from this folder:  PGOPTIONS='-c h013.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H013_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
BEGIN;

DO $$ BEGIN
    IF coalesce(current_setting('h013.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h013.sandbox=yes). These tests are for a disposable database only.';
    END IF;
    IF to_regclass('public.hotel_bookings') IS NOT NULL THEN RAISE EXCEPTION 'REFUSING TO RUN: hotel_bookings already exists; use an EMPTY disposable database.'; END IF;
    RAISE NOTICE 'PASS T-1: sandbox setting present and the database is empty';
END $$;

CREATE TABLE companys (id_company serial PRIMARY KEY, company_name varchar NOT NULL);
INSERT INTO companys (id_company, company_name) VALUES (1, 'Hotel'), (2, 'Other');
CREATE TABLE hotel_bookings (id serial PRIMARY KEY, id_company integer NOT NULL, status varchar, payment_status varchar, total_amount numeric, amount_paid numeric DEFAULT 0,
                             payment_method varchar, guest_notes text, check_in timestamptz NOT NULL, created_at timestamp DEFAULT now());
CREATE TABLE hotel_expenses (id serial PRIMARY KEY, id_company integer NOT NULL, description varchar, amount numeric NOT NULL, category varchar, payment_method varchar,
                             expense_date timestamp NOT NULL, status varchar NOT NULL DEFAULT 'APPROVED', expense_type varchar);
CREATE TABLE crud_models (id serial PRIMARY KEY, model_name text, table_name text, primary_key text, allowed_fields jsonb, default_filter text, created_at timestamp DEFAULT now(),
                          schema_json jsonb, allowed_ops text[], hooks jsonb, allowed_roles_select text, allowed_roles_insert text, allowed_roles_update text, allowed_roles_delete text,
                          joins jsonb, is_global boolean, sp_requires_tenant boolean);
INSERT INTO hotel_bookings (id_company, status, payment_status, total_amount, amount_paid, payment_method, check_in) VALUES (1, 'confirmed', 'pending', 1000, 0, 'cash', now()), (2, 'confirmed', 'pending', 500, 0, 'cash', now());

-- T-2: refuses while H010 is not applied --------------------------------------------------------------------------------------------------------
SAVEPOINT s_noh010;
\set ON_ERROR_STOP off
\ir H013_hotel_audit_log.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_noh010;
DO $$ BEGIN
    IF to_regclass('public.hotel_audit_log') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-2: H013 created objects without H010'; END IF;
    RAISE NOTICE 'PASS T-2: H013 refuses to run before H010 (see the ABORT above)';
END $$;

-- apply H010 (stand-in prerequisite)
\set apply true
\ir H010_hotel_cash_ledger.sql
\set apply false

-- T-3: dry run and rehearsal write nothing; apply; idempotent ----------------------------------------------------------------------------------
\ir H013_hotel_audit_log.sql
DO $$ BEGIN
    IF to_regclass('public.hotel_audit_log') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: dry run created a table'; END IF;
    RAISE NOTICE 'PASS T-3a: H013 dry run writes nothing';
END $$;
\set rehearse true
SAVEPOINT s_rehearse;
\ir H013_hotel_audit_log.sql
DO $$ BEGIN
    IF to_regclass('public.hotel_audit_log') IS NULL THEN RAISE EXCEPTION 'FAIL T-3: the rehearsal did not run the full path'; END IF;
END $$;
ROLLBACK TO SAVEPOINT s_rehearse;
DO $$ BEGIN
    IF to_regclass('public.hotel_audit_log') IS NOT NULL OR to_regprocedure('public.hotel_audit_row()') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: rehearsal rollback left an object'; END IF;
    RAISE NOTICE 'PASS T-3b: the rehearsal ran the full path and left nothing';
END $$;
\set rehearse false
\set apply true
\ir H013_hotel_audit_log.sql
\ir H013_hotel_audit_log.sql
DO $$ BEGIN
    IF current_setting('h013.noop') <> 'true' THEN RAISE EXCEPTION 'FAIL T-3: second apply was not a no-op'; END IF;
    IF (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_hotel_audit' AND NOT tgisinternal) <> 4 THEN RAISE EXCEPTION 'FAIL T-3: expected 4 triggers'; END IF;
    RAISE NOTICE 'PASS T-3c: H013 applied and idempotent';
END $$;
\set apply false

-- T-4: gateway insert of a payment is logged with the actor from the token ---------------------------------------------------------------------
SELECT set_config('hotel.actor_email', 'admin@example.test', true), set_config('hotel.actor_role', 'ADMIN', true), set_config('hotel.actor_company', '1', true) \gset t_
INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 1, current_date, 300, 'cash');
DO $$ DECLARE r record; BEGIN
    SELECT * INTO r FROM hotel_audit_log WHERE table_name = 'hotel_booking_payments' ORDER BY id DESC LIMIT 1;
    IF r.id IS NULL OR r.action <> 'INSERT' OR r.id_company <> 1 OR r.actor_email <> 'admin@example.test' OR r.actor_role <> 'ADMIN' OR r.actor_source <> 'GATEWAY'
       OR r.old_values IS NOT NULL OR (r.new_values ->> 'amount')::numeric <> 300 THEN RAISE EXCEPTION 'FAIL T-4: unexpected entry %', row_to_json(r); END IF;
    RAISE NOTICE 'PASS T-4: payment insert logged with actor, role, company and new values';
END $$;

-- T-5: booking updates: only tracked columns count ---------------------------------------------------------------------------------------------
DO $$ DECLARE n0 bigint; r record; BEGIN
    SELECT count(*) INTO n0 FROM hotel_audit_log;
    UPDATE hotel_bookings SET guest_notes = 'late arrival' WHERE id = 1;
    IF (SELECT count(*) FROM hotel_audit_log) <> n0 THEN RAISE EXCEPTION 'FAIL T-5: an untracked column wrote an entry'; END IF;
    UPDATE hotel_bookings SET amount_paid = 300, payment_status = 'partial' WHERE id = 1;
    SELECT * INTO r FROM hotel_audit_log WHERE table_name = 'hotel_bookings' ORDER BY id DESC LIMIT 1;
    IF r.action <> 'UPDATE' OR r.changed_fields <> ARRAY['amount_paid', 'payment_status'] OR (r.old_values ->> 'amount_paid')::numeric <> 0 OR (r.new_values ->> 'amount_paid')::numeric <> 300
       OR r.old_values ? 'guest_notes' OR r.new_values ? 'check_in' THEN RAISE EXCEPTION 'FAIL T-5: unexpected entry %', row_to_json(r); END IF;
    RAISE NOTICE 'PASS T-5: untracked column logs nothing; tracked columns log previous and new value and the changed list';
END $$;

-- T-6: expense update and delete keep the previous value ----------------------------------------------------------------------------------------
INSERT INTO hotel_expenses (id_company, description, amount, expense_date) VALUES (1, 'Laundry', 100, now());
UPDATE hotel_expenses SET amount = 150 WHERE description = 'Laundry';
DELETE FROM hotel_expenses WHERE description = 'Laundry';
DO $$ DECLARE n int; BEGIN
    SELECT count(*) INTO n FROM hotel_audit_log WHERE table_name = 'hotel_expenses' AND action IN ('INSERT', 'UPDATE', 'DELETE');
    IF n <> 3 THEN RAISE EXCEPTION 'FAIL T-6: expected 3 expense entries, found %', n; END IF;
    IF NOT EXISTS (SELECT 1 FROM hotel_audit_log WHERE table_name = 'hotel_expenses' AND action = 'UPDATE' AND (old_values ->> 'amount')::numeric = 100 AND (new_values ->> 'amount')::numeric = 150) THEN RAISE EXCEPTION 'FAIL T-6: update values missing'; END IF;
    IF NOT EXISTS (SELECT 1 FROM hotel_audit_log WHERE table_name = 'hotel_expenses' AND action = 'DELETE' AND (old_values ->> 'amount')::numeric = 150 AND new_values IS NULL) THEN RAISE EXCEPTION 'FAIL T-6: delete entry missing'; END IF;
    RAISE NOTICE 'PASS T-6: expense insert, update and delete are logged with previous values';
END $$;

-- T-7: acting company different from the row company fails closed -------------------------------------------------------------------------------
DO $$ BEGIN
    BEGIN
        UPDATE hotel_bookings SET status = 'cancelled' WHERE id = 2;   -- booking 2 belongs to company 2; the settings above say company 1
        RAISE EXCEPTION 'FAIL T-7: a cross-company write was accepted';
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'PASS T-7: a write whose acting company differs from the row company is rejected';
    END;
END $$;

-- T-8: no actor settings -> written as DB:<role>; empty id_company can not happen (NOT NULL), event helper rejects it -------------------------------
SELECT set_config('hotel.actor_email', '', true), set_config('hotel.actor_role', '', true), set_config('hotel.actor_company', '', true) \gset t_
UPDATE hotel_bookings SET status = 'cancelled' WHERE id = 2;
DO $$ DECLARE r record; BEGIN
    SELECT * INTO r FROM hotel_audit_log WHERE table_name = 'hotel_bookings' AND record_id = '2' ORDER BY id DESC LIMIT 1;
    IF r.actor_source <> 'DB' OR r.actor_email <> 'DB:' || current_user OR r.id_company <> 2 THEN RAISE EXCEPTION 'FAIL T-8: unexpected entry %', row_to_json(r); END IF;
    BEGIN
        PERFORM hotel_audit_event(NULL, 'x', '1', 'INSERT', NULL, '{}'::jsonb);
        RAISE EXCEPTION 'FAIL T-8: a missing company was accepted';
    EXCEPTION WHEN not_null_violation THEN NULL;
    END;
    RAISE NOTICE 'PASS T-8: direct DB change logged as DB:<role>; missing company is rejected';
END $$;

-- T-9: secrets are never stored; period events use the same log ---------------------------------------------------------------------------------
SELECT hotel_audit_event(1, 'hotel_period_closes', '2026-10', 'PERIOD_REOPEN', '{"closed_through": "2026-10-31", "password": "x", "api_token": "y"}'::jsonb, '{"closed_through": "2026-09-30", "Authorization": "z"}'::jsonb);
DO $$ DECLARE r record; BEGIN
    SELECT * INTO r FROM hotel_audit_log WHERE action = 'PERIOD_REOPEN';
    IF r.id IS NULL OR r.old_values ? 'password' OR r.old_values ? 'api_token' OR r.new_values ? 'Authorization' OR NOT r.old_values ? 'closed_through' THEN RAISE EXCEPTION 'FAIL T-9: %', row_to_json(r); END IF;
    RAISE NOTICE 'PASS T-9: secret-looking keys are dropped; PERIOD_REOPEN is accepted by the same log';
END $$;

-- T-10: the log is append-only ----------------------------------------------------------------------------------------------------------------
DO $$ BEGIN
    BEGIN UPDATE hotel_audit_log SET actor_email = 'x'; RAISE EXCEPTION 'FAIL T-10: UPDATE accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN DELETE FROM hotel_audit_log; RAISE EXCEPTION 'FAIL T-10: DELETE accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN TRUNCATE hotel_audit_log; RAISE EXCEPTION 'FAIL T-10: TRUNCATE accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RAISE NOTICE 'PASS T-10: UPDATE, DELETE and TRUNCATE of the log are rejected';
END $$;

-- T-11: gateway model: read only, ADMIN only, tenant column present -----------------------------------------------------------------------------
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'hotel_audit_log' AND allowed_ops = ARRAY['SELECT', 'GETALL', 'GETONE'] AND allowed_roles_select = 'ADMIN'
                    AND allowed_fields ? 'id_company' AND sp_requires_tenant) THEN RAISE EXCEPTION 'FAIL T-11: model is not read only / ADMIN only'; END IF;
    RAISE NOTICE 'PASS T-11: hotel_audit_log model is SELECT/GETALL/GETONE, ADMIN only';
END $$;

-- T-4b: the gateway pattern: hotel_set_actor() in place of the tenant value, inside ONE statement ---------------------------------------------------
SELECT set_config('hotel.actor_email', '', true), set_config('hotel.actor_role', '', true), set_config('hotel.actor_company', '', true) \gset t_
INSERT INTO hotel_expenses (description, amount, expense_date, id_company) VALUES ('Gateway', 10, now(), hotel_set_actor('ana@example.test', 'EDITOR', 1));
UPDATE hotel_expenses SET amount = 20 WHERE description = 'Gateway' AND id_company = hotel_set_actor('ana@example.test', 'EDITOR', 1);
DO $$ DECLARE n int; BEGIN
    SELECT count(*) INTO n FROM hotel_audit_log WHERE table_name = 'hotel_expenses' AND actor_email = 'ana@example.test' AND actor_role = 'EDITOR' AND actor_source = 'GATEWAY';
    IF n <> 2 THEN RAISE EXCEPTION 'FAIL T-4b: expected 2 gateway entries, found %', n; END IF;
    BEGIN PERFORM hotel_set_actor('', 'ADMIN', 1); RAISE EXCEPTION 'FAIL T-4b: empty actor accepted'; EXCEPTION WHEN not_null_violation THEN NULL; END;
    BEGIN PERFORM hotel_set_actor('a@b.test', 'admin; drop', 1); RAISE EXCEPTION 'FAIL T-4b: bad role accepted'; EXCEPTION WHEN not_null_violation THEN NULL; END;
    BEGIN PERFORM hotel_set_actor('a@b.test', 'ADMIN', 0); RAISE EXCEPTION 'FAIL T-4b: bad company accepted'; EXCEPTION WHEN not_null_violation THEN NULL; END;
    RAISE NOTICE 'PASS T-4b: hotel_set_actor() inside the write statement records the actor; empty actor, bad role and bad company are rejected';
END $$;

-- T-12: state check verdict and rollback keeps every audit row -------------------------------------------------------------------------------------
DO $$ BEGIN PERFORM set_config('t.rows', (SELECT count(*) FROM hotel_audit_log)::text, true); END $$;
\ir H013_rollback.sql
DO $$ BEGIN
    IF (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_hotel_audit' AND NOT tgisinternal) <> 0 THEN RAISE EXCEPTION 'FAIL T-12: audit triggers remain'; END IF;
    IF (SELECT count(*) FROM hotel_audit_log)::text <> current_setting('t.rows') THEN RAISE EXCEPTION 'FAIL T-12: an audit row was touched'; END IF;
    IF (SELECT allowed_ops FROM crud_models WHERE model_name = 'hotel_audit_log') <> '{}'::text[] THEN RAISE EXCEPTION 'FAIL T-12: model not disabled'; END IF;
    UPDATE hotel_bookings SET status = 'confirmed' WHERE id = 2;
    IF (SELECT count(*) FROM hotel_audit_log)::text <> current_setting('t.rows') THEN RAISE EXCEPTION 'FAIL T-12: a write after rollback was still logged'; END IF;
    RAISE NOTICE 'PASS T-12: rollback drops only the triggers, disables the model and keeps every audit row';
END $$;

ROLLBACK;
\echo '*** H013 tests finished: every test ends in ROLLBACK; nothing is left in the database ***'
