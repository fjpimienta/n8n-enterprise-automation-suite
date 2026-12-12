-- H010_hotel_cash_ledger.sql  (PROPOSAL: not applied anywhere)
-- Cash ledger for "Caja y gastos" (phase 2). ADDITIVE ONLY: two new tables, one new view, one unique constraint and two crud_models rows.
--   hotel_booking_payments  one row per collection (booking_id, paid_at, amount, method). Counts each collected amount ONCE, on the day it was received.
--                           Negative rows record refunds. date_source marks rows whose date is approximated (H011 backfill) from rows really RECORDED by the app.
--   hotel_cash_movements    cash/bank ledger: TRANSFER_CASH_TO_BANK, TRANSFER_BANK_TO_CASH (account NULL, amount > 0), ADJUSTMENT and OPENING (account BANK|CASH,
--                           signed amount). Transfers move money between accounts and are neither income nor expense. `derived` marks entries computed by H012.
--   vw_booking_payment_drift  verification view: bookings whose amount_paid differs from the sum of their payments (same collection rule as the app).
--   hotel_bookings_id_id_company_key  UNIQUE (id, id_company) on hotel_bookings: H005 created it for five tables but not for hotel_bookings, and the composite
--                           foreign key of the payments needs it. It only adds an index; no row changes.
--   crud_models             two rows (hotel_booking_payments, hotel_cash_movements). Operations SELECT/INSERT/GETALL/GETONE only: rows are immutable, corrections
--                           are compensating rows. id, created_at, date_source and derived are NOT in allowed_fields, so a client can never set them.
-- Multi-tenant: id_company NOT NULL without DEFAULT on both tables, foreign key to companys (RESTRICT) and composite foreign key (booking_id, id_company) ->
-- hotel_bookings (id, id_company), like the composite keys of H005. The v5 gateway scopes both models by the company of the verified token (TENANT_COLUMN).
-- No DROP, no DELETE, no TRUNCATE, no existing column or row changes: a fingerprint of hotel_bookings and of the OTHER crud_models rows is compared at the end.
--
-- EXPECTED PRE-STATE (every item is re-checked INSIDE the transaction, fail-closed): hotel_bookings.id and id_company are integer NOT NULL; companys.id_company is
-- integer with a primary key or unique constraint; crud_models has the columns the insert uses; hotel_bookings has no (non internal) trigger; neither new table, the
-- view nor the two crud_models rows exist (or ALL of them exist as expected, which is reported as "already applied").
--
-- Modes (psql variables)
--   (default)        DRY RUN: checks every precondition, writes nothing, takes no lock.
--   rehearse=true    REHEARSAL: locks and runs the FULL path inside the transaction, then ROLLBACK.
--   apply=true       APPLY: the same path, then COMMIT. Cannot be combined with rehearse=true.
-- Safety: ONE transaction, SET LOCAL lock_timeout '5s' and statement_timeout '30s'; LOCK TABLE hotel_bookings IN SHARE ROW EXCLUSIVE MODE (adding the unique
-- constraint builds an index; writes to hotel_bookings wait for a moment, reads never). CLOCK RULE: do not apply within a minute of :00, :15, :30 or :45.
-- Rollback: H010_rollback.sql (disables the two models; never drops a table or a row). State: H010_state_check.sql. Tests: H010_tests.sql. Procedure: H010_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true] -f H010_hotel_cash_ledger.sql
\if :{?embedded}
\else
\set ON_ERROR_STOP on
\endif
\if :{?apply}
\else
\set apply false
\endif
\if :{?rehearse}
\else
\set rehearse false
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h010.apply', :'apply', true) AS apply, set_config('h010.rehearse', :'rehearse', true) AS rehearse, set_config('h010.noop', 'false', true) AS noop;

-- Fingerprint: hotel_bookings (every row) and every crud_models row except the two new models. Must be identical before and after.
CREATE OR REPLACE FUNCTION pg_temp.h010_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text; b text;
BEGIN
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO a FROM public.hotel_bookings x;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO b FROM public.crud_models x WHERE x.model_name NOT IN ('hotel_booking_payments', 'hotel_cash_movements');
    RETURN md5(a || '|' || b);
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h010.apply')::boolean;
    v_rehearse boolean := current_setting('h010.rehearse')::boolean;
    v_write    boolean;
    n          bigint;
    t_pay      boolean; t_mov boolean; v_view boolean; m_pay boolean; m_mov boolean;
    v_uq       boolean;
    v_uqdef    text;
    fp0        text;
    fp1        text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;

    IF to_regclass('public.hotel_bookings') IS NULL OR to_regclass('public.companys') IS NULL OR to_regclass('public.crud_models') IS NULL THEN
        RAISE EXCEPTION 'ABORT: hotel_bookings, companys or crud_models does not exist. Nothing was changed.';
    END IF;
    IF v_write THEN LOCK TABLE public.hotel_bookings IN SHARE ROW EXCLUSIVE MODE; END IF;

    -- column types (fail-closed)
    SELECT count(*) INTO n FROM pg_attribute a WHERE a.attrelid = 'public.hotel_bookings'::regclass AND NOT a.attisdropped
       AND a.attname IN ('id', 'id_company') AND format_type(a.atttypid, a.atttypmod) = 'integer' AND a.attnotnull;
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: hotel_bookings.id and id_company must be integer NOT NULL (matching: % of 2). Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM pg_constraint c WHERE c.conrelid = 'public.companys'::regclass AND c.contype IN ('p', 'u')
       AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.companys'::regclass AND attname = 'id_company' AND NOT attisdropped)]::smallint[];
    IF n < 1 THEN RAISE EXCEPTION 'ABORT: companys.id_company has no primary key or unique constraint. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'crud_models'
       AND column_name IN ('model_name','table_name','primary_key','allowed_fields','allowed_ops','hooks','allowed_roles_select','allowed_roles_insert','allowed_roles_update','allowed_roles_delete','joins','is_global','sp_requires_tenant','schema_json');
    IF n <> 14 THEN RAISE EXCEPTION 'ABORT: crud_models does not have the 14 expected columns (found %). Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM pg_trigger WHERE tgrelid = 'public.hotel_bookings'::regclass AND NOT tgisinternal AND tgname NOT IN ('trg_hotel_audit', 'trg_hotel_period_guard');  -- the H013 audit trigger is allowed
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % trigger(s) on hotel_bookings. Review them first. Nothing was changed.', n; END IF;

    -- the unique constraint H005 did not create for hotel_bookings: absent, or exactly as expected
    SELECT true, pg_get_constraintdef(c.oid) INTO v_uq, v_uqdef FROM pg_constraint c
     WHERE c.conrelid = 'public.hotel_bookings'::regclass AND c.conname = 'hotel_bookings_id_id_company_key' AND c.contype = 'u' AND c.convalidated;
    v_uq := coalesce(v_uq, false);
    IF v_uq AND v_uqdef <> 'UNIQUE (id, id_company)' THEN RAISE EXCEPTION 'ABORT: hotel_bookings_id_id_company_key exists with another definition (%). Nothing was changed.', v_uqdef; END IF;
    IF NOT v_uq AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hotel_bookings_id_id_company_key') THEN
        RAISE EXCEPTION 'ABORT: the name hotel_bookings_id_id_company_key is taken by something that is not the expected unique constraint. Nothing was changed.';
    END IF;

    t_pay := to_regclass('public.hotel_booking_payments') IS NOT NULL;
    t_mov := to_regclass('public.hotel_cash_movements') IS NOT NULL;
    v_view := to_regclass('public.vw_booking_payment_drift') IS NOT NULL;
    m_pay := EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_booking_payments');
    m_mov := EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_cash_movements');

    IF t_pay AND t_mov AND v_view AND m_pay AND m_mov AND v_uq THEN
        PERFORM set_config('h010.noop', 'true', true);
        RAISE NOTICE 'H010: already applied (both tables, the view, the unique constraint and both models exist). Nothing was changed.';
        RETURN;
    END IF;
    IF t_pay OR t_mov OR v_view OR m_pay OR m_mov THEN
        RAISE EXCEPTION 'ABORT: H010 is partially present (payments table %, movements table %, view %, payments model %, movements model %). Review it. Nothing was changed.', t_pay, t_mov, v_view, m_pay, m_mov;
    END IF;

    fp0 := pg_temp.h010_fp();
    IF NOT v_write THEN
        RAISE NOTICE 'H010 dry run: every precondition holds; it would add the unique constraint (%), two tables, one view and two crud_models rows. No lock was taken.', CASE WHEN v_uq THEN 'already there' ELSE 'new' END;
        RETURN;
    END IF;

    IF NOT v_uq THEN
        ALTER TABLE public.hotel_bookings ADD CONSTRAINT hotel_bookings_id_id_company_key UNIQUE (id, id_company);
    END IF;

    CREATE TABLE public.hotel_booking_payments (
        id           serial PRIMARY KEY,
        id_company   integer NOT NULL,
        booking_id   integer NOT NULL,
        paid_at      date NOT NULL,
        amount       numeric(12,2) NOT NULL,
        method       varchar(20) NOT NULL,
        date_source  varchar(30) NOT NULL DEFAULT 'RECORDED',
        created_by   integer,
        created_at   timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT hotel_booking_payments_amount_chk CHECK (amount <> 0),
        CONSTRAINT hotel_booking_payments_method_chk CHECK (method IN ('cash', 'transfer', 'credit_card')),
        CONSTRAINT hotel_booking_payments_date_source_chk CHECK (date_source IN ('RECORDED', 'APPROXIMATED_CREATED_AT', 'APPROXIMATED_CHECK_IN')),
        CONSTRAINT hotel_booking_payments_company_fkey FOREIGN KEY (id_company) REFERENCES public.companys (id_company) ON DELETE RESTRICT,
        CONSTRAINT hotel_booking_payments_booking_same_company_fkey FOREIGN KEY (booking_id, id_company) REFERENCES public.hotel_bookings (id, id_company)
    );
    CREATE INDEX idx_hotel_booking_payments_company_paid ON public.hotel_booking_payments (id_company, paid_at);
    CREATE INDEX idx_hotel_booking_payments_company_booking ON public.hotel_booking_payments (id_company, booking_id);

    CREATE TABLE public.hotel_cash_movements (
        id             serial PRIMARY KEY,
        id_company     integer NOT NULL,
        movement_date  date NOT NULL,
        type           varchar(30) NOT NULL,
        account        varchar(4),
        amount         numeric(12,2) NOT NULL,
        derived        boolean NOT NULL DEFAULT false,
        note           text,
        created_by     integer,
        created_at     timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT hotel_cash_movements_type_chk CHECK (type IN ('TRANSFER_CASH_TO_BANK', 'TRANSFER_BANK_TO_CASH', 'ADJUSTMENT', 'OPENING')),
        CONSTRAINT hotel_cash_movements_account_chk CHECK (account IN ('BANK', 'CASH')),
        CONSTRAINT hotel_cash_movements_amount_chk CHECK (amount <> 0),
        CONSTRAINT hotel_cash_movements_shape_chk CHECK (
               (type IN ('TRANSFER_CASH_TO_BANK', 'TRANSFER_BANK_TO_CASH') AND account IS NULL AND amount > 0)
            OR (type IN ('ADJUSTMENT', 'OPENING') AND account IS NOT NULL)),
        CONSTRAINT hotel_cash_movements_adjustment_note_chk CHECK (type <> 'ADJUSTMENT' OR length(btrim(coalesce(note, ''))) > 0),
        CONSTRAINT hotel_cash_movements_company_fkey FOREIGN KEY (id_company) REFERENCES public.companys (id_company) ON DELETE RESTRICT
    );
    CREATE INDEX idx_hotel_cash_movements_company_date ON public.hotel_cash_movements (id_company, movement_date);

    -- Verification view: same collection rule as the app (paid: amount_paid when > 0 else total_amount; partial: amount_paid; cancelled and pending: 0).
    CREATE VIEW public.vw_booking_payment_drift AS
    SELECT b.id_company, b.id AS booking_id, b.status, b.payment_status, b.amount_paid, b.total_amount,
           e.expected AS expected_collected, coalesce(p.total, 0) AS payments_sum, coalesce(p.total, 0) - e.expected AS difference
      FROM public.hotel_bookings b
      CROSS JOIN LATERAL (SELECT CASE WHEN lower(btrim(coalesce(b.status, ''))) = 'cancelled' THEN 0
                                      WHEN lower(btrim(coalesce(b.payment_status, ''))) = 'paid' THEN CASE WHEN coalesce(b.amount_paid, 0) > 0 THEN b.amount_paid ELSE coalesce(b.total_amount, 0) END
                                      WHEN lower(btrim(coalesce(b.payment_status, ''))) = 'partial' THEN coalesce(b.amount_paid, 0)
                                      ELSE 0 END AS expected) e
      LEFT JOIN LATERAL (SELECT sum(x.amount) AS total FROM public.hotel_booking_payments x WHERE x.booking_id = b.id AND x.id_company = b.id_company) p ON true
     WHERE lower(btrim(coalesce(b.status, ''))) <> 'cancelled' AND coalesce(p.total, 0) <> e.expected;

    -- Gateway models. id, created_at, date_source and derived are not allowed fields (clients cannot set them); no UPDATE and no DELETE.
    INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, allowed_ops, hooks, allowed_roles_select, allowed_roles_insert,
                                    allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant, schema_json)
    VALUES
    ('hotel_booking_payments', 'hotel_booking_payments', 'id',
     '["id_company", "booking_id", "paid_at", "amount", "method"]'::jsonb,
     ARRAY['SELECT', 'INSERT', 'GETALL', 'GETONE'], '{"pre": [], "post": []}'::jsonb, 'ADMIN,EDITOR', 'ADMIN,EDITOR', 'ADMIN', 'ADMIN', '[]'::jsonb, false, true,
     '{"booking_id": {"type": "number", "label": "Reserva", "required": true}, "paid_at": {"type": "date", "label": "Fecha de cobro", "required": true}, "amount": {"type": "number", "label": "Monto", "required": true}, "method": {"type": "text", "label": "Metodo", "required": true}}'::jsonb),
    ('hotel_cash_movements', 'hotel_cash_movements', 'id',
     '["id_company", "movement_date", "type", "account", "amount", "note"]'::jsonb,
     ARRAY['SELECT', 'INSERT', 'GETALL', 'GETONE'], '{"pre": [], "post": []}'::jsonb, 'ADMIN', 'ADMIN', 'ADMIN', 'ADMIN', '[]'::jsonb, false, true,
     '{"movement_date": {"type": "date", "label": "Fecha", "required": true}, "type": {"type": "text", "label": "Tipo", "required": true}, "amount": {"type": "number", "label": "Monto", "required": true}}'::jsonb);

    -- verify: structure and untouched data
    IF to_regclass('public.hotel_booking_payments') IS NULL OR to_regclass('public.hotel_cash_movements') IS NULL OR to_regclass('public.vw_booking_payment_drift') IS NULL THEN
        RAISE EXCEPTION 'ABORT: an object was not created. Nothing was changed.';
    END IF;
    SELECT count(*) INTO n FROM public.crud_models WHERE model_name IN ('hotel_booking_payments', 'hotel_cash_movements') AND 'UPDATE' <> ALL (allowed_ops) AND 'DELETE' <> ALL (allowed_ops);
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: the two models must exist without UPDATE and DELETE (found %). Nothing was changed.', n; END IF;
    fp1 := pg_temp.h010_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: hotel_bookings or the other crud_models rows changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H010: objects created; the fingerprint of hotel_bookings and of the other crud_models rows is unchanged.';
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h010.noop', true), '') = 'true' AS h010_noop \gset
\if :h010_noop
ROLLBACK;
\echo 'H010: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H010 COMMITTED - verify with H010_state_check.sql ***'
\elif :rehearse
ROLLBACK;
\echo '*** H010 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H010 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
