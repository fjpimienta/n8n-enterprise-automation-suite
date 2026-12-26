-- H017_tests.sql: tests for H017_shift_cash_cuts.sql and H017_rollback.sql (builds H010, H013, H014, H015 and H016 first, in a stand-in schema).
-- Run ONLY against a disposable EMPTY database; refuses to run without the explicit sandbox setting. One transaction, ends in ROLLBACK.
-- Run from this folder:  PGOPTIONS='-c h017.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H017_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
\set company 1
\set start_date 2027-01-01
BEGIN;

DO $$ BEGIN
    IF coalesce(current_setting('h017.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h017.sandbox=yes). These tests are for a disposable database only.';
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
INSERT INTO hotel_bookings (id_company, status, payment_status, total_amount, check_in) VALUES (1, 'confirmed', 'pending', 1000, now()), (1, 'confirmed', 'pending', 800, now()), (2, 'confirmed', 'pending', 500, now());

-- T-2: refuses before H015 / H016 exist
\set apply true
\ir H010_hotel_cash_ledger.sql
\ir H013_hotel_audit_log.sql
\ir H014_period_close.sql
\set apply false
\set ON_ERROR_STOP off
SAVEPOINT s_noh015;
\ir H017_shift_cash_cuts.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_noh015;
\set apply true
\ir H015_bank_cash_reconciliation.sql
\set apply false
\set ON_ERROR_STOP off
SAVEPOINT s_noh016;
\ir H017_shift_cash_cuts.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_noh016;
\set apply true
\ir H016_expense_method_corrections.sql
\set apply false
DO $$ BEGIN
    IF to_regclass('public.hotel_shift_cuts') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-2: H017 created objects without its prerequisites'; END IF;
    RAISE NOTICE 'PASS T-2: H017 refuses to run without H015 and without H016 (see the two ABORT lines above)';
END $$;

-- Helpers: act as a user, record a cut with what the view shows, expect an error code
CREATE FUNCTION pg_temp.act(p_email text, p_role text, p_company int) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('hotel.actor_email', p_email, true), set_config('hotel.actor_role', p_role, true), set_config('hotel.actor_company', p_company::text, true); $$;
CREATE FUNCTION pg_temp.eq(p_what text, p_got numeric, p_want numeric) RETURNS void LANGUAGE plpgsql AS $$
    BEGIN IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: got %, expected %', p_what, p_got, p_want; END IF; END $$;
SELECT pg_temp.act('admin@example.test', 'ADMIN', 1) \gset t_
INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 1, (now() AT TIME ZONE 'America/Mexico_City')::date, 300, 'cash');
INSERT INTO hotel_expenses (id_company, description, amount, payment_method) VALUES (1, 'before the first cut', 40, 'Efectivo');

-- T-3: dry run, rehearsal, apply, idempotent
\ir H017_shift_cash_cuts.sql
DO $$ BEGIN IF to_regclass('public.hotel_shift_cuts') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: dry run created a table'; END IF; END $$;
\set rehearse true
SAVEPOINT s_rehearse;
\ir H017_shift_cash_cuts.sql
DO $$ BEGIN IF to_regclass('public.hotel_shift_cuts') IS NULL THEN RAISE EXCEPTION 'FAIL T-3: rehearsal did not run the full path'; END IF; END $$;
ROLLBACK TO SAVEPOINT s_rehearse;
\set rehearse false
\set apply true
\ir H017_shift_cash_cuts.sql
\ir H017_shift_cash_cuts.sql
\set apply false
DO $$ BEGIN
    IF current_setting('h017.noop') <> 'true' THEN RAISE EXCEPTION 'FAIL T-3: second apply was not a no-op'; END IF;
    RAISE NOTICE 'PASS T-3: dry run writes nothing, the rehearsal runs, apply works and is idempotent';
END $$;

CREATE FUNCTION pg_temp.cut(p_counted numeric, p_withdrawn numeric DEFAULT 0, p_note text DEFAULT NULL, p_company int DEFAULT 1) RETURNS hotel_shift_cuts LANGUAGE plpgsql AS $$
    DECLARE r hotel_shift_cuts; BEGIN
    INSERT INTO hotel_shift_cuts (id_company, previous_id, expected_cash, counted_cash, withdrawn_cash, note)
    SELECT p_company, o.previous_id, o.expected_cash, p_counted, p_withdrawn, p_note FROM vw_hotel_shift_open o WHERE o.id_company = p_company RETURNING * INTO r;
    RETURN r; END $$;
CREATE FUNCTION pg_temp.refused(p_what text, p_code text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
    BEGIN
        BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE p_code || '%' THEN RAISE EXCEPTION 'FAIL %: wrong error %', p_what, SQLERRM; END IF;
            RETURN;
        END;
        RAISE EXCEPTION 'FAIL %: it was accepted', p_what;
    END $$;

-- T-4: the first cut only sets the starting fund; older rows never reach a cut
DO $$ DECLARE r hotel_shift_cuts; o record; BEGIN
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    IF o.previous_id IS NOT NULL OR o.expected_cash IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-4: a company without cuts must have no expected amount'; END IF;
    PERFORM pg_temp.act('reception@example.test', 'EDITOR', 1);
    r := pg_temp.cut(1500, 1000);
    PERFORM pg_temp.eq('T-4 expected', r.expected_cash, 1500); PERFORM pg_temp.eq('T-4 difference', r.difference, 0); PERFORM pg_temp.eq('T-4 left', r.left_cash, 500);
    IF r.closed_by <> 'reception@example.test' OR r.closed_by_role <> 'EDITOR' OR r.previous_id IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-4: actor'; END IF;
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-4 next expected', o.expected_cash, 500); PERFORM pg_temp.eq('T-4 next in', o.cash_in, 0);
    RAISE NOTICE 'PASS T-4: the first cut sets the fund; what was recorded before is not counted';
END $$;

-- T-5: a normal shift: cash in, refund, other methods, expenses in cash and by transfer, not approved and deleted ones, other company
DO $$ DECLARE d date := (now() AT TIME ZONE 'America/Mexico_City')::date; r hotel_shift_cuts; o record; BEGIN
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 1, d, 700, 'cash'), (1, 1, d, -50.50, 'cash'), (1, 2, d, 200, 'transfer'), (1, 2, d, 90, 'credit_card'), (1, 2, d, 400, 'cash');
    INSERT INTO hotel_expenses (id_company, description, amount, payment_method, status) VALUES (1, 'cash', 119.996, 'Efectivo', 'APPROVED'), (1, 'transfer', 80, 'Transferencia', 'APPROVED'),
        (1, 'not approved', 999, 'Efectivo', 'PENDING'), (1, 'deleted', 999, 'Efectivo', 'DELETED');
    PERFORM pg_temp.act('other@example.test', 'ADMIN', 2);
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (2, 3, d, 5000, 'cash');
    PERFORM pg_temp.act('reception@example.test', 'EDITOR', 1);
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-5 in', o.cash_in, 1049.50); PERFORM pg_temp.eq('T-5 in count', o.cash_in_count, 3); PERFORM pg_temp.eq('T-5 out', o.cash_out, 120);
    PERFORM pg_temp.eq('T-5 expected', o.expected_cash, 1429.50);
    PERFORM pg_temp.refused('T-5 no note', 'SHIFT_NOTE_REQUIRED', 'SELECT pg_temp.cut(1400)');
    PERFORM pg_temp.refused('T-5 short note', 'SHIFT_NOTE_REQUIRED', 'SELECT pg_temp.cut(1400, 0, ''  abc  '')');
    r := pg_temp.cut(1400, 900, 'missing change');
    PERFORM pg_temp.eq('T-5 difference', r.difference, -29.50); PERFORM pg_temp.eq('T-5 left', r.left_cash, 500);
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-5 next', o.expected_cash, 500);
    RAISE NOTICE 'PASS T-5: only effective cash of this company counts; a difference needs a note; the next shift starts with the cash left';
END $$;

-- T-6: corrections of the method inside the shift count; corrections of rows of an earlier cut do not
DO $$ DECLARE d date := (now() AT TIME ZONE 'America/Mexico_City')::date; o record; p int; e int; BEGIN
    PERFORM pg_temp.act('admin@example.test', 'ADMIN', 1);
    SELECT min(id) INTO p FROM hotel_booking_payments WHERE id_company = 1 AND method = 'transfer';
    INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p, 'cash', 'captured wrong');
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-6 earlier cut', o.expected_cash, 500);
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 1, d, 60, 'transfer') RETURNING id INTO p;
    INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p, 'cash', 'captured wrong');
    INSERT INTO hotel_expenses (id_company, description, amount, payment_method) VALUES (1, 'cash?', 25, 'Efectivo') RETURNING id INTO e;
    INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, e, 'Transferencia', 'captured wrong');
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-6 this shift', o.expected_cash, 560);
    RAISE NOTICE 'PASS T-6: method corrections count inside the shift and never change an earlier cut';
END $$;

-- T-7: late captures (dated before the day of the previous cut) are reported, not counted
DO $$ DECLARE d date := (now() AT TIME ZONE 'America/Mexico_City')::date; o record; BEGIN
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 1, d - 1, 77, 'cash');
    INSERT INTO hotel_expenses (id_company, description, amount, payment_method, expense_date) VALUES (1, 'late', 7, 'Efectivo', d - 1);
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-7 expected', o.expected_cash, 560); PERFORM pg_temp.eq('T-7 late', o.late_cash, 70);
    RAISE NOTICE 'PASS T-7: late captures are reported apart';
END $$;

-- T-8: cancelled bookings. Booking 2 has 400 in cash counted by an earlier cut (plus 200 corrected to cash); cancelling returns them, activating again adds them back
DO $$ DECLARE d date := (now() AT TIME ZONE 'America/Mexico_City')::date; o record; r hotel_shift_cuts; BEGIN
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 2, d, 30, 'cash');
    UPDATE hotel_bookings SET status = 'cancelled' WHERE id = 2;
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-8 cancelled', o.cancelled_cash, -600); PERFORM pg_temp.eq('T-8 in', o.cash_in, 60); PERFORM pg_temp.eq('T-8 expected', o.expected_cash, -40);
    UPDATE hotel_bookings SET status = 'confirmed' WHERE id = 2;
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-8 undone', o.expected_cash, 590);
    UPDATE hotel_bookings SET status = 'cancelled' WHERE id = 2;
    r := pg_temp.cut(0, 0, 'returned by transfer');
    PERFORM pg_temp.eq('T-8 difference', r.difference, 40);
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-8 next', o.expected_cash, 0);
    UPDATE hotel_bookings SET status = 'confirmed' WHERE id = 2;
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 1;
    PERFORM pg_temp.eq('T-8 active again', o.expected_cash, 630);
    RAISE NOTICE 'PASS T-8: a cancelled booking takes its cash out once, in the shift of the cancellation';
END $$;

-- T-9: refusals
DO $$ BEGIN
    PERFORM pg_temp.act('reception@example.test', 'EDITOR', 1);
    PERFORM pg_temp.refused('T-9 stale amount', 'SHIFT_CHANGED', 'INSERT INTO hotel_shift_cuts (id_company, previous_id, expected_cash, counted_cash, note) SELECT 1, previous_id, expected_cash - 1, 10, ''a long note'' FROM vw_hotel_shift_open WHERE id_company = 1');
    PERFORM pg_temp.refused('T-9 stale cut', 'SHIFT_CHANGED', 'INSERT INTO hotel_shift_cuts (id_company, previous_id, expected_cash, counted_cash, note) SELECT 1, NULL, expected_cash, 10, ''a long note'' FROM vw_hotel_shift_open WHERE id_company = 1');
    PERFORM pg_temp.refused('T-9 not seen', 'SHIFT_CHANGED', 'INSERT INTO hotel_shift_cuts (id_company, previous_id, counted_cash, note) SELECT 1, previous_id, 10, ''a long note'' FROM vw_hotel_shift_open WHERE id_company = 1');
    PERFORM pg_temp.refused('T-9 negative', 'SHIFT_COUNT_INVALID', 'SELECT pg_temp.cut(-1, 0, ''a long note'')');
    PERFORM pg_temp.refused('T-9 NaN', 'SHIFT_COUNT_INVALID', 'SELECT pg_temp.cut(''NaN'', 0, ''a long note'')');
    PERFORM pg_temp.refused('T-9 no count', 'SHIFT_COUNT_INVALID', 'SELECT pg_temp.cut(NULL, 0, ''a long note'')');
    PERFORM pg_temp.refused('T-9 withdrawn', 'SHIFT_WITHDRAWN_INVALID', 'SELECT pg_temp.cut(10, 11, ''a long note'')');
    PERFORM pg_temp.act('reception@example.test', 'EDITOR', 2);
    PERFORM pg_temp.refused('T-9 company', 'SHIFT_COMPANY_MISMATCH', 'SELECT pg_temp.cut(630)');
    PERFORM pg_temp.act('reception@example.test', 'VIEWER', 1);
    PERFORM pg_temp.refused('T-9 role', 'SHIFT_ROLE_NOT_ALLOWED', 'SELECT pg_temp.cut(630)');
    PERFORM pg_temp.act('', 'ADMIN', 1);
    PERFORM pg_temp.refused('T-9 actor', 'SHIFT_ACTOR_REQUIRED', 'SELECT pg_temp.cut(630)');
    PERFORM pg_temp.act('admin@example.test', 'ADMIN', 1);
    PERFORM pg_temp.refused('T-9 update', 'hotel_shift_cuts is append-only', 'UPDATE hotel_shift_cuts SET note = ''x''');
    PERFORM pg_temp.refused('T-9 delete', 'hotel_shift_cuts is append-only', 'DELETE FROM hotel_shift_cuts');
    PERFORM pg_temp.refused('T-9 truncate', 'hotel_shift_cuts is append-only', 'TRUNCATE hotel_shift_cuts');
    RAISE NOTICE 'PASS T-9: stale amounts, bad amounts, other company, other role, no actor, update and delete are refused';
END $$;

-- T-10: amounts sent by a client are never trusted; the audit log has one entry per cut; company 2 has its own chain
DO $$ DECLARE r hotel_shift_cuts; o record; BEGIN
    INSERT INTO hotel_shift_cuts (id_company, previous_id, expected_cash, counted_cash, withdrawn_cash, difference, left_cash, cash_in, closed_by, created_at, last_payment_id)
    SELECT 1, previous_id, expected_cash, 630, 130, 9, 9, 9, 'forged', '2020-01-01', 0 FROM vw_hotel_shift_open WHERE id_company = 1 RETURNING * INTO r;
    PERFORM pg_temp.eq('T-10 difference', r.difference, 0); PERFORM pg_temp.eq('T-10 left', r.left_cash, 500);
    IF r.closed_by <> 'admin@example.test' OR r.created_at < now() OR r.last_payment_id = 0 THEN RAISE EXCEPTION 'FAIL T-10: forged values were stored'; END IF;
    PERFORM pg_temp.eq('T-10 audit', (SELECT count(*) FROM hotel_audit_log WHERE table_name = 'hotel_shift_cuts' AND id_company = 1), (SELECT count(*) FROM hotel_shift_cuts WHERE id_company = 1));
    PERFORM pg_temp.act('other@example.test', 'ADMIN', 2);
    SELECT * INTO o FROM vw_hotel_shift_open WHERE id_company = 2;
    IF o.previous_id IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-10: company 2 sees a cut of company 1'; END IF;
    r := pg_temp.cut(90, 0, NULL, 2);
    PERFORM pg_temp.eq('T-10 company 2', r.expected_cash, 90);
    RAISE NOTICE 'PASS T-10: server-side values, audited, one chain per company';
END $$;

-- T-11: rollback disables the models and keeps the rows; enable=true switches them on again
\set enable false
\set apply true
\ir H017_rollback.sql
DO $$ BEGIN
    IF (SELECT count(*) FROM crud_models WHERE model_name LIKE 'hotel_shift_%' AND allowed_ops = '{}'::text[]) <> 2 OR (SELECT count(*) FROM hotel_shift_cuts) <> 5 THEN RAISE EXCEPTION 'FAIL T-11'; END IF;
END $$;
\set enable true
\ir H017_rollback.sql
DO $$ BEGIN
    IF (SELECT count(*) FROM crud_models WHERE (model_name = 'hotel_shift_cuts' AND 'INSERT' = ANY (allowed_ops)) OR (model_name = 'hotel_shift_open' AND NOT 'INSERT' = ANY (allowed_ops) AND 'GETALL' = ANY (allowed_ops))) <> 2 THEN RAISE EXCEPTION 'FAIL T-11: enable'; END IF;
    RAISE NOTICE 'PASS T-11: rollback disables only the gateway models; every cut stays; enable=true restores them';
END $$;

ROLLBACK;
\echo '*** H017 TESTS FINISHED: everything was rolled back ***'
