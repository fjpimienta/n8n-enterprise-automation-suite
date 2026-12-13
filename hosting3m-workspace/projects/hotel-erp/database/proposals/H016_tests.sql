-- H016_tests.sql: tests for H016_expense_method_corrections.sql and H016_rollback.sql (builds H010, H013 and H014 first, in a stand-in schema).
-- Run ONLY against a disposable EMPTY database; refuses to run without the explicit sandbox setting. One transaction, ends in ROLLBACK.
-- Run from this folder:  PGOPTIONS='-c h016.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H016_tests.sql
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
BEGIN;

DO $$ BEGIN
    IF coalesce(current_setting('h016.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h016.sandbox=yes). These tests are for a disposable database only.';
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

-- T-2: refuses before H013 / H014 exist
\set apply true
\ir H010_hotel_cash_ledger.sql
\set apply false
\set ON_ERROR_STOP off
SAVEPOINT s_noh013;
\ir H016_expense_method_corrections.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_noh013;
DO $$ BEGIN
    IF to_regclass('public.hotel_expense_method_corrections') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-2: H016 created objects without H013'; END IF;
    RAISE NOTICE 'PASS T-2a: H016 refuses to run without H013 (see the ABORT above)';
END $$;
\set apply true
\ir H013_hotel_audit_log.sql
\set apply false
\set ON_ERROR_STOP off
SAVEPOINT s_noh014;
\ir H016_expense_method_corrections.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT s_noh014;
DO $$ BEGIN
    IF to_regclass('public.hotel_expense_method_corrections') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-2: H016 created objects without H014'; END IF;
    RAISE NOTICE 'PASS T-2b: H016 refuses to run without H014';
END $$;
\set apply true
\ir H014_period_close.sql
\set apply false

-- Existing data before H016: company 1 (admin actor) and company 2
SELECT set_config('hotel.actor_email', 'admin@example.test', true), set_config('hotel.actor_role', 'ADMIN', true), set_config('hotel.actor_company', '1', true) \gset t_
INSERT INTO hotel_expenses (id, id_company, description, amount, category, payment_method, expense_date, status) VALUES
    (101, 1, 'old paid in cash',      100, 'Insumos',       'Efectivo',      '2026-10-15 10:00', 'APPROVED'),
    (102, 1, 'december transfer',     200, 'Servicios',     'Transferencia', '2026-12-05 10:00', 'APPROVED'),
    (103, 1, 'december cash',         300, 'Limpieza',      'Efectivo',      '2026-12-06 10:00', 'APPROVED'),
    (104, 1, 'december deleted',      400, 'Insumos',       'Efectivo',      '2026-12-07 10:00', 'DELETED'),
    (105, 1, 'december legacy null',  500, 'Caja Chica',    NULL,            '2026-12-08 10:00', 'APPROVED'),
    (106, 1, 'december corp card',    600, 'Mantenimiento', 'Tarjeta Corp',  '2026-12-09 10:00', 'APPROVED');
DO $$ BEGIN PERFORM set_config('hotel.actor_company', '2', true); END $$;
INSERT INTO hotel_expenses (id, id_company, description, amount, category, payment_method, expense_date, status) VALUES (201, 2, 'other company', 50, 'Insumos', 'Efectivo', '2026-12-05 10:00', 'APPROVED');
DO $$ BEGIN PERFORM set_config('hotel.actor_company', '1', true); END $$;
SELECT setval(pg_get_serial_sequence('hotel_expenses', 'id'), 1000);
INSERT INTO hotel_period_closes (id_company, action, closed_through) VALUES (1, 'CLOSE', '2026-10-31');

-- T-3: dry run, rehearsal, apply, idempotent
\ir H016_expense_method_corrections.sql
DO $$ BEGIN IF to_regclass('public.hotel_expense_method_corrections') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: dry run created a table'; END IF; RAISE NOTICE 'PASS T-3a: dry run writes nothing'; END $$;
\set rehearse true
SAVEPOINT s_rehearse;
\ir H016_expense_method_corrections.sql
DO $$ BEGIN IF to_regclass('public.hotel_expense_method_corrections') IS NULL THEN RAISE EXCEPTION 'FAIL T-3: rehearsal did not run the full path'; END IF; END $$;
ROLLBACK TO SAVEPOINT s_rehearse;
DO $$ BEGIN
    IF to_regclass('public.hotel_expense_method_corrections') IS NOT NULL OR to_regprocedure('public.hotel_h016_correction_before()') IS NOT NULL THEN RAISE EXCEPTION 'FAIL T-3: rehearsal rollback left an object'; END IF;
    RAISE NOTICE 'PASS T-3b: rehearsal ran the full path and left nothing';
END $$;
\set rehearse false
-- T-3c0: a unique index on (id, id_company) that already exists (any name) is reused, not duplicated
SAVEPOINT s_preuq;
ALTER TABLE hotel_expenses ADD CONSTRAINT some_other_name_key UNIQUE (id, id_company);
\set apply true
\ir H016_expense_method_corrections.sql
\set apply false
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hotel_expenses_id_id_company_key') THEN RAISE EXCEPTION 'FAIL T-3: a second unique constraint was added'; END IF;
    IF to_regclass('public.hotel_expense_method_corrections') IS NULL THEN RAISE EXCEPTION 'FAIL T-3: not applied with the existing unique'; END IF;
    RAISE NOTICE 'PASS T-3c0: an existing unique index on (id, id_company) is reused';
END $$;
ROLLBACK TO SAVEPOINT s_preuq;
\set apply true
\ir H016_expense_method_corrections.sql
\ir H016_expense_method_corrections.sql
DO $$ BEGIN
    IF current_setting('h016.noop') <> 'true' THEN RAISE EXCEPTION 'FAIL T-3: second apply was not a no-op'; END IF;
    IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h016_%') <> 6 THEN RAISE EXCEPTION 'FAIL T-3: trigger count'; END IF;
    RAISE NOTICE 'PASS T-3c: H016 applied and idempotent';
END $$;
\set apply false

-- T-4: other edits of an expense keep working exactly as today (direct UPDATE and gateway-style upsert), the method stays
DO $$ BEGIN
    UPDATE hotel_expenses SET amount = 210, description = 'december transfer (edited)' WHERE id = 102;
    INSERT INTO hotel_expenses (id, id_company, description, amount, payment_method) VALUES (103, 1, 'december cash (upsert)', 310, 'Efectivo')
        ON CONFLICT (id) DO UPDATE SET description = EXCLUDED.description, amount = EXCLUDED.amount, payment_method = EXCLUDED.payment_method WHERE hotel_expenses.id_company = 1;
    INSERT INTO hotel_expenses (id_company, description, amount, payment_method, expense_date, status) VALUES (1, 'a new expense chooses its method', 10, 'Tarjeta Corp', '2026-12-10', 'APPROVED');
    IF (SELECT amount FROM hotel_expenses WHERE id = 102) <> 210 OR (SELECT amount FROM hotel_expenses WHERE id = 103) <> 310 THEN RAISE EXCEPTION 'FAIL T-4: edits lost'; END IF;
    UPDATE hotel_expenses SET status = 'DELETED' WHERE id = 106;
    UPDATE hotel_expenses SET status = 'APPROVED' WHERE id = 106;
    RAISE NOTICE 'PASS T-4: amount, description, status, an upsert with the same method and a new expense still work';
END $$;

-- T-5: the method guard, for every role, on both paths
DO $$ DECLARE r text; BEGIN
    FOREACH r IN ARRAY ARRAY['ADMIN', 'EDITOR'] LOOP
        PERFORM set_config('hotel.actor_role', r, true);
        BEGIN UPDATE hotel_expenses SET payment_method = 'Transferencia' WHERE id = 103; RAISE EXCEPTION 'FAIL T-5: % direct update changed the method', r;
        EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'EXPENSE_METHOD_USE_CORRECTION:%' THEN RAISE EXCEPTION 'FAIL T-5: wrong error for %: %', r, SQLERRM; END IF; END;
        BEGIN
            INSERT INTO hotel_expenses (id, id_company, description, amount, payment_method) VALUES (103, 1, 'overwrite attempt', 1, 'Tarjeta Corp')
                ON CONFLICT (id) DO UPDATE SET description = EXCLUDED.description, amount = EXCLUDED.amount, payment_method = EXCLUDED.payment_method WHERE hotel_expenses.id_company = 1;
            RAISE EXCEPTION 'FAIL T-5: % upsert with an existing id changed the method', r;
        EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'EXPENSE_METHOD_USE_CORRECTION:%' THEN RAISE EXCEPTION 'FAIL T-5: wrong upsert error for %: %', r, SQLERRM; END IF; END;
        BEGIN UPDATE hotel_expenses SET payment_method = 'Efectivo' WHERE id = 105; RAISE EXCEPTION 'FAIL T-5: % set a method on a legacy NULL', r;
        EXCEPTION WHEN insufficient_privilege THEN NULL; END;
        BEGIN UPDATE hotel_expenses SET payment_method = NULL WHERE id = 103; RAISE EXCEPTION 'FAIL T-5: % cleared the method', r;
        EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    END LOOP;
    PERFORM set_config('hotel.actor_role', 'ADMIN', true);
    IF (SELECT payment_method FROM hotel_expenses WHERE id = 103) <> 'Efectivo' OR (SELECT amount FROM hotel_expenses WHERE id = 103) <> 310 THEN RAISE EXCEPTION 'FAIL T-5: the expense changed despite the refusals'; END IF;
    RAISE NOTICE 'PASS T-5: ADMIN direct update and EDITOR/ADMIN insert-with-existing-id are refused with EXPENSE_METHOD_USE_CORRECTION; the row did not change';
END $$;

-- T-6: corrections: actor, company, reason, no-op, unknown method, deleted, other company
DO $$ DECLARE r record; BEGIN
    PERFORM set_config('hotel.actor_role', 'EDITOR', true);
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 103, 'Transferencia', 'captured wrong'); RAISE EXCEPTION 'FAIL T-6a: EDITOR corrected';
    EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'EXPENSE_METHOD_ADMIN_ONLY:%' THEN RAISE EXCEPTION 'FAIL T-6a: wrong error %', SQLERRM; END IF; END;
    PERFORM set_config('hotel.actor_role', 'ADMIN', true);
    PERFORM set_config('hotel.actor_company', '2', true);
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 103, 'Transferencia', 'captured wrong'); RAISE EXCEPTION 'FAIL T-6a: cross-company';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_company', '1', true);
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 201, 'Transferencia', 'captured wrong'); RAISE EXCEPTION 'FAIL T-6a: expense of another company';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    PERFORM set_config('hotel.actor_email', '', true);
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 103, 'Transferencia', 'captured wrong'); RAISE EXCEPTION 'FAIL T-6a: no actor';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('hotel.actor_email', 'admin@example.test', true);
    RAISE NOTICE 'PASS T-6a: EDITOR, wrong company, no actor and an expense of another company are refused';

    -- the reason is mandatory (min 5 characters after trimming), at the trigger and at the constraint
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 103, 'Transferencia', 'abc'); RAISE EXCEPTION 'FAIL T-6b: short reason';
    EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM NOT LIKE 'EXPENSE_METHOD_REASON_REQUIRED:%' THEN RAISE EXCEPTION 'FAIL T-6b: wrong error %', SQLERRM; END IF; END;
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 103, 'Transferencia', '     '); RAISE EXCEPTION 'FAIL T-6b: blank reason'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 103, 'Transferencia', NULL); RAISE EXCEPTION 'FAIL T-6b: null reason'; EXCEPTION WHEN invalid_parameter_value OR not_null_violation THEN NULL; END;
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 103, 'Efectivo', 'same method'); RAISE EXCEPTION 'FAIL T-6b: no-op accepted';
    EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM NOT LIKE 'EXPENSE_METHOD_NO_CHANGE:%' THEN RAISE EXCEPTION 'FAIL T-6b: wrong error %', SQLERRM; END IF; END;
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 103, 'cash', 'english value'); RAISE EXCEPTION 'FAIL T-6b: unknown method';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 104, 'Transferencia', 'deleted expense'); RAISE EXCEPTION 'FAIL T-6b: deleted expense corrected';
    EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM NOT LIKE 'EXPENSE_METHOD_DELETED:%' THEN RAISE EXCEPTION 'FAIL T-6b: wrong error %', SQLERRM; END IF; END;
    RAISE NOTICE 'PASS T-6b: reason of at least 5 characters, no-op, unknown method and a deleted expense are refused';

    -- the client can not forge old_method, corrected_by, expense_date, created_at
    INSERT INTO hotel_expense_method_corrections (id_company, expense_id, old_method, new_method, reason, expense_date, corrected_by, created_at)
    VALUES (1, 103, 'Tarjeta Corp', 'Transferencia', 'It was a transfer, captured as cash', '2020-01-01', 'forged@example.test', '2020-01-01');
    SELECT * INTO r FROM hotel_expense_method_corrections WHERE expense_id = 103;
    IF r.old_method <> 'Efectivo' OR r.expense_date <> DATE '2026-12-06' OR r.corrected_by <> 'admin@example.test' OR r.created_at < now() - interval '1 minute' THEN RAISE EXCEPTION 'FAIL T-6c: client values kept (%)', r; END IF;
    RAISE NOTICE 'PASS T-6c: old_method, expense_date, corrected_by and created_at come from the database';

    -- chain: the second correction starts from the effective method; the mapping Efectivo = CASH, Transferencia and Tarjeta Corp = BANK is the frontend's, the values stay the three labels
    INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 103, 'Tarjeta Corp', 'it was the corporate card after all');
    SELECT old_method INTO r FROM hotel_expense_method_corrections WHERE expense_id = 103 ORDER BY id DESC LIMIT 1;
    IF r.old_method <> 'Transferencia' THEN RAISE EXCEPTION 'FAIL T-6d: chain broken (%)', r.old_method; END IF;
    IF (SELECT effective_method FROM vw_expenses_effective WHERE id = 103) <> 'Tarjeta Corp' OR (SELECT corrections FROM vw_expenses_effective WHERE id = 103) <> 2
       OR (SELECT original_method FROM vw_expenses_effective WHERE id = 103) <> 'Efectivo' THEN RAISE EXCEPTION 'FAIL T-6d: effective view wrong'; END IF;
    IF (SELECT effective_method FROM vw_expenses_effective WHERE id = 102) <> 'Transferencia' OR (SELECT corrections FROM vw_expenses_effective WHERE id = 102) <> 0 THEN RAISE EXCEPTION 'FAIL T-6d: untouched expense changed in the view'; END IF;
    IF (SELECT payment_method FROM hotel_expenses WHERE id = 103) <> 'Efectivo' THEN RAISE EXCEPTION 'FAIL T-6d: the expense row was modified'; END IF;
    -- a legacy expense without a method takes its first method through a correction (old_method NULL)
    INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 105, 'Efectivo', 'it was paid from petty cash');
    IF (SELECT old_method FROM hotel_expense_method_corrections WHERE expense_id = 105) IS NOT NULL OR (SELECT effective_method FROM vw_expenses_effective WHERE id = 105) <> 'Efectivo' THEN RAISE EXCEPTION 'FAIL T-6d: legacy NULL method'; END IF;
    RAISE NOTICE 'PASS T-6d: corrections chain, the view shows the effective method, the expense row is never modified, a NULL legacy method gets its first value';

    -- deleted expenses stay out of the view (as the gateway default filter and the ledger do)
    IF EXISTS (SELECT 1 FROM vw_expenses_effective WHERE id = 104) THEN RAISE EXCEPTION 'FAIL T-6e: a deleted expense is in the view'; END IF;
    IF (SELECT count(*) FROM vw_expenses_effective WHERE id_company = 1) <> (SELECT count(*) FROM hotel_expenses WHERE id_company = 1 AND status <> 'DELETED') THEN RAISE EXCEPTION 'FAIL T-6e: view row count'; END IF;
    RAISE NOTICE 'PASS T-6e: deleted expenses are left out of the effective view';

    -- audit: one entry per correction with the actor, plus none for refused attempts
    IF (SELECT count(*) FROM hotel_audit_log WHERE table_name = 'hotel_expense_method_corrections' AND action = 'INSERT' AND actor_email = 'admin@example.test' AND actor_source = 'GATEWAY' AND id_company = 1) <> 3 THEN
        RAISE EXCEPTION 'FAIL T-6f: audit entries missing'; END IF;
    IF NOT EXISTS (SELECT 1 FROM hotel_audit_log WHERE table_name = 'hotel_expense_method_corrections' AND new_values ->> 'reason' = 'It was a transfer, captured as cash' AND new_values ->> 'old_method' = 'Efectivo' AND new_values ->> 'new_method' = 'Transferencia') THEN
        RAISE EXCEPTION 'FAIL T-6f: audit entry lacks before/after/reason'; END IF;
    RAISE NOTICE 'PASS T-6f: every correction is audited with before, after, reason, actor and time';

    -- period close: an expense dated on or before 2026-10-31 is refused (PERIOD_CLOSED); a later one is corrected
    BEGIN INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 101, 'Transferencia', 'closed period attempt'); RAISE EXCEPTION 'FAIL T-6g: closed period accepted';
    EXCEPTION WHEN object_not_in_prerequisite_state THEN IF SQLERRM NOT LIKE 'PERIOD_CLOSED:%' THEN RAISE EXCEPTION 'FAIL T-6g: wrong error %', SQLERRM; END IF; END;
    IF EXISTS (SELECT 1 FROM hotel_expense_method_corrections WHERE expense_id = 101) THEN RAISE EXCEPTION 'FAIL T-6g: a row was left'; END IF;
    INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 102, 'Efectivo', 'December expense was cash');
    RAISE NOTICE 'PASS T-6g: an expense of a closed period is refused with PERIOD_CLOSED; an open one is corrected';
END $$;

-- T-7: append-only
DO $$ BEGIN
    BEGIN UPDATE hotel_expense_method_corrections SET reason = 'edited reason' WHERE id_company = 1; RAISE EXCEPTION 'FAIL T-7: update accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN DELETE FROM hotel_expense_method_corrections WHERE id_company = 1; RAISE EXCEPTION 'FAIL T-7: delete accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN TRUNCATE hotel_expense_method_corrections; RAISE EXCEPTION 'FAIL T-7: truncate accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN DELETE FROM hotel_expenses WHERE id = 103; RAISE EXCEPTION 'FAIL T-7: a corrected expense was hard-deleted'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    RAISE NOTICE 'PASS T-7: the corrections table is append-only and a corrected expense can not be hard-deleted';
END $$;

-- T-8: the model
DO $$ BEGIN
    IF (SELECT count(*) FROM crud_models WHERE model_name = 'hotel_expense_method_corrections' AND allowed_roles_select = 'ADMIN,EDITOR' AND allowed_roles_insert = 'ADMIN' AND allowed_roles_update = 'ADMIN' AND allowed_roles_delete = 'ADMIN' AND NOT (allowed_ops && ARRAY['UPDATE', 'DELETE'])) <> 1 THEN RAISE EXCEPTION 'FAIL T-8: model'; END IF;
    IF (SELECT allowed_fields FROM crud_models WHERE model_name = 'hotel_expense_method_corrections') <> '["id_company", "expense_id", "new_method", "reason"]'::jsonb THEN RAISE EXCEPTION 'FAIL T-8: fields'; END IF;
    RAISE NOTICE 'PASS T-8: model readable by ADMIN and EDITOR, insert ADMIN only, no UPDATE/DELETE, the client can set only expense_id, new_method and reason (plus the token company)';
END $$;

-- T-9: rollback drops only the guards, keeps every row, disables the model
\set apply true
\ir H016_rollback.sql
\set apply false
DO $$ BEGIN
    IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h016_method_guard', 'trg_hotel_h016_corr_before', 'trg_hotel_h016_period_guard')) <> 0 THEN RAISE EXCEPTION 'FAIL T-9: guard triggers remain'; END IF;
    IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_hotel_h016_audit', 'trg_hotel_h016_immutable', 'trg_hotel_h016_no_truncate')) <> 3 THEN RAISE EXCEPTION 'FAIL T-9: evidence triggers dropped'; END IF;
    IF (SELECT count(*) FROM hotel_expense_method_corrections) <> 4 THEN RAISE EXCEPTION 'FAIL T-9: rows lost'; END IF;
    IF (SELECT count(*) FROM crud_models WHERE model_name = 'hotel_expense_method_corrections' AND allowed_ops = '{}'::text[]) <> 1 THEN RAISE EXCEPTION 'FAIL T-9: model not disabled'; END IF;
    UPDATE hotel_expenses SET payment_method = 'Efectivo' WHERE id = 102;   -- the guard is off after the rollback (documented warning)
    RAISE NOTICE 'PASS T-9: rollback dropped only the guards, disabled the model and kept every row';
END $$;

ROLLBACK;
\echo '*** H016 TESTS FINISHED: everything was rolled back ***'
