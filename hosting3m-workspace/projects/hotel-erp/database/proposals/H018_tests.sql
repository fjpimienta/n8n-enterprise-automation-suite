-- H018_tests.sql: tests for H018_payment_corrections.sql and H018_rollback.sql (builds H010, H013, H014, H015, H016 and H017 first, in a stand-in schema).
-- Run ONLY against a disposable EMPTY database; refuses to run without the explicit sandbox setting. One transaction, ends in ROLLBACK.
-- Run from this folder:  PGOPTIONS='-c h018.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H018_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
\set company 1
\set start_date 2027-01-01
BEGIN;

DO $$ BEGIN
    IF coalesce(current_setting('h018.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h018.sandbox=yes). These tests are for a disposable database only.';
    END IF;
    IF to_regclass('public.hotel_bookings') IS NOT NULL THEN RAISE EXCEPTION 'REFUSING TO RUN: hotel_bookings already exists; use an EMPTY disposable database.'; END IF;
    RAISE NOTICE 'PASS T-1: sandbox setting present and the database is empty';
END $$;

CREATE TABLE companys (id_company serial PRIMARY KEY, company_name varchar NOT NULL);
INSERT INTO companys (id_company, company_name) VALUES (1, 'Hotel'), (2, 'Other');
CREATE TABLE hotel_bookings (id serial PRIMARY KEY, id_company integer NOT NULL, status varchar, payment_status varchar, total_amount numeric, amount_paid numeric DEFAULT 0,
                             payment_method varchar, check_in timestamptz NOT NULL, created_at timestamp DEFAULT now());
CREATE TABLE hotel_expenses (id serial PRIMARY KEY, id_company integer NOT NULL, description varchar, amount numeric NOT NULL, category varchar, payment_method varchar,
                             expense_date timestamp DEFAULT now(), status varchar NOT NULL DEFAULT 'APPROVED', expense_type varchar);
CREATE TABLE crud_models (id serial PRIMARY KEY, model_name text, table_name text, primary_key text, allowed_fields jsonb, default_filter text, created_at timestamp DEFAULT now(),
                          schema_json jsonb, allowed_ops text[], hooks jsonb, allowed_roles_select text, allowed_roles_insert text, allowed_roles_update text, allowed_roles_delete text,
                          joins jsonb, is_global boolean, sp_requires_tenant boolean);
-- 1: marked paid without money; 2: money recorded twice; 3: web request; 4: cancelled; 5: other company; 6: checked out, two methods
INSERT INTO hotel_bookings (id_company, status, payment_status, total_amount, amount_paid, check_in) VALUES
    (1, 'checked_out', 'paid', 1000, 1000, now()), (1, 'confirmed', 'paid', 800, 800, now()), (1, 'pending', 'pending', 600, 0, now()),
    (1, 'cancelled', 'partial', 500, 100, now()), (2, 'confirmed', 'pending', 500, 0, now()), (1, 'checked_out', 'paid', 900, 900, now());

-- T-2: refuses before H015 exists
\set apply true
\ir H010_hotel_cash_ledger.sql
\ir H013_hotel_audit_log.sql
\ir H014_period_close.sql
\set apply false
\set ON_ERROR_STOP off
SAVEPOINT s_noh015;
\ir H018_payment_corrections.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_noh015;
\set apply true
\ir H015_bank_cash_reconciliation.sql
\ir H016_expense_method_corrections.sql
\ir H017_shift_cash_cuts.sql
\set apply false
DO $$ BEGIN
    IF to_regprocedure('public.hotel_h018_correction_before()') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-2: H018 created objects without its prerequisites'; END IF;
    RAISE NOTICE 'PASS T-2: H018 refuses to run without H015 (see the ABORT line above)';
END $$;

-- Helpers
CREATE FUNCTION pg_temp.act(p_email text, p_role text, p_company int) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('hotel.actor_email', p_email, true), set_config('hotel.actor_role', p_role, true), set_config('hotel.actor_company', p_company::text, true); $$;
CREATE FUNCTION pg_temp.eq(p_what text, p_got numeric, p_want numeric) RETURNS void LANGUAGE plpgsql AS $$
    BEGIN IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: got %, expected %', p_what, p_got, p_want; END IF; END $$;
CREATE FUNCTION pg_temp.same(p_what text, p_got text, p_want text) RETURNS void LANGUAGE plpgsql AS $$
    BEGIN IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: got %, expected %', p_what, p_got, p_want; END IF; END $$;
CREATE FUNCTION pg_temp.refused(p_what text, p_code text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
    BEGIN
        BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%' || p_code || '%' THEN RAISE EXCEPTION 'FAIL %: wrong error %', p_what, SQLERRM; END IF;
            RETURN;
        END;
        RAISE EXCEPTION 'FAIL %: it was accepted', p_what;
    END $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'America/Mexico_City')::date; $$;
SELECT pg_temp.act('admin@example.test', 'ADMIN', 1) \gset t_
INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES
    (1, 2, pg_temp.today(), 800, 'cash'), (1, 2, pg_temp.today(), 800, 'cash'), (1, 6, pg_temp.today(), 400, 'cash'), (1, 6, pg_temp.today(), 500, 'transfer');

-- T-3: dry run, rehearsal, apply, idempotent
\ir H018_payment_corrections.sql
DO $$ BEGIN IF to_regprocedure('public.hotel_h018_correction_before()') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: dry run created a function'; END IF; END $$;
\set rehearse true
SAVEPOINT s_rehearse;
\ir H018_payment_corrections.sql
DO $$ BEGIN IF to_regprocedure('public.hotel_h018_correction_before()') IS NULL THEN RAISE EXCEPTION 'FAIL T-3: rehearsal did not run the full path'; END IF; END $$;
ROLLBACK TO SAVEPOINT s_rehearse;
\set rehearse false
\set apply true
\ir H018_payment_corrections.sql
\ir H018_payment_corrections.sql
\set apply false
DO $$ BEGIN
    IF current_setting('h018.noop') <> 'true' THEN RAISE EXCEPTION 'FAIL T-3: second apply was not a no-op'; END IF;
    RAISE NOTICE 'PASS T-3: dry run writes nothing, the rehearsal runs, apply works and is idempotent';
END $$;

CREATE FUNCTION pg_temp.fix(p_booking int, p_total numeric, p_method text DEFAULT 'cash', p_day date DEFAULT NULL, p_reason text DEFAULT 'counted by hand', p_company int DEFAULT 1)
RETURNS hotel_booking_payments LANGUAGE plpgsql AS $$
    DECLARE r hotel_booking_payments; BEGIN
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, method, reason, corrected_total) VALUES (p_company, p_booking, coalesce(p_day, pg_temp.today()), p_method, p_reason, p_total) RETURNING * INTO r;
    RETURN r; END $$;

-- T-4: ordinary payments are as before, for reception too
DO $$ DECLARE r record; BEGIN
    PERFORM pg_temp.act('reception@example.test', 'EDITOR', 1);
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 3, pg_temp.today(), 50, 'cash') RETURNING * INTO r;
    PERFORM pg_temp.eq('T-4 amount', r.amount, 50);
    PERFORM pg_temp.eq('T-4 booking untouched', (SELECT amount_paid FROM hotel_bookings WHERE id = 3), 0);
    PERFORM pg_temp.refused('T-4 zero', 'hotel_booking_payments_amount_chk', 'INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 3, current_date, 0, ''cash'')');
    PERFORM pg_temp.refused('T-4 no amount', 'null value', 'INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, method) VALUES (1, 3, current_date, ''cash'')');
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 3, pg_temp.today(), -50, 'cash');
    RAISE NOTICE 'PASS T-4: ordinary payments and refunds behave as before';
END $$;

-- First cut, so that what follows belongs to an open shift
DO $$ BEGIN INSERT INTO hotel_shift_cuts (id_company, counted_cash, withdrawn_cash) VALUES (1, 500, 0); END $$;

-- T-5: marked paid without money: only the booking changes, cash does not move
DO $$ DECLARE r hotel_booking_payments; b record; o record; BEGIN
    PERFORM pg_temp.act('admin@example.test', 'ADMIN', 1);
    r := pg_temp.fix(1, 0);
    PERFORM pg_temp.eq('T-5 amount', r.amount, 0); PERFORM pg_temp.same('T-5 method', r.method, 'transfer');
    SELECT * INTO b FROM hotel_bookings WHERE id = 1;
    PERFORM pg_temp.eq('T-5 paid', b.amount_paid, 0); PERFORM pg_temp.same('T-5 status', b.payment_status, 'pending'); PERFORM pg_temp.same('T-5 stay', b.status, 'checked_out');
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-5 shift', o.expected_cash, 500); PERFORM pg_temp.eq('T-5 shift rows', o.cash_in_count, 0);
    PERFORM pg_temp.refused('T-5 again', 'PAYFIX_NOTHING_TO_CORRECT', 'SELECT pg_temp.fix(1, 0)');
    RAISE NOTICE 'PASS T-5: a booking marked paid without money goes back to pending and no cash moves';
END $$;

-- T-6: the money was received and never recorded; part of it
DO $$ DECLARE r hotel_booking_payments; b record; o record; BEGIN
    r := pg_temp.fix(1, 400.50, 'cash');
    PERFORM pg_temp.eq('T-6 amount', r.amount, 400.50);
    SELECT * INTO b FROM hotel_bookings WHERE id = 1;
    PERFORM pg_temp.eq('T-6 paid', b.amount_paid, 400.50); PERFORM pg_temp.same('T-6 status', b.payment_status, 'partial');
    r := pg_temp.fix(1, 1000, 'transfer');
    PERFORM pg_temp.eq('T-6 rest', r.amount, 599.50); PERFORM pg_temp.same('T-6 paid status', (SELECT payment_status FROM hotel_bookings WHERE id = 1), 'paid');
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-6 shift', o.expected_cash, 900.50); PERFORM pg_temp.eq('T-6 shift rows', o.cash_in_count, 1);
    r := pg_temp.fix(3, 100);
    PERFORM pg_temp.same('T-6 request', (SELECT status || '/' || payment_status FROM hotel_bookings WHERE id = 3), 'confirmed/partial');
    r := pg_temp.fix(3, 0);
    PERFORM pg_temp.eq('T-6 undone', r.amount, -100);
    PERFORM pg_temp.same('T-6 stays confirmed', (SELECT status || '/' || payment_status FROM hotel_bookings WHERE id = 3), 'confirmed/pending');
    RAISE NOTICE 'PASS T-6: the missing money is recorded with its method, reaches the shift only in cash, and the booking follows';
END $$;

-- T-7: recorded twice; a method can not go below zero; a corrected method counts as the new one
DO $$ DECLARE r hotel_booking_payments; o record; c0 numeric; BEGIN
    SELECT expected_cash INTO c0 FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.refused('T-7 wrong method', 'PAYFIX_METHOD_SHORT', 'SELECT pg_temp.fix(2, 800, ''transfer'')');
    r := pg_temp.fix(2, 800, 'cash');
    PERFORM pg_temp.eq('T-7 amount', r.amount, -800); PERFORM pg_temp.eq('T-7 paid', (SELECT amount_paid FROM hotel_bookings WHERE id = 2), 800);
    PERFORM pg_temp.eq('T-7 drift', (SELECT count(*) FROM vw_booking_payment_drift WHERE booking_id IN (1, 2, 3)), 0);
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-7 shift', o.expected_cash, c0 - 800);
    PERFORM pg_temp.refused('T-7 two methods', 'PAYFIX_METHOD_SHORT', 'SELECT pg_temp.fix(6, 0, ''cash'')');
    r := pg_temp.fix(6, 500, 'cash'); PERFORM pg_temp.eq('T-7 first method', r.amount, -400);
    INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) SELECT 1, id, 'credit_card', 'it was a card' FROM hotel_booking_payments WHERE booking_id = 6 AND method = 'transfer';
    PERFORM pg_temp.refused('T-7 old method', 'PAYFIX_METHOD_SHORT', 'SELECT pg_temp.fix(6, 0, ''transfer'')');
    r := pg_temp.fix(6, 0, 'credit_card'); PERFORM pg_temp.eq('T-7 second method', r.amount, -500);
    RAISE NOTICE 'PASS T-7: a duplicate is taken out of its own method, one method at a time';
END $$;

-- T-8: the client never decides the amount; both rows are in the audit log with the user and the reason
DO $$ DECLARE r hotel_booking_payments; a record; m bigint; BEGIN
    SELECT max(id) INTO m FROM hotel_audit_log;
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method, reason, corrected_total) VALUES (1, 6, pg_temp.today(), 999999, 'cash', '  paid at the desk  ', 300) RETURNING * INTO r;
    PERFORM pg_temp.eq('T-8 amount', r.amount, 300); PERFORM pg_temp.same('T-8 reason', r.reason, 'paid at the desk');
    PERFORM pg_temp.eq('T-8 entries', (SELECT count(*) FROM hotel_audit_log WHERE id > m), 2);
    SELECT * INTO a FROM hotel_audit_log WHERE id > m AND table_name = 'hotel_booking_payments';
    PERFORM pg_temp.same('T-8 payment', a.actor_email || '/' || (a.new_values ->> 'reason'), 'admin@example.test/paid at the desk');
    SELECT * INTO a FROM hotel_audit_log WHERE id > m AND table_name = 'hotel_bookings';
    PERFORM pg_temp.same('T-8 booking', a.actor_email || '/' || (a.old_values ->> 'amount_paid') || '/' || (a.new_values ->> 'amount_paid'), 'admin@example.test/0.00/300.00');
    RAISE NOTICE 'PASS T-8: the database computes the amount and the log holds who, why, before and after';
END $$;

-- T-9: refusals leave nothing behind
DO $$ DECLARE n0 bigint; n1 bigint; BEGIN
    SELECT count(*) INTO n0 FROM hotel_booking_payments;
    PERFORM pg_temp.refused('T-9 no reason', 'PAYFIX_REASON_REQUIRED', 'SELECT pg_temp.fix(1, 10, ''cash'', NULL, NULL)');
    PERFORM pg_temp.refused('T-9 short reason', 'PAYFIX_REASON_REQUIRED', 'SELECT pg_temp.fix(1, 10, ''cash'', NULL, ''  abc  '')');
    PERFORM pg_temp.refused('T-9 long reason', 'PAYFIX_REASON_REQUIRED', 'SELECT pg_temp.fix(1, 10, ''cash'', NULL, repeat(''a'', 301))');
    PERFORM pg_temp.refused('T-9 no total', 'PAYFIX_TOTAL_INVALID', 'SELECT pg_temp.fix(1, NULL)');
    PERFORM pg_temp.refused('T-9 NaN', 'PAYFIX_TOTAL_INVALID', 'SELECT pg_temp.fix(1, ''NaN'')');
    PERFORM pg_temp.refused('T-9 negative', 'PAYFIX_TOTAL_INVALID', 'SELECT pg_temp.fix(1, -1)');
    PERFORM pg_temp.refused('T-9 above total', 'PAYFIX_TOTAL_INVALID', 'SELECT pg_temp.fix(1, 1000.01)');
    PERFORM pg_temp.refused('T-9 future', 'PAYFIX_DATE_INVALID', 'SELECT pg_temp.fix(1, 10, ''cash'', pg_temp.today() + 1)');
    PERFORM pg_temp.refused('T-9 cancelled', 'PAYFIX_BOOKING_CANCELLED', 'SELECT pg_temp.fix(4, 0)');
    PERFORM pg_temp.refused('T-9 other company', 'PAYFIX_BOOKING_NOT_FOUND', 'SELECT pg_temp.fix(5, 10)');
    PERFORM pg_temp.refused('T-9 method', 'hotel_booking_payments_method_chk', 'SELECT pg_temp.fix(2, 0, ''cash''); SELECT pg_temp.fix(2, 10, ''bitcoin'')');
    PERFORM pg_temp.refused('T-9 nothing', 'PAYFIX_NOTHING_TO_CORRECT', 'SELECT pg_temp.fix(1, 1000)');
    PERFORM pg_temp.act('reception@example.test', 'EDITOR', 1);
    PERFORM pg_temp.refused('T-9 EDITOR', 'PAYFIX_ADMIN_ONLY', 'SELECT pg_temp.fix(1, 10)');
    PERFORM pg_temp.act('admin@example.test', 'ADMIN', 2);
    PERFORM pg_temp.refused('T-9 company', 'PAYFIX_COMPANY_MISMATCH', 'SELECT pg_temp.fix(1, 10)');
    PERFORM pg_temp.act('', 'ADMIN', 1);
    PERFORM pg_temp.refused('T-9 actor', 'PAYFIX_ACTOR_REQUIRED', 'SELECT pg_temp.fix(1, 10)');
    PERFORM pg_temp.act('admin@example.test', 'ADMIN', 1);
    SELECT count(*) INTO n1 FROM hotel_booking_payments;
    PERFORM pg_temp.eq('T-9 rows', n1, n0);
    PERFORM pg_temp.eq('T-9 booking 1', (SELECT amount_paid FROM hotel_bookings WHERE id = 1), 1000);
    RAISE NOTICE 'PASS T-9: bad input, other role, other company, cancelled booking and no actor are refused and change nothing';
END $$;

-- T-10: a closed month refuses the date, and the booking stays as it was; the open month accepts it
DO $$ DECLARE v_last date := (date_trunc('month', pg_temp.today()) - interval '1 day')::date; r hotel_booking_payments; BEGIN
    INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'CLOSE', v_last);
    PERFORM pg_temp.refused('T-10 closed', 'PERIOD_CLOSED', format('SELECT pg_temp.fix(1, 900, ''transfer'', %L)', v_last));
    PERFORM pg_temp.eq('T-10 booking', (SELECT amount_paid FROM hotel_bookings WHERE id = 1), 1000);
    r := pg_temp.fix(1, 900, 'transfer');
    PERFORM pg_temp.eq('T-10 open month', r.amount, -100);
    RAISE NOTICE 'PASS T-10: closed months stay closed; the correction goes in the open month';
END $$;

-- T-11: rollback refuses corrections through the gateway fields and keeps the history; enable=true restores
\set enable false
\set apply true
\ir H018_rollback.sql
DO $$ BEGIN
    IF (SELECT allowed_fields FROM crud_models WHERE model_name = 'hotel_booking_payments') <> '["id_company", "booking_id", "paid_at", "amount", "method"]'::jsonb
       OR (SELECT count(*) FROM hotel_booking_payments WHERE corrected_total IS NOT NULL) = 0 THEN RAISE EXCEPTION 'FAIL T-11'; END IF;
END $$;
\set enable true
\ir H018_rollback.sql
DO $$ BEGIN
    IF NOT (SELECT allowed_fields @> '["reason", "corrected_total"]'::jsonb FROM crud_models WHERE model_name = 'hotel_booking_payments') THEN RAISE EXCEPTION 'FAIL T-11: enable'; END IF;
    RAISE NOTICE 'PASS T-11: rollback only changes the gateway fields; every correction stays; enable=true restores them';
END $$;

ROLLBACK;
\echo '*** H018 TESTS FINISHED: everything was rolled back ***'
