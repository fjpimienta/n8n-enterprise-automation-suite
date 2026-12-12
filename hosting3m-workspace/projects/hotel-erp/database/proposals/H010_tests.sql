-- H010_tests.sql: tests for H010_hotel_cash_ledger.sql, H011_backfill_booking_payments.sql, H012_reconciliation_entries.sql and H010_rollback.sql.
-- Run ONLY against a disposable database. It refuses to run unless the session carries the explicit sandbox setting (allowlist guard). One transaction, ends in
-- ROLLBACK. It creates a MINIMAL stand-in of the hotel tables inside the transaction (only the columns the scripts read), so it needs an empty database.
-- Run from this folder:  PGOPTIONS='-c h010.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H010_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
BEGIN;

DO $$ BEGIN
    IF coalesce(current_setting('h010.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h010.sandbox=yes). These tests are for a disposable database only.';
    END IF;
    IF to_regclass('public.hotel_bookings') IS NOT NULL THEN RAISE EXCEPTION 'REFUSING TO RUN: hotel_bookings already exists; use an EMPTY disposable database.'; END IF;
    RAISE NOTICE 'PASS T-1: sandbox setting present and the database is empty';
END $$;

-- Stand-in structure (production shapes; hotel_bookings has NO unique (id, id_company), like production before H010) ---------------------
CREATE TABLE companys (id_company serial PRIMARY KEY, company_name varchar NOT NULL);
INSERT INTO companys (id_company, company_name) VALUES (1, 'Hotel'), (2, 'Other'), (3, 'QA test tenant');
CREATE TABLE hotel_bookings (id serial PRIMARY KEY, id_company integer NOT NULL, status varchar, payment_status varchar, total_amount numeric, amount_paid numeric DEFAULT 0,
                             payment_method varchar, check_in timestamptz NOT NULL, created_at timestamp DEFAULT now());
CREATE TABLE hotel_expenses (id serial PRIMARY KEY, id_company integer NOT NULL, description varchar, amount numeric NOT NULL, category varchar, payment_method varchar,
                             expense_date timestamp NOT NULL, status varchar NOT NULL DEFAULT 'APPROVED', expense_type varchar);
CREATE TABLE hotel_capital_injections (id serial PRIMARY KEY, id_company integer NOT NULL, amount numeric NOT NULL, description text NOT NULL, injection_date date NOT NULL);
CREATE TABLE crud_models (id serial PRIMARY KEY, model_name text, table_name text, primary_key text, allowed_fields jsonb, default_filter text, created_at timestamp DEFAULT now(),
                          schema_json jsonb, allowed_ops text[], hooks jsonb, allowed_roles_select text, allowed_roles_insert text, allowed_roles_update text, allowed_roles_delete text,
                          joins jsonb, is_global boolean, sp_requires_tenant boolean);
INSERT INTO crud_models (model_name, table_name, primary_key, allowed_fields, allowed_ops) VALUES ('hotel_capital', 'hotel_capital_injections', 'id', '["id"]', ARRAY['SELECT']);

-- helper: state check of "the last script failed" ------------------------------------------------------------------------------------------
-- (psql sets :ERROR to true when the last query failed; ON_ERROR_STOP is switched off only around the cases that must abort)

-- T-2/T-3: H010 dry run and rehearsal write nothing -------------------------------------------------------------------------------------------
\ir H010_hotel_cash_ledger.sql
DO $$ BEGIN
    IF to_regclass('public.hotel_booking_payments') IS NOT NULL OR to_regclass('public.hotel_cash_movements') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-2: dry run created a table'; END IF;
    RAISE NOTICE 'PASS T-2: H010 dry run writes nothing';
END $$;
\set rehearse true
SAVEPOINT s_rehearse;
\ir H010_hotel_cash_ledger.sql
DO $$ BEGIN
    IF to_regclass('public.hotel_booking_payments') IS NULL THEN RAISE EXCEPTION 'FAIL T-3: the rehearsal did not run the full path'; END IF;
    RAISE NOTICE 'PASS T-3a: the rehearsal ran the full path';
END $$;
ROLLBACK TO SAVEPOINT s_rehearse;
DO $$ BEGIN
    IF to_regclass('public.hotel_booking_payments') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: rollback left a table'; END IF;
    RAISE NOTICE 'PASS T-3b: after the rehearsal rollback nothing is left';
END $$;
\set rehearse false

-- T-4: apply, then idempotency -----------------------------------------------------------------------------------------------------------------
\set apply true
\ir H010_hotel_cash_ledger.sql
DO $$ BEGIN
    IF to_regclass('public.hotel_booking_payments') IS NULL OR to_regclass('public.hotel_cash_movements') IS NULL OR to_regclass('public.vw_booking_payment_drift') IS NULL THEN RAISE EXCEPTION 'FAIL T-4: objects missing after apply'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.hotel_bookings'::regclass AND conname = 'hotel_bookings_id_id_company_key') THEN RAISE EXCEPTION 'FAIL T-4: unique constraint missing'; END IF;
    RAISE NOTICE 'PASS T-4: H010 applied (tables, view, unique constraint)';
END $$;
\ir H010_hotel_cash_ledger.sql
DO $$ BEGIN
    IF current_setting('h010.noop') <> 'true' THEN RAISE EXCEPTION 'FAIL T-5: second apply was not a no-op'; END IF;
    RAISE NOTICE 'PASS T-5: H010 is idempotent';
END $$;
\set apply false

-- T-6: crud_models rows: immutable operations, protected fields -----------------------------------------------------------------------------------
DO $$ DECLARE n int; BEGIN
    SELECT count(*) INTO n FROM crud_models WHERE model_name IN ('hotel_booking_payments', 'hotel_cash_movements')
       AND allowed_ops @> ARRAY['SELECT', 'INSERT', 'GETALL', 'GETONE'] AND NOT ('UPDATE' = ANY (allowed_ops)) AND NOT ('DELETE' = ANY (allowed_ops))
       AND NOT (allowed_fields ? 'id') AND NOT (allowed_fields ? 'created_at') AND allowed_fields ? 'id_company' AND sp_requires_tenant;
    IF n <> 2 THEN RAISE EXCEPTION 'FAIL T-6: models are not immutable/protected (matching: %)', n; END IF;
    IF EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'hotel_booking_payments' AND allowed_fields ? 'date_source') THEN RAISE EXCEPTION 'FAIL T-6: date_source must not be a client field'; END IF;
    IF EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'hotel_cash_movements' AND allowed_fields ? 'derived') THEN RAISE EXCEPTION 'FAIL T-6: derived must not be a client field'; END IF;
    RAISE NOTICE 'PASS T-6: both models: no UPDATE/DELETE, id/created_at/date_source/derived are not client fields';
END $$;

-- T-7: constraints ---------------------------------------------------------------------------------------------------------------------------------
INSERT INTO hotel_bookings (id, id_company, status, payment_status, total_amount, amount_paid, check_in) VALUES (9001, 1, 'confirmed', 'paid', 500, 500, now()), (9002, 2, 'confirmed', 'paid', 500, 500, now());
DO $$
DECLARE c text; failed boolean;
BEGIN
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 9001, current_date, 500, 'cash');
    FOREACH c IN ARRAY ARRAY[
        'INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 9002, current_date, 10, ''cash'')',        -- booking of another company
        'INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 9001, current_date, 0, ''cash'')',         -- zero amount
        'INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 9001, current_date, 10, ''bitcoin'')',     -- method
        'INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method, date_source) VALUES (1, 9001, current_date, 10, ''cash'', ''GUESS'')',
        'INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (NULL, 9001, current_date, 10, ''cash'')',    -- no company
        'INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (99, 9001, current_date, 10, ''cash'')',      -- unknown company
        'INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, current_date, ''TRANSFER_CASH_TO_BANK'', ''BANK'', 10)',  -- transfer with account
        'INSERT INTO hotel_cash_movements (id_company, movement_date, type, amount) VALUES (1, current_date, ''TRANSFER_CASH_TO_BANK'', -10)',                  -- negative transfer
        'INSERT INTO hotel_cash_movements (id_company, movement_date, type, amount) VALUES (1, current_date, ''ADJUSTMENT'', 10)',                               -- adjustment without account
        'INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, current_date, ''ADJUSTMENT'', ''BANK'', 10)',            -- adjustment without note
        'INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount, note) VALUES (1, current_date, ''ADJUSTMENT'', ''BANK'', 0, ''x'')', -- zero
        'INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, current_date, ''OTHER'', ''BANK'', 10)',                  -- type
        'INSERT INTO hotel_cash_movements (id_company, type, account, amount, note) VALUES (1, ''ADJUSTMENT'', ''BANK'', 10, ''x'')',                              -- no date
        'INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount, note) VALUES (NULL, current_date, ''ADJUSTMENT'', ''BANK'', 10, ''x'')'
    ] LOOP
        failed := false;
        BEGIN EXECUTE c; EXCEPTION WHEN OTHERS THEN failed := true; END;
        IF NOT failed THEN RAISE EXCEPTION 'FAIL T-7: this statement should have been refused: %', c; END IF;
    END LOOP;
    -- valid shapes
    INSERT INTO hotel_cash_movements (id_company, movement_date, type, amount) VALUES (1, current_date, 'TRANSFER_CASH_TO_BANK', 100);
    INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount) VALUES (1, current_date, 'OPENING', 'CASH', 50);
    INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount, note) VALUES (1, current_date, 'ADJUSTMENT', 'BANK', -5, 'ok');
    INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 9001, current_date, -100, 'cash');   -- a refund
    RAISE NOTICE 'PASS T-7: payments and movements constraints (tenant FKs, shapes, immutable-by-gateway fields) behave';
END $$;
-- the view: payments 500 - 100 = 400 vs expected 500 -> one drift row, and company 2 is not mixed in
DO $$ DECLARE n int; d numeric; BEGIN
    SELECT count(*), max(difference) INTO n, d FROM vw_booking_payment_drift WHERE id_company = 1;
    IF n <> 1 OR d <> -100 THEN RAISE EXCEPTION 'FAIL T-8: drift view expected 1 row of -100, got % / %', n, d; END IF;
    IF EXISTS (SELECT 1 FROM vw_booking_payment_drift WHERE id_company = 1 AND booking_id = 9002) THEN RAISE EXCEPTION 'FAIL T-8: tenant leak in the view'; END IF;
    RAISE NOTICE 'PASS T-8: the drift view flags amount_paid <> sum of payments';
END $$;
DELETE FROM hotel_cash_movements; DELETE FROM hotel_booking_payments; DELETE FROM hotel_bookings;   -- sandbox cleanup (disposable database)

-- T-9: H011 backfill ----------------------------------------------------------------------------------------------------------------------------------
INSERT INTO hotel_bookings (id, id_company, status, payment_status, total_amount, amount_paid, payment_method, check_in, created_at) VALUES
 (1, 1, 'checked_out', 'paid',    1000, 0,   NULL,          timestamptz '2026-03-10 00:00:00+00', timestamp '2026-03-01'),   -- old, amount_paid 0, midnight UTC, NULL method -> cash
 (2, 1, 'checked_out', 'paid',    1000, 800, 'transfer',    timestamptz '2026-04-05 15:00:00+00', timestamp '2026-04-01'),   -- amount_paid > 0 wins
 (3, 1, 'confirmed',   'partial',  900, 300, 'credit_card', timestamptz '2026-05-01 18:00:00+00', timestamp '2026-04-20'),
 (4, 1, 'confirmed',   'pending',  900, 0,   'cash',        timestamptz '2026-05-02 18:00:00+00', timestamp '2026-04-20'),   -- pending: skipped
 (5, 1, 'cancelled',   'paid',     700, 700, 'cash',        timestamptz '2026-05-03 18:00:00+00', timestamp '2026-04-20'),   -- cancelled: skipped
 (6, 1, 'confirmed',   'partial',  900, 500, 'cash',        now() + interval '20 days',           now() - interval '5 days'), -- future check-in: created_at day
 (7, 2, 'checked_out', 'paid',    5000, 5000, 'cash',       timestamptz '2026-03-10 15:00:00+00', timestamp '2026-03-01'),   -- another company
 (8, 3, 'checked_out', 'paid',     100, 100, 'cash',        timestamptz '2026-03-10 15:00:00+00', timestamp '2026-03-01');   -- QA tenant
\set company 1
\ir H011_backfill_booking_payments.sql
DO $$ BEGIN
    IF (SELECT count(*) FROM hotel_booking_payments) <> 0 THEN RAISE EXCEPTION 'FAIL T-9a: the dry run wrote payments'; END IF;
    RAISE NOTICE 'PASS T-9a: H011 dry run writes nothing';
END $$;
\set apply true
\ir H011_backfill_booking_payments.sql
DO $$
DECLARE n int; s numeric; ci int; cr int; dd date;
BEGIN
    SELECT count(*), sum(amount) INTO n, s FROM hotel_booking_payments;
    IF n <> 4 OR s <> 2600 THEN RAISE EXCEPTION 'FAIL T-9b: expected 4 payments / 2600, got % / %', n, s; END IF;
    IF EXISTS (SELECT 1 FROM hotel_booking_payments WHERE id_company <> 1) THEN RAISE EXCEPTION 'FAIL T-9b: another company or the QA tenant was backfilled'; END IF;
    IF EXISTS (SELECT 1 FROM hotel_booking_payments WHERE date_source NOT LIKE 'APPROXIMATED%') THEN RAISE EXCEPTION 'FAIL T-9b: a backfilled row is not marked approximated'; END IF;
    SELECT count(*) FILTER (WHERE date_source = 'APPROXIMATED_CHECK_IN'), count(*) FILTER (WHERE date_source = 'APPROXIMATED_CREATED_AT') INTO ci, cr FROM hotel_booking_payments;
    IF ci <> 3 OR cr <> 1 THEN RAISE EXCEPTION 'FAIL T-9b: date sources % / %', ci, cr; END IF;
    IF (SELECT paid_at FROM hotel_booking_payments WHERE booking_id = 1) <> date '2026-03-10' OR (SELECT method FROM hotel_booking_payments WHERE booking_id = 1) <> 'cash' THEN RAISE EXCEPTION 'FAIL T-9b: midnight UTC / NULL method'; END IF;
    IF (SELECT amount FROM hotel_booking_payments WHERE booking_id = 2) <> 800 OR (SELECT amount FROM hotel_booking_payments WHERE booking_id = 3) <> 300 THEN RAISE EXCEPTION 'FAIL T-9b: collection rule'; END IF;
    SELECT paid_at INTO dd FROM hotel_booking_payments WHERE booking_id = 6;
    IF dd <> (now() - interval '5 days')::date THEN RAISE EXCEPTION 'FAIL T-9b: future booking must be dated by created_at (got %)', dd; END IF;
    IF EXISTS (SELECT 1 FROM hotel_booking_payments WHERE booking_id IN (4, 5, 7, 8)) THEN RAISE EXCEPTION 'FAIL T-9b: pending, cancelled or other-company bookings must not be backfilled'; END IF;
    IF (SELECT count(*) FROM vw_booking_payment_drift WHERE id_company = 1) <> 0 THEN RAISE EXCEPTION 'FAIL T-9b: drift after the backfill'; END IF;
    RAISE NOTICE 'PASS T-9b: H011 backfill: rule, dates, methods, approximated flag, tenant isolation, drift 0';
END $$;
\ir H011_backfill_booking_payments.sql
DO $$ BEGIN
    IF current_setting('h011.noop') <> 'true' OR (SELECT count(*) FROM hotel_booking_payments) <> 4 THEN RAISE EXCEPTION 'FAIL T-9c: second run must be a no-op'; END IF;
    RAISE NOTICE 'PASS T-9c: H011 is idempotent';
END $$;
-- catch-up: a booking with a partial payment already written by the new frontend receives only the missing difference
INSERT INTO hotel_bookings (id, id_company, status, payment_status, total_amount, amount_paid, payment_method, check_in) VALUES (11, 1, 'confirmed', 'partial', 900, 500, 'cash', timestamptz '2026-06-01 18:00:00+00');
INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 11, date '2026-06-02', 200, 'cash');
\ir H011_backfill_booking_payments.sql
DO $$ BEGIN
    IF (SELECT sum(amount) FROM hotel_booking_payments WHERE booking_id = 11) <> 500 OR (SELECT count(*) FROM hotel_booking_payments WHERE booking_id = 11 AND date_source = 'APPROXIMATED_CHECK_IN' AND amount = 300) <> 1 THEN RAISE EXCEPTION 'FAIL T-9f: catch-up must add only the missing 300'; END IF;
    RAISE NOTICE 'PASS T-9f: H011 catch-up adds only the missing difference';
END $$;
-- naive-UTC created_at must be labelled UTC before converting to Mexico City (regression: it was shifted by +6 hours)
INSERT INTO hotel_bookings (id, id_company, status, payment_status, total_amount, amount_paid, payment_method, check_in, created_at) VALUES
 (12, 1, 'confirmed', 'paid', 100, 100, 'cash', now() + interval '20 days', timestamp '2026-12-10 19:36:03'),   -- 13:36 in Mexico City, still the 10th
 (13, 1, 'confirmed', 'paid', 200, 200, 'cash', now() + interval '20 days', timestamp '2026-12-11 04:00:00');   -- 22:00 on the 10th in Mexico City
\ir H011_backfill_booking_payments.sql
DO $$ BEGIN
    IF (SELECT paid_at FROM hotel_booking_payments WHERE booking_id = 12) <> date '2026-12-10' THEN RAISE EXCEPTION 'FAIL T-9g: created 2026-12-10 19:36 UTC must be dated 2026-12-10 (got %)', (SELECT paid_at FROM hotel_booking_payments WHERE booking_id = 12); END IF;
    IF (SELECT paid_at FROM hotel_booking_payments WHERE booking_id = 13) <> date '2026-12-10' THEN RAISE EXCEPTION 'FAIL T-9g: created 2026-12-11 04:00 UTC must be dated 2026-12-10 in Mexico City (got %)', (SELECT paid_at FROM hotel_booking_payments WHERE booking_id = 13); END IF;
    IF (SELECT count(*) FROM hotel_booking_payments WHERE booking_id IN (12, 13) AND date_source = 'APPROXIMATED_CREATED_AT') <> 2 THEN RAISE EXCEPTION 'FAIL T-9g: both must be APPROXIMATED_CREATED_AT'; END IF;
    RAISE NOTICE 'PASS T-9g: naive-UTC created_at is converted UTC -> Mexico City (19:36 UTC and 04:00 UTC next day are both the 10th)';
END $$;
DELETE FROM hotel_booking_payments WHERE booking_id IN (12, 13);   -- sandbox only: keep the later reconciliation figures unchanged
DELETE FROM hotel_bookings WHERE id IN (12, 13);
\set apply false
-- abort cases
\set ON_ERROR_STOP off
SAVEPOINT s1;
\set company ''
\ir H011_backfill_booking_payments.sql
\set failed :ERROR
ROLLBACK TO SAVEPOINT s1;
\set ON_ERROR_STOP on
\if :failed
DO $$ BEGIN RAISE NOTICE 'PASS T-9d: H011 refuses to run without an explicit company'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T-9d: H011 ran without a company'; END $$;
\endif
UPDATE hotel_bookings SET payment_method = 'bitcoin' WHERE id = 4 AND false;   -- (pending row; see next case)
INSERT INTO hotel_bookings (id, id_company, status, payment_status, total_amount, amount_paid, payment_method, check_in) VALUES (10, 1, 'confirmed', 'paid', 10, 10, 'bitcoin', now());
\set company 1
\set ON_ERROR_STOP off
SAVEPOINT s2;
\ir H011_backfill_booking_payments.sql
\set failed :ERROR
ROLLBACK TO SAVEPOINT s2;
\set ON_ERROR_STOP on
\if :failed
DO $$ BEGIN RAISE NOTICE 'PASS T-9e: H011 aborts on an unknown payment method'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T-9e: H011 accepted an unknown payment method'; END $$;
\endif
DELETE FROM hotel_bookings WHERE id = 10;

-- T-10: H012 reconciliation entries ------------------------------------------------------------------------------------------------------------------
INSERT INTO hotel_expenses (id_company, description, amount, category, payment_method, expense_date, status, expense_type) VALUES
 (1, 'Insumos',   200,  'Insumos',       'Efectivo',      timestamp '2026-03-01', 'APPROVED', 'OPEX'),
 (1, 'Paneles',   1000, 'Mantenimiento', 'Transferencia', timestamp '2026-04-01', 'APPROVED', 'CAPEX'),
 (1, 'Pendiente', 777,  'Insumos',       'Efectivo',      timestamp '2026-04-02', 'PENDING',  'OPEX'),
 (2, 'Other co',  999,  'Insumos',       'Efectivo',      timestamp '2026-04-03', 'APPROVED', 'OPEX');
INSERT INTO hotel_capital_injections (id_company, amount, description, injection_date) VALUES (1, 5000, 'Cobro de Tanda (100,000)', date '2026-05-23'), (2, 1, 'Capital of another company', date '2026-05-23');
-- payments: cash 1000 + 500, bank 800 + 300  -> B0 = 1100 - 1000 = 100 ; C0 = 1500 - 200 + 5000 = 6300
SELECT to_char(current_date, 'YYYY-MM-DD') AS today \gset
\set cutoff :today
\set bank 90000.00
\set cash 2000.00
\set company 1
\ir H012_reconciliation_entries.sql
DO $$ BEGIN
    IF (SELECT count(*) FROM hotel_cash_movements) <> 0 THEN RAISE EXCEPTION 'FAIL T-10a: the H012 dry run wrote entries'; END IF;
    RAISE NOTICE 'PASS T-10a: H012 dry run writes nothing';
END $$;
-- a wrong expectation aborts; the right one passes
\set expect_transfer 1.00
\set ON_ERROR_STOP off
SAVEPOINT s3;
\set apply true
\ir H012_reconciliation_entries.sql
\set failed :ERROR
ROLLBACK TO SAVEPOINT s3;
\set ON_ERROR_STOP on
\set apply false
\if :failed
DO $$ BEGIN RAISE NOTICE 'PASS T-10b: H012 aborts when the computed transfer differs from the expected one'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T-10b: H012 ignored a wrong expectation'; END $$;
\endif
\set expect_transfer 4800.00
\set expect_adjustment 85100.00
\set apply true
\ir H012_reconciliation_entries.sql
DO $$
DECLARE b numeric; c numeric; n int;
BEGIN
    SELECT count(*) INTO n FROM hotel_cash_movements WHERE id_company = 1 AND derived AND note LIKE 'H012 DERIVADO%';
    IF n <> 2 THEN RAISE EXCEPTION 'FAIL T-10c: expected 2 derived rows (one transfer, one adjustment), got %', n; END IF;
    IF NOT EXISTS (SELECT 1 FROM hotel_cash_movements WHERE type = 'TRANSFER_CASH_TO_BANK' AND amount = 4800 AND derived) THEN RAISE EXCEPTION 'FAIL T-10c: calibration transfer'; END IF;
    IF NOT EXISTS (SELECT 1 FROM hotel_cash_movements WHERE type = 'ADJUSTMENT' AND account = 'BANK' AND amount = 85100 AND derived) THEN RAISE EXCEPTION 'FAIL T-10c: adjustment'; END IF;
    SELECT s.bank, s.cash INTO b, c FROM pg_temp.h012_balances(1, current_date) s;
    IF b <> 90000 OR c <> 2000 THEN RAISE EXCEPTION 'FAIL T-10c: balances after entries % / %', b, c; END IF;
    IF EXISTS (SELECT 1 FROM hotel_cash_movements WHERE id_company <> 1) THEN RAISE EXCEPTION 'FAIL T-10c: another company was touched'; END IF;
    RAISE NOTICE 'PASS T-10c: H012 wrote one derived transfer + one visible adjustment; the ledger gives the real balances';
END $$;
\ir H012_reconciliation_entries.sql
DO $$ BEGIN
    IF current_setting('h012.noop') <> 'true' OR (SELECT count(*) FROM hotel_cash_movements) <> 2 THEN RAISE EXCEPTION 'FAIL T-10d: second H012 run must be a no-op'; END IF;
    RAISE NOTICE 'PASS T-10d: H012 is idempotent';
END $$;
-- rows already written by an earlier run with the English note are still recognised as applied
DELETE FROM hotel_cash_movements;
INSERT INTO hotel_cash_movements (id_company, movement_date, type, account, amount, derived, note) VALUES (1, current_date, 'ADJUSTMENT', 'BANK', 1, true, 'H012 DERIVED: unexplained difference (legacy English text)');
\ir H012_reconciliation_entries.sql
DO $$ BEGIN
    IF current_setting('h012.noop') <> 'true' OR (SELECT count(*) FROM hotel_cash_movements) <> 1 THEN RAISE EXCEPTION 'FAIL T-10g: legacy English H012 rows must still count as applied'; END IF;
    RAISE NOTICE 'PASS T-10g: legacy English H012 rows are recognised (idempotent)';
END $$;
\set apply false
-- abort cases: unknown expense method, another kind of capital row
DELETE FROM hotel_cash_movements;
INSERT INTO hotel_expenses (id_company, description, amount, payment_method, expense_date, status) VALUES (1, 'Weird', 1, 'Cheque', timestamp '2026-04-04', 'APPROVED');
\set expect_transfer ''
\set expect_adjustment ''
\set ON_ERROR_STOP off
SAVEPOINT s4;
\ir H012_reconciliation_entries.sql
\set failed :ERROR
ROLLBACK TO SAVEPOINT s4;
\set ON_ERROR_STOP on
\if :failed
DO $$ BEGIN RAISE NOTICE 'PASS T-10e: H012 aborts on an unknown expense payment method'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T-10e: H012 accepted an unknown expense method'; END $$;
\endif
DELETE FROM hotel_expenses WHERE description = 'Weird';
INSERT INTO hotel_capital_injections (id_company, amount, description, injection_date) VALUES (1, 10, 'Aportacion socio', date '2026-06-01');
\set ON_ERROR_STOP off
SAVEPOINT s5;
\ir H012_reconciliation_entries.sql
\set failed :ERROR
ROLLBACK TO SAVEPOINT s5;
\set ON_ERROR_STOP on
\if :failed
DO $$ BEGIN RAISE NOTICE 'PASS T-10f: H012 aborts on a capital row that is not the tanda'; END $$;
\else
DO $$ BEGIN RAISE EXCEPTION 'FAIL T-10f: H012 accepted an unclassified capital row'; END $$;
\endif

-- T-11: rollback disables the models and keeps every row ---------------------------------------------------------------------------------------------
DO $$ DECLARE n_before int; BEGIN PERFORM set_config('t.rows', (SELECT count(*) FROM hotel_booking_payments)::text, true); END $$;
\ir H010_rollback.sql
DO $$ BEGIN
    IF (SELECT count(*) FROM crud_models WHERE model_name IN ('hotel_booking_payments', 'hotel_cash_movements') AND allowed_ops = '{}'::text[]) <> 2 THEN RAISE EXCEPTION 'FAIL T-11: models not disabled'; END IF;
    IF to_regclass('public.hotel_booking_payments') IS NULL OR (SELECT count(*) FROM hotel_booking_payments)::text <> current_setting('t.rows') THEN RAISE EXCEPTION 'FAIL T-11: a table or a row was touched'; END IF;
    RAISE NOTICE 'PASS T-11: H010_rollback disables both models and touches no table or row';
END $$;

ROLLBACK;
\echo '*** H010 tests finished: every test ends in ROLLBACK; nothing is left in the database ***'
