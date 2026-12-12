-- H015_tests.sql: tests for H015_bank_cash_reconciliation.sql and H015_rollback.sql (builds H010, H013 and H014 first, in a stand-in schema).
-- Run ONLY against a disposable EMPTY database; refuses to run without the explicit sandbox setting. One transaction, ends in ROLLBACK.
-- Run from this folder:  PGOPTIONS='-c h015.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H015_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
\set company 1
\set start_date 2027-01-01
BEGIN;

DO $$ BEGIN
    IF coalesce(current_setting('h015.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h015.sandbox=yes). These tests are for a disposable database only.';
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
INSERT INTO hotel_bookings (id_company, status, payment_status, total_amount, check_in) VALUES (1, 'confirmed', 'pending', 1000, now()), (2, 'confirmed', 'pending', 500, now());

-- T-2: refuses before H010 / H013 / H014 exist
\set ON_ERROR_STOP off
SAVEPOINT s_none;
\ir H015_bank_cash_reconciliation.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_none;
DO $$ BEGIN
    IF to_regclass('public.hotel_cash_tracking') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-2: H015 created objects without H010'; END IF;
    RAISE NOTICE 'PASS T-2a: H015 refuses to run without H010 (see the ABORT above)';
END $$;
\set apply true
\ir H010_hotel_cash_ledger.sql
\ir H013_hotel_audit_log.sql
\set apply false
\set ON_ERROR_STOP off
SAVEPOINT s_noh014;
\ir H015_bank_cash_reconciliation.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_noh014;
DO $$ BEGIN
    IF to_regclass('public.hotel_cash_tracking') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-2: H015 created objects without H014'; END IF;
    RAISE NOTICE 'PASS T-2b: H015 refuses to run without H014';
END $$;
\set apply true
\ir H014_period_close.sql
\set apply false

-- Existing data before H015 (company 1 and 2)
SELECT set_config('hotel.actor_email', 'admin@example.test', true), set_config('hotel.actor_role', 'ADMIN', true), set_config('hotel.actor_company', '1', true) \gset t_
INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 1, '2026-10-15', 100, 'cash'), (1, 1, '2026-12-05', 50, 'cash'), (1, 1, '2027-01-10', 70, 'transfer');
INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount, note, derived) VALUES (1, '2026-12-10', 'ADJUSTMENT', 'BANK', -12.5, 'derived like H012', true);
DO $$ BEGIN PERFORM set_config('hotel.actor_company', '2', true); END $$;
INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (2, 2, '2027-01-12', 40, 'cash');
DO $$ BEGIN PERFORM set_config('hotel.actor_company', '1', true); END $$;
-- close company 1 through 2026-10-31
INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'CLOSE', '2026-10-31');

-- T-3: required variables are enforced, dry run, rehearsal, apply, idempotent
\set ON_ERROR_STOP off
SAVEPOINT s_badcompany;
\set company 99
\ir H015_bank_cash_reconciliation.sql
\set company 1
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_badcompany;
DO $$ BEGIN IF to_regclass('public.hotel_cash_tracking') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: unknown company accepted'; END IF; RAISE NOTICE 'PASS T-3a: an unknown company aborts'; END $$;
\ir H015_bank_cash_reconciliation.sql
DO $$ BEGIN IF to_regclass('public.hotel_cash_tracking') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: dry run created a table'; END IF; RAISE NOTICE 'PASS T-3b: dry run writes nothing'; END $$;
\set rehearse true
SAVEPOINT s_rehearse;
\ir H015_bank_cash_reconciliation.sql
DO $$ BEGIN IF to_regclass('public.hotel_cash_tracking') IS NULL THEN RAISE EXCEPTION 'FAIL T-3: rehearsal did not run the full path'; END IF; END $$;
ROLLBACK TO SAVEPOINT s_rehearse;
DO $$ BEGIN
    IF to_regclass('public.hotel_cash_tracking') IS NOT NULL OR to_regprocedure('public.hotel_h015_opening_guard()') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: rehearsal rollback left an object'; END IF;
    RAISE NOTICE 'PASS T-3c: rehearsal ran the full path and left nothing';
END $$;
\set rehearse false
\set apply true
\ir H015_bank_cash_reconciliation.sql
\ir H015_bank_cash_reconciliation.sql
DO $$ BEGIN
    IF current_setting('h015.noop') <> 'true' THEN RAISE EXCEPTION 'FAIL T-3: second apply was not a no-op'; END IF;
    IF (SELECT start_date FROM hotel_cash_tracking WHERE id_company = 1) <> DATE '2027-01-01' THEN RAISE EXCEPTION 'FAIL T-3: tracking start not set'; END IF;
    IF (SELECT count(*) FROM hotel_cash_tracking) <> 1 THEN RAISE EXCEPTION 'FAIL T-3: tracking rows for another company'; END IF;
    RAISE NOTICE 'PASS T-3d: H015 applied, idempotent, tracking start set for company 1 only';
END $$;
\set apply false

-- T-4: existing rows untouched; informational columns are NULL; no floor trigger (an older date still inserts)
DO $$ BEGIN
    IF (SELECT count(*) FROM hotel_booking_payments) <> 4 OR (SELECT count(*) FROM hotel_booking_payments WHERE card_surcharge IS NOT NULL OR fee IS NOT NULL) <> 0 THEN RAISE EXCEPTION 'FAIL T-4: payments changed'; END IF;
    INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount, note) VALUES (1, '2026-12-20', 'ADJUSTMENT', 'CASH', 1, 'old ledger still works');
    INSERT INTO hotel_cash_movements (id_company, movement_date, type, amount) VALUES (1, '2026-12-21', 'TRANSFER_CASH_TO_BANK', 100);
    RAISE NOTICE 'PASS T-4: rows untouched, columns NULL, movements dated before the start still insert (no floor trigger)';
END $$;

-- T-5: OPENING rules
DO $$ BEGIN
    PERFORM set_config('hotel.actor_role', 'EDITOR', true);
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, '2027-01-01', 'OPENING', 'BANK', 1000); RAISE EXCEPTION 'FAIL T-5: EDITOR opened'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_role', 'ADMIN', true);
    PERFORM set_config('hotel.actor_company', '2', true);
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, '2027-01-01', 'OPENING', 'BANK', 1000); RAISE EXCEPTION 'FAIL T-5: cross-company opening'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_company', '1', true);
    PERFORM set_config('hotel.actor_email', '', true);
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, '2027-01-01', 'OPENING', 'BANK', 1000); RAISE EXCEPTION 'FAIL T-5: opening without actor'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_email', 'admin@example.test', true);
    RAISE NOTICE 'PASS T-5a: EDITOR, wrong company and missing actor are refused';
END $$;
DO $$ BEGIN
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, '2026-12-31', 'OPENING', 'BANK', 1000); RAISE EXCEPTION 'FAIL T-5b: opening before the start'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, '2027-01-02', 'OPENING', 'BANK', 1000); RAISE EXCEPTION 'FAIL T-5b: opening after the start'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    RAISE NOTICE 'PASS T-5b: an opening must be dated exactly on the start date';
END $$;
DO $$ BEGIN
    INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, '2027-01-01', 'OPENING', 'BANK', 1000.50);
    INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, '2027-01-01', 'OPENING', 'CASH', 0);
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, '2027-01-01', 'OPENING', 'BANK', 5); RAISE EXCEPTION 'FAIL T-5c: second opening accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount, note) VALUES (1, '2027-01-03', 'ADJUSTMENT', 'CASH', 0, 'zero'); RAISE EXCEPTION 'FAIL T-5c: zero adjustment accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE NOTICE 'PASS T-5c: one opening per account, a 0.00 opening is allowed, zero is still refused for other types';
END $$;
DO $$ BEGIN
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (2, '2027-01-01', 'OPENING', 'BANK', 10); RAISE EXCEPTION 'FAIL T-5d'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_company', '2', true);
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (2, '2027-01-01', 'OPENING', 'BANK', 10); RAISE EXCEPTION 'FAIL T-5d: company without tracking opened'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
    PERFORM set_config('hotel.actor_company', '1', true);
    RAISE NOTICE 'PASS T-5d: a company without a tracking start can not open';
END $$;
DO $$ BEGIN
    BEGIN UPDATE hotel_cash_tracking SET start_date = '2027-02-01' WHERE id_company = 1; RAISE EXCEPTION 'FAIL T-5e: tracking start changed after an opening'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
    BEGIN DELETE FROM hotel_cash_tracking WHERE id_company = 1; RAISE EXCEPTION 'FAIL T-5e: tracking row deleted after an opening'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
    RAISE NOTICE 'PASS T-5e: tracking start is locked once an opening exists';
END $$;

-- T-6: payment method corrections
DO $$ DECLARE p_id integer; p27 integer; p_other integer; p_old integer; r record; BEGIN
    SELECT id INTO p27 FROM hotel_booking_payments WHERE id_company = 1 AND paid_at = '2027-01-10';
    SELECT id INTO p_other FROM hotel_booking_payments WHERE id_company = 2;
    SELECT id INTO p_old FROM hotel_booking_payments WHERE id_company = 1 AND paid_at = '2026-10-15';
    SELECT id INTO p_id FROM hotel_booking_payments WHERE id_company = 1 AND paid_at = '2026-12-05';

    -- actor rules
    PERFORM set_config('hotel.actor_role', 'EDITOR', true);
    BEGIN INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p27, 'cash', 'captured wrong'); RAISE EXCEPTION 'FAIL T-6a: EDITOR corrected'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_role', 'ADMIN', true);
    PERFORM set_config('hotel.actor_company', '2', true);
    BEGIN INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p27, 'cash', 'captured wrong'); RAISE EXCEPTION 'FAIL T-6a: cross-company'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_company', '1', true);
    -- a payment of ANOTHER company is invisible to company 1
    BEGIN INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p_other, 'transfer', 'captured wrong'); RAISE EXCEPTION 'FAIL T-6a: payment of another company'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    RAISE NOTICE 'PASS T-6a: EDITOR, wrong company and a payment of another company are refused';

    -- reason and no-op
    BEGIN INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p27, 'cash', 'abc'); RAISE EXCEPTION 'FAIL T-6b: short reason'; EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p27, 'cash', '     '); RAISE EXCEPTION 'FAIL T-6b: blank reason'; EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p27, 'transfer', 'same method'); RAISE EXCEPTION 'FAIL T-6b: no-op accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    BEGIN INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p27, 'deposit', 'not a method'); RAISE EXCEPTION 'FAIL T-6b: unknown method'; EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE NOTICE 'PASS T-6b: reason of at least 5 characters, no-op and unknown method are refused';

    -- the client can not forge old_method, corrected_by, paid_at
    INSERT INTO hotel_payment_method_corrections (id_company, payment_id, old_method, new_method, reason, paid_at, corrected_by, created_at)
    VALUES (1, p27, 'credit_card', 'cash', 'It was cash, captured as transfer', '2020-01-01', 'forged@example.test', '2020-01-01');
    SELECT * INTO r FROM hotel_payment_method_corrections WHERE payment_id = p27;
    IF r.old_method <> 'transfer' OR r.paid_at <> DATE '2027-01-10' OR r.corrected_by <> 'admin@example.test' OR r.created_at < now() - interval '1 minute' THEN RAISE EXCEPTION 'FAIL T-6c: client values kept (%)', r; END IF;
    RAISE NOTICE 'PASS T-6c: old_method, paid_at, corrected_by and created_at come from the database';

    -- chain: the second correction starts from the effective method
    INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p27, 'credit_card', 'it was the card after all');
    SELECT old_method INTO r FROM hotel_payment_method_corrections WHERE payment_id = p27 ORDER BY id DESC LIMIT 1;
    IF r.old_method <> 'cash' THEN RAISE EXCEPTION 'FAIL T-6d: chain broken (%)', r.old_method; END IF;
    IF (SELECT effective_method FROM vw_booking_payments_effective WHERE id = p27) <> 'credit_card' OR (SELECT corrections FROM vw_booking_payments_effective WHERE id = p27) <> 2
       OR (SELECT original_method FROM vw_booking_payments_effective WHERE id = p27) <> 'transfer' THEN RAISE EXCEPTION 'FAIL T-6d: effective view wrong'; END IF;
    IF (SELECT effective_method FROM vw_booking_payments_effective WHERE id = p_id) <> 'cash' OR (SELECT corrections FROM vw_booking_payments_effective WHERE id = p_id) <> 0 THEN RAISE EXCEPTION 'FAIL T-6d: untouched payment changed in the view'; END IF;
    IF (SELECT method FROM hotel_booking_payments WHERE id = p27) <> 'transfer' THEN RAISE EXCEPTION 'FAIL T-6d: the payment row was modified'; END IF;
    RAISE NOTICE 'PASS T-6d: corrections chain, the view shows the effective method, the payment row is never modified';

    -- audit: one entry per correction with the actor
    IF (SELECT count(*) FROM hotel_audit_log WHERE table_name = 'hotel_payment_method_corrections' AND action = 'INSERT' AND actor_email = 'admin@example.test' AND actor_source = 'GATEWAY' AND id_company = 1) <> 2 THEN
        RAISE EXCEPTION 'FAIL T-6e: audit entries missing'; END IF;
    IF NOT EXISTS (SELECT 1 FROM hotel_audit_log WHERE table_name = 'hotel_payment_method_corrections' AND new_values ->> 'reason' = 'It was cash, captured as transfer' AND new_values ->> 'old_method' = 'transfer' AND new_values ->> 'new_method' = 'cash') THEN
        RAISE EXCEPTION 'FAIL T-6e: audit entry lacks before/after/reason'; END IF;
    RAISE NOTICE 'PASS T-6e: every correction is audited with before, after, reason, actor and time';

    -- period close: a payment dated on or before 2026-10-31 is refused (PERIOD_CLOSED); a later one works
    BEGIN INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p_old, 'transfer', 'closed period attempt'); RAISE EXCEPTION 'FAIL T-6f: closed period accepted';
    EXCEPTION WHEN object_not_in_prerequisite_state THEN
        IF SQLERRM NOT LIKE 'PERIOD_CLOSED:%' THEN RAISE EXCEPTION 'FAIL T-6f: wrong error %', SQLERRM; END IF;
    END;
    INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, p_id, 'transfer', 'December payment was a transfer');
    RAISE NOTICE 'PASS T-6f: a payment of a closed period is refused with PERIOD_CLOSED; an open one is corrected';
END $$;

-- T-7: append-only
DO $$ BEGIN
    BEGIN UPDATE hotel_payment_method_corrections SET reason = 'edited reason' WHERE id_company = 1; RAISE EXCEPTION 'FAIL T-7: update accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN DELETE FROM hotel_payment_method_corrections WHERE id_company = 1; RAISE EXCEPTION 'FAIL T-7: delete accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN TRUNCATE hotel_payment_method_corrections; RAISE EXCEPTION 'FAIL T-7: truncate accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RAISE NOTICE 'PASS T-7: the corrections table is append-only';
END $$;

-- T-8: informational columns and the models
DO $$ BEGIN
    UPDATE hotel_booking_payments SET card_surcharge = 25, fee = 25 WHERE id_company = 1 AND paid_at = '2027-01-10';
    BEGIN UPDATE hotel_booking_payments SET fee = -1 WHERE id_company = 1 AND paid_at = '2027-01-10'; RAISE EXCEPTION 'FAIL T-8: negative fee accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
    IF (SELECT count(*) FROM crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections') AND allowed_roles_select = 'ADMIN' AND NOT (allowed_ops && ARRAY['UPDATE', 'DELETE'])) <> 2 THEN RAISE EXCEPTION 'FAIL T-8: models'; END IF;
    IF (SELECT allowed_fields FROM crud_models WHERE model_name = 'hotel_booking_payments') ? 'fee' THEN RAISE EXCEPTION 'FAIL T-8: fee must not be writable through the gateway yet'; END IF;
    IF (SELECT allowed_fields FROM crud_models WHERE model_name = 'hotel_payment_method_corrections') <> '["id_company", "payment_id", "new_method", "reason"]'::jsonb THEN RAISE EXCEPTION 'FAIL T-8: correction fields'; END IF;
    IF EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'hotel_cash_tracking' AND allowed_ops @> ARRAY['INSERT']) THEN RAISE EXCEPTION 'FAIL T-8: tracking must be read only'; END IF;
    RAISE NOTICE 'PASS T-8: informational columns are validated and not gateway-writable; models ADMIN only, tracking read only, no UPDATE/DELETE';
END $$;

-- T-9: rollback keeps every row and table, drops only the guards, disables the models, restores the original amount check
-- T-9a: with an OPENING of 0.00 it aborts BEFORE changing anything
\set apply true
SAVEPOINT s_rb_zero;
\set ON_ERROR_STOP off
\ir H015_rollback.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_rb_zero;
DO $$ BEGIN
    IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname = 'trg_hotel_h015_opening_guard') <> 1 THEN RAISE EXCEPTION 'FAIL T-9a: rollback changed something despite the 0.00 opening'; END IF;
    IF (SELECT count(*) FROM crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections') AND allowed_ops <> '{}'::text[]) <> 2 THEN RAISE EXCEPTION 'FAIL T-9a: models disabled despite the abort'; END IF;
    IF pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'hotel_cash_movements_amount_chk')) NOT LIKE '%OPENING%' THEN RAISE EXCEPTION 'FAIL T-9a: check restored despite the abort'; END IF;
    RAISE NOTICE 'PASS T-9a: rollback aborts with a 0.00 opening and changes nothing (see the ABORT above)';
END $$;
-- T-9b: without it, the rollback completes
UPDATE hotel_cash_movements SET amount = 5 WHERE type = 'OPENING' AND amount = 0;
\ir H015_rollback.sql
\set apply false
DO $$ BEGIN
    IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h015_opening_guard', 'trg_hotel_h015_tracking_lock', 'trg_hotel_h015_corr_before', 'trg_hotel_h015_period_guard')) <> 0 THEN RAISE EXCEPTION 'FAIL T-9: guard triggers remain'; END IF;
    IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h015_audit', 'trg_hotel_h015_immutable', 'trg_hotel_h015_no_truncate')) <> 3 THEN RAISE EXCEPTION 'FAIL T-9: evidence triggers dropped'; END IF;
    IF (SELECT count(*) FROM hotel_payment_method_corrections) <> 3 OR (SELECT count(*) FROM hotel_cash_movements WHERE type = 'OPENING') <> 2 OR (SELECT count(*) FROM hotel_cash_tracking) <> 1 THEN RAISE EXCEPTION 'FAIL T-9: rows lost'; END IF;
    IF (SELECT count(*) FROM crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections') AND allowed_ops = '{}'::text[]) <> 2 THEN RAISE EXCEPTION 'FAIL T-9: models not disabled'; END IF;
    IF pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'hotel_cash_movements_amount_chk')) <> 'CHECK ((amount <> (0)::numeric))' THEN
        RAISE EXCEPTION 'FAIL T-9: original amount check not restored (%)', pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conname = 'hotel_cash_movements_amount_chk')); END IF;
    BEGIN INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, '2027-02-01', 'ADJUSTMENT', 'CASH', 0); RAISE EXCEPTION 'FAIL T-9: zero amount accepted after the rollback';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE NOTICE 'PASS T-9b: rollback dropped only the guards, disabled the models, kept every row and restored the original amount check';
END $$;

ROLLBACK;
\echo '*** H015 TESTS FINISHED: everything was rolled back ***'
