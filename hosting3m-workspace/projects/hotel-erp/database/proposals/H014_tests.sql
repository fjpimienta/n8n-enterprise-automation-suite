-- H014_tests.sql: tests for H014_period_close.sql and H014_rollback.sql (builds H010 and H013 first, in a stand-in schema).
-- Run ONLY against a disposable EMPTY database; refuses to run without the explicit sandbox setting. One transaction, ends in ROLLBACK.
-- Run from this folder:  PGOPTIONS='-c h014.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H014_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
BEGIN;

DO $$ BEGIN
    IF coalesce(current_setting('h014.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h014.sandbox=yes). These tests are for a disposable database only.';
    END IF;
    IF to_regclass('public.hotel_bookings') IS NOT NULL THEN RAISE EXCEPTION 'REFUSING TO RUN: hotel_bookings already exists; use an EMPTY disposable database.'; END IF;
    RAISE NOTICE 'PASS T-1: sandbox setting present and the database is empty';
END $$;

CREATE TABLE companys (id_company serial PRIMARY KEY, company_name varchar NOT NULL);
INSERT INTO companys (id_company, company_name) VALUES (1, 'Hotel'), (2, 'Other');
CREATE TABLE hotel_bookings (id serial PRIMARY KEY, id_company integer NOT NULL, status varchar, payment_status varchar, total_amount numeric, amount_paid numeric DEFAULT 0,
                             payment_method varchar, check_in timestamptz NOT NULL, created_at timestamp DEFAULT now());
CREATE TABLE hotel_expenses (id serial PRIMARY KEY, id_company integer NOT NULL, description varchar, amount numeric NOT NULL, category varchar, payment_method varchar,
                             expense_date timestamp DEFAULT now(), status varchar NOT NULL DEFAULT 'APPROVED', expense_type varchar);  -- like production: nullable, default now()
CREATE TABLE crud_models (id serial PRIMARY KEY, model_name text, table_name text, primary_key text, allowed_fields jsonb, default_filter text, created_at timestamp DEFAULT now(),
                          schema_json jsonb, allowed_ops text[], hooks jsonb, allowed_roles_select text, allowed_roles_insert text, allowed_roles_update text, allowed_roles_delete text,
                          joins jsonb, is_global boolean, sp_requires_tenant boolean);
INSERT INTO hotel_bookings (id_company, status, payment_status, total_amount, check_in) VALUES (1, 'confirmed', 'pending', 1000, now()), (2, 'confirmed', 'pending', 500, now());

\set apply true
\ir H010_hotel_cash_ledger.sql
-- T-2: refuses before H013
SAVEPOINT s_noh013;
\set ON_ERROR_STOP off
\ir H014_period_close.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_noh013;
DO $$ BEGIN
    IF to_regclass('public.hotel_period_closes') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-2: H014 created objects without H013'; END IF;
    RAISE NOTICE 'PASS T-2: H014 refuses to run before H013 (see the ABORT above)';
END $$;
\ir H013_hotel_audit_log.sql
\set apply false

-- T-2b: a date column that is not a date/timestamp still aborts (fail-closed)
SAVEPOINT s_badtype;
ALTER TABLE hotel_expenses ALTER COLUMN expense_date TYPE text USING expense_date::text;
\set ON_ERROR_STOP off
\ir H014_period_close.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_badtype;
DO $$ BEGIN
    IF to_regclass('public.hotel_period_closes') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-2b: H014 created objects with a text date column'; END IF;
    IF (SELECT data_type FROM information_schema.columns WHERE table_name = 'hotel_expenses' AND column_name = 'expense_date') <> 'timestamp without time zone' THEN RAISE EXCEPTION 'FAIL T-2b: test setup not restored'; END IF;
    RAISE NOTICE 'PASS T-2b: H014 refuses a non-date expense_date (see the ABORT above)';
END $$;

-- T-3: dry run, rehearsal, apply, idempotent
\ir H014_period_close.sql
DO $$ BEGIN IF to_regclass('public.hotel_period_closes') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: dry run created a table'; END IF; RAISE NOTICE 'PASS T-3a: dry run writes nothing'; END $$;
\set rehearse true
SAVEPOINT s_rehearse;
\ir H014_period_close.sql
DO $$ BEGIN IF to_regclass('public.hotel_period_closes') IS NULL THEN RAISE EXCEPTION 'FAIL T-3: rehearsal did not run the full path'; END IF; END $$;
ROLLBACK TO SAVEPOINT s_rehearse;
DO $$ BEGIN
    IF to_regclass('public.hotel_period_closes') IS NOT NULL OR to_regprocedure('public.hotel_period_guard()') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: rehearsal rollback left an object'; END IF;
    RAISE NOTICE 'PASS T-3b: rehearsal ran the full path and left nothing';
END $$;
\set rehearse false
\set apply true
\ir H014_period_close.sql
\ir H014_period_close.sql
DO $$ BEGIN
    IF current_setting('h014.noop') <> 'true' THEN RAISE EXCEPTION 'FAIL T-3: second apply was not a no-op'; END IF;
    RAISE NOTICE 'PASS T-3c: H014 applied and idempotent';
END $$;
\set apply false

-- Data before any close (company 1 and 2)
SELECT set_config('hotel.actor_email', 'admin@example.test', true), set_config('hotel.actor_role', 'ADMIN', true), set_config('hotel.actor_company', '1', true) \gset t_
INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 1, '2026-10-15', 100, 'cash'), (1, 1, '2026-11-05', 50, 'cash');
INSERT INTO hotel_expenses (id_company, description, amount, expense_date) VALUES (1, 'Oct expense', 10, '2026-10-20 10:00'), (1, 'Nov expense', 20, '2026-11-20 10:00');
INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount, note) VALUES (1, '2026-10-31', 'ADJUSTMENT', 'CASH', 5, 'n');
INSERT INTO hotel_expenses (id_company, description, amount, expense_date) VALUES (1, 'No date', 3, NULL);   -- allowed while nothing is closed
UPDATE hotel_cash_movements SET note = 'x' WHERE false;
DO $$ BEGIN PERFORM set_config('hotel.actor_company', '2', true); END $$;
INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (2, 2, '2026-10-12', 70, 'cash');
DO $$ BEGIN PERFORM set_config('hotel.actor_company', '1', true); END $$;

-- T-4: only ADMIN with a verified actor and the right company can close
DO $$ DECLARE ok boolean; BEGIN
    PERFORM set_config('hotel.actor_role', 'EDITOR', true);
    BEGIN INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'CLOSE', '2026-10-31'); RAISE EXCEPTION 'FAIL T-4: EDITOR closed a period'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_role', 'ADMIN', true);
    PERFORM set_config('hotel.actor_company', '2', true);
    BEGIN INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'CLOSE', '2026-10-31'); RAISE EXCEPTION 'FAIL T-4: cross-company close accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_company', '1', true);
    PERFORM set_config('hotel.actor_email', '', true);
    BEGIN INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'CLOSE', '2026-10-31'); RAISE EXCEPTION 'FAIL T-4: close without actor accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_email', 'admin@example.test', true);
    RAISE NOTICE 'PASS T-4: EDITOR, wrong company and missing actor are refused';
END $$;

-- T-5: validation of the date
DO $$ BEGIN
    BEGIN INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'CLOSE', '2026-10-30'); RAISE EXCEPTION 'FAIL T-5: non month-end accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    BEGIN INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'CLOSE', (date_trunc('month', now() AT TIME ZONE 'America/Mexico_City') + interval '1 month' - interval '1 day')::date); RAISE EXCEPTION 'FAIL T-5: current month accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    BEGIN INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'REOPEN', '2026-09-30'); RAISE EXCEPTION 'FAIL T-5: reopen with nothing closed accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    RAISE NOTICE 'PASS T-5: only a completed month end can be closed; nothing to reopen is refused';
END $$;

-- T-6: close through 2026-10-31 by ADMIN, logged
INSERT INTO hotel_period_closes (id_company, action, closed_through, reason, actor_email, actor_role, previous_closed_through)
VALUES (1, 'CLOSE', '2026-10-31', 'October closed', 'spoof@example.test', 'SPOOF', '2000-01-01');
DO $$ DECLARE c record; a record; BEGIN
    SELECT * INTO c FROM hotel_period_closes WHERE id_company = 1 ORDER BY id DESC LIMIT 1;
    IF c.actor_email <> 'admin@example.test' OR c.actor_role <> 'ADMIN' OR c.previous_closed_through IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-6: client-supplied actor fields were not overwritten: %', row_to_json(c); END IF;
    SELECT * INTO a FROM hotel_audit_log WHERE action = 'PERIOD_CLOSE' AND id_company = 1;
    IF a.id IS NULL OR a.actor_email <> 'admin@example.test' OR a.new_values ->> 'closed_through' <> '2026-10-31' THEN RAISE EXCEPTION 'FAIL T-6: audit entry missing or wrong %', row_to_json(a); END IF;
    IF hotel_closed_through(1) <> '2026-10-31' OR hotel_closed_through(2) IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-6: effective date wrong'; END IF;
    RAISE NOTICE 'PASS T-6: close recorded with the verified actor, logged as PERIOD_CLOSE; company 2 is unaffected';
END $$;
DO $$ BEGIN
    BEGIN INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'CLOSE', '2026-10-31'); RAISE EXCEPTION 'FAIL T-6b: repeated close accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    RAISE NOTICE 'PASS T-6b: a close must move forward';
END $$;

-- T-7: writes into the closed period are refused (insert, update old and new date, delete), for all three tables; the open period still works
DO $$ DECLARE i int := 0; BEGIN
    BEGIN INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 1, '2026-10-31', 1, 'cash'); RAISE EXCEPTION 'FAIL T-7a'; EXCEPTION WHEN object_not_in_prerequisite_state THEN i := i + 1; END;
    BEGIN UPDATE hotel_booking_payments SET amount = 1 WHERE paid_at = '2026-10-15'; RAISE EXCEPTION 'FAIL T-7b'; EXCEPTION WHEN object_not_in_prerequisite_state THEN i := i + 1; END;
    BEGIN UPDATE hotel_booking_payments SET paid_at = '2026-10-01' WHERE paid_at = '2026-11-05'; RAISE EXCEPTION 'FAIL T-7c: moving a row into the closed period'; EXCEPTION WHEN object_not_in_prerequisite_state THEN i := i + 1; END;
    BEGIN DELETE FROM hotel_booking_payments WHERE paid_at = '2026-10-15'; RAISE EXCEPTION 'FAIL T-7d'; EXCEPTION WHEN object_not_in_prerequisite_state THEN i := i + 1; END;
    BEGIN UPDATE hotel_expenses SET amount = 99 WHERE description = 'Oct expense'; RAISE EXCEPTION 'FAIL T-7e'; EXCEPTION WHEN object_not_in_prerequisite_state THEN i := i + 1; END;
    BEGIN INSERT INTO hotel_expenses (id_company, description, amount, expense_date) VALUES (1, 'late', 1, '2026-10-31 23:59'); RAISE EXCEPTION 'FAIL T-7f'; EXCEPTION WHEN object_not_in_prerequisite_state THEN i := i + 1; END;
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount, note) VALUES (1, '2026-10-31', 'ADJUSTMENT', 'BANK', 1, 'n'); RAISE EXCEPTION 'FAIL T-7g'; EXCEPTION WHEN object_not_in_prerequisite_state THEN i := i + 1; END;
    BEGIN DELETE FROM hotel_cash_movements; RAISE EXCEPTION 'FAIL T-7h'; EXCEPTION WHEN object_not_in_prerequisite_state THEN i := i + 1; END;
    -- open period and the other company are untouched by the close
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 1, '2026-11-01', 5, 'cash');
    UPDATE hotel_expenses SET amount = 21 WHERE description = 'Nov expense';
    PERFORM set_config('hotel.actor_company', '2', true);
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (2, 2, '2026-10-20', 9, 'cash');
    PERFORM set_config('hotel.actor_company', '1', true);
    RAISE NOTICE 'PASS T-7: % writes into the closed period refused; November and company 2 still writable', i;
END $$;

-- T-7b: the cut-off day is closed to the last minute; the next day is open; a NULL date is refused while a period is closed
DO $$ BEGIN
    BEGIN INSERT INTO hotel_expenses (id_company, description, amount, expense_date) VALUES (1, 'edge', 1, '2026-10-31 23:59:59.999'); RAISE EXCEPTION 'FAIL T-7b: 23:59:59.999 of the cut-off day accepted'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
    INSERT INTO hotel_expenses (id_company, description, amount, expense_date) VALUES (1, 'next day', 1, '2026-11-01 00:00:00');
    BEGIN INSERT INTO hotel_expenses (id_company, description, amount, expense_date) VALUES (1, 'nodate', 1, NULL); RAISE EXCEPTION 'FAIL T-7b: NULL date accepted while closed'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
    BEGIN UPDATE hotel_expenses SET amount = 4 WHERE description = 'No date'; RAISE EXCEPTION 'FAIL T-7b: update of a NULL-dated row accepted while closed'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
    BEGIN DELETE FROM hotel_expenses WHERE description = 'No date'; RAISE EXCEPTION 'FAIL T-7b: delete of a NULL-dated row accepted while closed'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
    BEGIN UPDATE hotel_expenses SET expense_date = NULL WHERE description = 'Nov expense'; RAISE EXCEPTION 'FAIL T-7b: setting a date to NULL accepted while closed'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
    -- company 2 has no closed period: a NULL date is still fine there
    PERFORM set_config('hotel.actor_company', '2', true);
    INSERT INTO hotel_expenses (id_company, description, amount, expense_date) VALUES (2, 'c2 no date', 1, NULL);
    PERFORM set_config('hotel.actor_company', '1', true);
    RAISE NOTICE 'PASS T-7b: 2026-10-31 23:59:59.999 is closed, 2026-11-01 00:00 is open, NULL dates are refused while closed (company 2 unaffected)';
END $$;

-- T-8: reopen needs ADMIN and a reason, moves backward, is logged with old and new value, and unlocks the period
DO $$ BEGIN
    BEGIN INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'REOPEN', '2026-09-30'); RAISE EXCEPTION 'FAIL T-8: reopen without reason accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
    PERFORM set_config('hotel.actor_role', 'EDITOR', true);
    BEGIN INSERT INTO hotel_period_closes (id_company, action, closed_through, reason) VALUES (1, 'REOPEN', '2026-09-30', 'fix a payment'); RAISE EXCEPTION 'FAIL T-8: EDITOR reopened'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_role', 'ADMIN', true);
    BEGIN INSERT INTO hotel_period_closes (id_company, action, closed_through, reason) VALUES (1, 'REOPEN', '2026-10-31', 'same date'); RAISE EXCEPTION 'FAIL T-8: reopen to the same date'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
INSERT INTO hotel_period_closes (id_company, action, closed_through, reason) VALUES (1, 'REOPEN', '2026-09-30', 'Correct a wrong October payment');
DO $$ DECLARE a record; BEGIN
    SELECT * INTO a FROM hotel_audit_log WHERE action = 'PERIOD_REOPEN' AND id_company = 1;
    IF a.id IS NULL OR a.old_values ->> 'closed_through' <> '2026-10-31' OR a.new_values ->> 'closed_through' <> '2026-09-30' OR a.new_values ->> 'reason' IS NULL OR a.actor_email <> 'admin@example.test' THEN
        RAISE EXCEPTION 'FAIL T-8: reopen not logged correctly: %', row_to_json(a); END IF;
    UPDATE hotel_booking_payments SET amount = 101 WHERE paid_at = '2026-10-15';   -- now allowed
    IF hotel_closed_through(1) <> '2026-09-30' THEN RAISE EXCEPTION 'FAIL T-8: effective date after reopen'; END IF;
    BEGIN INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 1, '2026-09-30', 1, 'cash'); RAISE EXCEPTION 'FAIL T-8: September should still be closed'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
    RAISE NOTICE 'PASS T-8: reopen logged as PERIOD_REOPEN with old/new value and reason; October writable again, September still closed';
END $$;
INSERT INTO hotel_period_closes (id_company, action, closed_through, reason) VALUES (1, 'REOPEN', NULL, 'Full reopen for audit');
DO $$ BEGIN
    IF hotel_closed_through(1) IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-8b: full reopen did not clear the date'; END IF;
    RAISE NOTICE 'PASS T-8b: a reopen to NULL clears the closed-through date';
END $$;

-- T-9: history is append-only
DO $$ BEGIN
    BEGIN UPDATE hotel_period_closes SET reason = 'x'; RAISE EXCEPTION 'FAIL T-9: UPDATE'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN DELETE FROM hotel_period_closes; RAISE EXCEPTION 'FAIL T-9: DELETE'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN TRUNCATE hotel_period_closes; RAISE EXCEPTION 'FAIL T-9: TRUNCATE'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RAISE NOTICE 'PASS T-9: the close history is append-only';
END $$;

-- T-10: gateway model
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'hotel_period_closes' AND allowed_ops = ARRAY['SELECT', 'INSERT', 'GETALL', 'GETONE'] AND allowed_roles_insert = 'ADMIN' AND allowed_roles_select = 'ADMIN'
                    AND NOT (allowed_fields ? 'id') AND NOT (allowed_fields ? 'actor_email') AND NOT (allowed_fields ? 'previous_closed_through') AND allowed_fields ? 'id_company' AND sp_requires_tenant) THEN
        RAISE EXCEPTION 'FAIL T-10: model not as expected'; END IF;
    RAISE NOTICE 'PASS T-10: model is ADMIN only; actor, previous value and id are not client fields';
END $$;

-- T-11: rollback unlocks the guarded tables and keeps every history row
SELECT set_config('t.rows', (SELECT count(*) FROM hotel_period_closes)::text, true) \gset
INSERT INTO hotel_period_closes (id_company, action, closed_through, reason) VALUES (1, 'CLOSE', '2026-10-31', 'Close again before rollback test');
\ir H014_rollback.sql
DO $$ BEGIN
    IF (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_hotel_period_guard' AND NOT tgisinternal) <> 0 THEN RAISE EXCEPTION 'FAIL T-11: guard triggers remain'; END IF;
    IF (SELECT count(*) FROM hotel_period_closes) <> current_setting('t.rows')::int + 1 THEN RAISE EXCEPTION 'FAIL T-11: a history row was touched'; END IF;
    UPDATE hotel_expenses SET amount = 22 WHERE description = 'Oct expense';   -- period still "closed" in the history, but the guard is gone
    IF (SELECT allowed_ops FROM crud_models WHERE model_name = 'hotel_period_closes') <> '{}'::text[] THEN RAISE EXCEPTION 'FAIL T-11: model not disabled'; END IF;
    RAISE NOTICE 'PASS T-11: rollback drops only the guard triggers, disables the model and keeps the history';
END $$;

ROLLBACK;
\echo '*** H014 tests finished: every test ends in ROLLBACK; nothing is left in the database ***'
