-- H015_bank_cash_reconciliation.sql  (PROPOSAL: not applied anywhere)
-- Bank and cash reconciliation from the tracking start date. ADDITIVE: two tables, one view, one unique constraint, two nullable columns, one constraint
-- relaxed for OPENING rows, three triggers on the new tables, one trigger on hotel_cash_movements and two crud_models rows.
--   hotel_cash_tracking     (id_company PK, start_date): the day tracking starts per company. Configurable per company; set here for ONE company
--                           (-v company=<id> -v start_date=<yyyy-mm-dd>, both required, no default). Read only through the gateway. It can not be changed or deleted
--                           once an OPENING exists for that company (TRACKING_LOCKED).
--   OPENING rows            hotel_cash_movements already supports type OPENING. This proposal adds the rules: one OPENING per (company, account) (partial unique index and a
--                           friendly OPENING_EXISTS), dated EXACTLY on the company's start_date (OPENING_DATE_MISMATCH), only with a verified ADMIN actor of the same company.
--                           A wrong opening is corrected with a visible ADJUSTMENT, never edited (rows stay immutable through the gateway).
--                           The amount check is relaxed to "amount <> 0 OR type = 'OPENING'" because an account may legitimately open at 0.00.
--   NO FLOOR TRIGGER        By owner decision there is NO trigger that rejects dates before the start date: until 2026-12-31 the existing cash ledger and its deposit/withdrawal
--                           button keep working. The new reconciliation view ignores everything before start_date. A hard floor can come after the cutover.
--   hotel_payment_method_corrections  append-only: payment_id, old_method, new_method, reason (min 5 chars), paid_at, corrected_by, created_at, id_company NOT NULL.
--                           Composite FK (payment_id, id_company) -> hotel_booking_payments (id, id_company). The payment row is never changed: the effective method is the
--                           newest correction or the original. A BEFORE INSERT trigger takes the actor from hotel_set_actor (ADMIN only, same company), computes old_method from the
--                           database (never from the client), refuses a no-op, copies the payment date into paid_at and takes corrected_by from the actor.
--                           The H014 guard function is attached to it (paid_at), so correcting a payment dated in a closed period fails with PERIOD_CLOSED.
--                           The H013 audit function is attached to it (every column: who, when, what), so every correction has its own audit entry.
--   vw_booking_payments_effective  every payment with its effective method and the number of corrections. security_invoker so the caller's rights apply.
--   hotel_booking_payments  gets two NULLABLE informational columns (card_surcharge, fee), both CHECK >= 0 when present. NOTHING computes or fills them, and they are NOT in
--                           allowed_fields: the fee base (5% of the price or of the amount charged) is a pending accountant decision. UNIQUE (id, id_company) is added for the FK.
-- Trigger names are NEW on purpose (trg_hotel_h015_*): H013 and H014 state checks count their own names, so they keep reporting "applied".
-- NOTE: H010, H013 and H014 refuse to RE-RUN when an unknown trigger exists on the tables they touch (their precondition). After H015 they must not be re-run; their
-- state checks still work. Order: H010-H014 applied, then H015.
-- Multi-tenant: every new table has id_company integer NOT NULL, no DEFAULT, FK to companys (RESTRICT). The gateway scopes both models by the company of the verified token.
-- No DROP, no DELETE, no TRUNCATE, no row changes in existing tables: a fingerprint of the payments and movements tables and of the OTHER crud_models rows is compared at the end.
--
-- Modes (psql variables): (default) DRY RUN, writes nothing, no lock | rehearse=true: full path, then ROLLBACK | apply=true: full path, then COMMIT.
-- Required variables: company, start_date.   Safety: ONE transaction, lock_timeout 5s, statement_timeout 30s. CLOCK RULE: do not apply within a minute of :00, :15, :30, :45.
-- Rollback: H015_rollback.sql. State: H015_state_check.sql. Tests: H015_tests.sql. Procedure: H015_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 -v company=1 -v start_date=2027-01-01 [-v rehearse=true | -v apply=true] -f H015_bank_cash_reconciliation.sql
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
\if :{?company}
\else
\echo 'ABORT: pass -v company=<id>. Nothing was changed.'
\quit
\endif
\if :{?start_date}
\else
\echo 'ABORT: pass -v start_date=<yyyy-mm-dd>. Nothing was changed.'
\quit
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h015.apply', :'apply', true) AS apply, set_config('h015.rehearse', :'rehearse', true) AS rehearse, set_config('h015.noop', 'false', true) AS noop,
       set_config('h015.company', :'company', true) AS company, set_config('h015.start_date', :'start_date', true) AS start_date;

CREATE OR REPLACE FUNCTION pg_temp.h015_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text; b text;
BEGIN
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO a FROM (
        SELECT 'p' || (to_jsonb(t) - 'card_surcharge' - 'fee')::text AS x FROM public.hotel_booking_payments t
        UNION ALL SELECT 'm' || t::text FROM public.hotel_cash_movements t) s;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO b FROM public.crud_models x
     WHERE x.model_name NOT IN ('hotel_cash_tracking', 'hotel_payment_method_corrections');
    RETURN md5(a || '|' || b);
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h015.apply')::boolean;
    v_rehearse boolean := current_setting('h015.rehearse')::boolean;
    v_company  integer;
    v_start    date;
    v_write    boolean;
    n          bigint;
    t_trk boolean; t_cor boolean; v_view boolean; m_trk boolean; m_cor boolean; v_uq boolean; c_cols int; trg int; idx boolean;
    fp0 text; fp1 text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;
    BEGIN
        v_company := current_setting('h015.company')::integer;
        v_start := current_setting('h015.start_date')::date;
    EXCEPTION WHEN others THEN
        RAISE EXCEPTION 'ABORT: company must be an integer and start_date a valid date (yyyy-mm-dd). Nothing was changed.';
    END;
    IF v_company <= 0 THEN RAISE EXCEPTION 'ABORT: company must be positive. Nothing was changed.'; END IF;

    IF to_regclass('public.hotel_booking_payments') IS NULL OR to_regclass('public.hotel_cash_movements') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H010 is not applied. Nothing was changed.';
    END IF;
    IF to_regclass('public.hotel_audit_log') IS NULL OR to_regprocedure('public.hotel_audit_row()') IS NULL OR to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H013 is not applied. Nothing was changed.';
    END IF;
    IF to_regprocedure('public.hotel_period_guard()') IS NULL OR to_regprocedure('public.hotel_closed_through(integer)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H014 is not applied. Nothing was changed.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.companys WHERE id_company = v_company) THEN
        RAISE EXCEPTION 'ABORT: company % does not exist. Nothing was changed.', v_company;
    END IF;
    SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'crud_models'
       AND column_name IN ('model_name','table_name','primary_key','allowed_fields','allowed_ops','hooks','allowed_roles_select','allowed_roles_insert','allowed_roles_update','allowed_roles_delete','joins','is_global','sp_requires_tenant','schema_json');
    IF n <> 14 THEN RAISE EXCEPTION 'ABORT: crud_models does not have the 14 expected columns (found %). Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM pg_attribute a WHERE a.attrelid = 'public.hotel_booking_payments'::regclass AND NOT a.attisdropped
       AND ((a.attname = 'id' AND format_type(a.atttypid, a.atttypmod) = 'integer') OR (a.attname = 'id_company' AND format_type(a.atttypid, a.atttypmod) = 'integer' AND a.attnotnull)
         OR (a.attname = 'method' AND a.attnotnull) OR (a.attname = 'paid_at' AND format_type(a.atttypid, a.atttypmod) = 'date' AND a.attnotnull));
    IF n <> 4 THEN RAISE EXCEPTION 'ABORT: hotel_booking_payments does not have the expected columns (matching % of 4). Nothing was changed.', n; END IF;
    -- the only triggers allowed on hotel_cash_movements: H013 audit, H014 guard and (when re-running) ours
    SELECT count(*) INTO n FROM pg_trigger WHERE tgrelid = 'public.hotel_cash_movements'::regclass AND NOT tgisinternal
       AND tgname NOT IN ('trg_hotel_audit', 'trg_hotel_period_guard', 'trg_hotel_h015_opening_guard');
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % unexpected trigger(s) on hotel_cash_movements. Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM pg_trigger WHERE tgrelid = 'public.hotel_booking_payments'::regclass AND NOT tgisinternal AND tgname NOT IN ('trg_hotel_audit', 'trg_hotel_period_guard');
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % unexpected trigger(s) on hotel_booking_payments. Nothing was changed.', n; END IF;
    IF v_write THEN LOCK TABLE public.hotel_booking_payments, public.hotel_cash_movements IN SHARE ROW EXCLUSIVE MODE; END IF;

    t_trk := to_regclass('public.hotel_cash_tracking') IS NOT NULL;
    t_cor := to_regclass('public.hotel_payment_method_corrections') IS NOT NULL;
    v_view := to_regclass('public.vw_booking_payments_effective') IS NOT NULL;
    m_trk := EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_cash_tracking');
    m_cor := EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_payment_method_corrections');
    v_uq := EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.hotel_booking_payments'::regclass AND conname = 'hotel_booking_payments_id_id_company_key' AND contype = 'u');
    SELECT count(*) INTO c_cols FROM pg_attribute WHERE attrelid = 'public.hotel_booking_payments'::regclass AND attname IN ('card_surcharge', 'fee') AND NOT attisdropped;
    SELECT count(*) INTO trg FROM pg_trigger WHERE NOT tgisinternal AND (
         (tgrelid = to_regclass('public.hotel_cash_movements') AND tgname = 'trg_hotel_h015_opening_guard')
      OR (tgrelid = to_regclass('public.hotel_payment_method_corrections') AND tgname IN ('trg_hotel_h015_corr_before', 'trg_hotel_h015_period_guard', 'trg_hotel_h015_audit', 'trg_hotel_h015_immutable', 'trg_hotel_h015_no_truncate')));
    idx := to_regclass('public.hotel_cash_movements_one_opening_idx') IS NOT NULL;

    IF t_trk AND t_cor AND v_view AND m_trk AND m_cor AND v_uq AND c_cols = 2 AND trg = 6 AND idx THEN
        PERFORM set_config('h015.noop', 'true', true);
        RAISE NOTICE 'H015: already applied. Nothing was changed.';
        RETURN;
    END IF;
    IF t_trk OR t_cor OR v_view OR m_trk OR m_cor OR v_uq OR c_cols <> 0 OR trg <> 0 OR idx THEN
        RAISE EXCEPTION 'ABORT: H015 is partially present (tracking %, corrections %, view %, models %/%, unique %, columns %/2, triggers %/6, index %). Review it. Nothing was changed.', t_trk, t_cor, v_view, m_trk, m_cor, v_uq, c_cols, trg, idx;
    END IF;
    -- existing OPENING rows would violate the new rules: refuse and report instead of guessing
    SELECT count(*) INTO n FROM public.hotel_cash_movements WHERE type = 'OPENING';
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % OPENING row(s) already exist in hotel_cash_movements. Review them before H015. Nothing was changed.', n; END IF;

    fp0 := pg_temp.h015_fp();
    IF NOT v_write THEN
        RAISE NOTICE 'H015 dry run: every precondition holds; it would set the tracking start of company % to % and create the objects. No lock was taken.', v_company, v_start;
        RETURN;
    END IF;

    ALTER TABLE public.hotel_booking_payments ADD CONSTRAINT hotel_booking_payments_id_id_company_key UNIQUE (id, id_company);
    ALTER TABLE public.hotel_booking_payments ADD COLUMN card_surcharge numeric(12,2), ADD COLUMN fee numeric(12,2);
    ALTER TABLE public.hotel_booking_payments
        ADD CONSTRAINT hotel_booking_payments_card_surcharge_chk CHECK (card_surcharge IS NULL OR card_surcharge >= 0),
        ADD CONSTRAINT hotel_booking_payments_fee_chk CHECK (fee IS NULL OR fee >= 0);

    -- an account may open at 0.00: relax ONLY the amount check, and only for OPENING (every other type keeps amount <> 0)
    ALTER TABLE public.hotel_cash_movements DROP CONSTRAINT IF EXISTS hotel_cash_movements_amount_chk;
    ALTER TABLE public.hotel_cash_movements ADD CONSTRAINT hotel_cash_movements_amount_chk CHECK (amount <> 0 OR type = 'OPENING');
    CREATE UNIQUE INDEX hotel_cash_movements_one_opening_idx ON public.hotel_cash_movements (id_company, account) WHERE type = 'OPENING';

    CREATE TABLE public.hotel_cash_tracking (
        id_company  integer PRIMARY KEY,
        start_date  date NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT hotel_cash_tracking_company_fkey FOREIGN KEY (id_company) REFERENCES public.companys (id_company) ON DELETE RESTRICT
    );
    INSERT INTO public.hotel_cash_tracking (id_company, start_date) VALUES (v_company, v_start);

    CREATE FUNCTION public.hotel_h015_tracking_lock() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
        IF EXISTS (SELECT 1 FROM public.hotel_cash_movements WHERE id_company = OLD.id_company AND type = 'OPENING') THEN
            RAISE EXCEPTION 'TRACKING_LOCKED: the tracking start of company % can not change once an OPENING exists', OLD.id_company USING ERRCODE = '55000';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END $f$;
    CREATE TRIGGER trg_hotel_h015_tracking_lock BEFORE UPDATE OR DELETE ON public.hotel_cash_tracking FOR EACH ROW EXECUTE FUNCTION public.hotel_h015_tracking_lock();

    -- OPENING rules (only OPENING rows are looked at: every other insert passes untouched)
    CREATE FUNCTION public.hotel_h015_opening_guard() RETURNS trigger LANGUAGE plpgsql AS $f$
    DECLARE
        v_email text := nullif(btrim(coalesce(current_setting('hotel.actor_email', true), '')), '');
        v_role  text := nullif(btrim(coalesce(current_setting('hotel.actor_role', true), '')), '');
        v_comp  text := nullif(btrim(coalesce(current_setting('hotel.actor_company', true), '')), '');
        v_start date;
    BEGIN
        IF NEW.type <> 'OPENING' THEN RETURN NEW; END IF;
        IF v_email IS NULL OR v_role IS NULL OR v_comp IS NULL THEN RAISE EXCEPTION 'OPENING_ACTOR_REQUIRED: an opening needs a verified actor' USING ERRCODE = '42501'; END IF;
        IF v_role <> 'ADMIN' THEN RAISE EXCEPTION 'OPENING_ADMIN_ONLY: only the ADMIN role can record an opening balance' USING ERRCODE = '42501'; END IF;
        IF v_comp <> NEW.id_company::text THEN RAISE EXCEPTION 'OPENING_COMPANY_MISMATCH: the acting company differs from the row company' USING ERRCODE = '42501'; END IF;
        SELECT start_date INTO v_start FROM public.hotel_cash_tracking WHERE id_company = NEW.id_company;
        IF v_start IS NULL THEN RAISE EXCEPTION 'OPENING_NO_TRACKING: the company has no tracking start date' USING ERRCODE = '55000'; END IF;
        IF NEW.movement_date <> v_start THEN RAISE EXCEPTION 'OPENING_DATE_MISMATCH: an opening must be dated exactly % (got %)', v_start, NEW.movement_date USING ERRCODE = '22023'; END IF;
        PERFORM pg_advisory_xact_lock(hashtext('hotel_h015_opening'), NEW.id_company);
        IF EXISTS (SELECT 1 FROM public.hotel_cash_movements WHERE id_company = NEW.id_company AND type = 'OPENING' AND account = NEW.account) THEN
            RAISE EXCEPTION 'OPENING_EXISTS: the % account already has an opening; correct it with an ADJUSTMENT', NEW.account USING ERRCODE = '23505';
        END IF;
        RETURN NEW;
    END $f$;
    CREATE TRIGGER trg_hotel_h015_opening_guard BEFORE INSERT ON public.hotel_cash_movements FOR EACH ROW EXECUTE FUNCTION public.hotel_h015_opening_guard();

    CREATE TABLE public.hotel_payment_method_corrections (
        id            serial PRIMARY KEY,
        id_company    integer NOT NULL,
        payment_id    integer NOT NULL,
        old_method    varchar(20) NOT NULL,
        new_method    varchar(20) NOT NULL,
        reason        text NOT NULL,
        paid_at       date NOT NULL,
        corrected_by  text NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT hotel_pmc_new_method_chk CHECK (new_method IN ('cash', 'transfer', 'credit_card')),
        CONSTRAINT hotel_pmc_old_method_chk CHECK (old_method IN ('cash', 'transfer', 'credit_card')),
        CONSTRAINT hotel_pmc_changed_chk CHECK (old_method <> new_method),
        CONSTRAINT hotel_pmc_reason_chk CHECK (length(btrim(reason)) >= 5),
        CONSTRAINT hotel_pmc_company_fkey FOREIGN KEY (id_company) REFERENCES public.companys (id_company) ON DELETE RESTRICT,
        CONSTRAINT hotel_pmc_payment_same_company_fkey FOREIGN KEY (payment_id, id_company) REFERENCES public.hotel_booking_payments (id, id_company) ON DELETE RESTRICT
    );
    CREATE INDEX idx_hotel_pmc_company_payment ON public.hotel_payment_method_corrections (id_company, payment_id, id DESC);

    -- The column is created_at (not corrected_at): the v5 gateway sorts getall by created_at by default.
    -- Fires BEFORE the period guard (trigger names fire alphabetically: corr_before < period_guard), so paid_at is set when the guard reads it.
    -- A column list is not enough to secure this: the client only sends payment_id, new_method and reason; everything else is overwritten here.
    CREATE FUNCTION public.hotel_h015_correction_before() RETURNS trigger LANGUAGE plpgsql AS $f$
    DECLARE
        v_email text := nullif(btrim(coalesce(current_setting('hotel.actor_email', true), '')), '');
        v_role  text := nullif(btrim(coalesce(current_setting('hotel.actor_role', true), '')), '');
        v_comp  text := nullif(btrim(coalesce(current_setting('hotel.actor_company', true), '')), '');
        v_pay   record;
        v_eff   text;
    BEGIN
        IF v_email IS NULL OR v_role IS NULL OR v_comp IS NULL THEN RAISE EXCEPTION 'CORRECTION_ACTOR_REQUIRED: a correction needs a verified actor' USING ERRCODE = '42501'; END IF;
        IF v_role <> 'ADMIN' THEN RAISE EXCEPTION 'CORRECTION_ADMIN_ONLY: only the ADMIN role can correct a payment method' USING ERRCODE = '42501'; END IF;
        IF v_comp <> NEW.id_company::text THEN RAISE EXCEPTION 'CORRECTION_COMPANY_MISMATCH: the acting company differs from the row company' USING ERRCODE = '42501'; END IF;
        PERFORM pg_advisory_xact_lock(hashtext('hotel_h015_correction'), NEW.payment_id);
        SELECT id, id_company, paid_at, method INTO v_pay FROM public.hotel_booking_payments WHERE id = NEW.payment_id AND id_company = NEW.id_company;
        IF NOT FOUND THEN RAISE EXCEPTION 'CORRECTION_PAYMENT_NOT_FOUND: no such payment in this company' USING ERRCODE = '23503'; END IF;
        SELECT new_method INTO v_eff FROM public.hotel_payment_method_corrections WHERE payment_id = NEW.payment_id AND id_company = NEW.id_company ORDER BY id DESC LIMIT 1;
        v_eff := coalesce(v_eff, v_pay.method);
        IF NEW.new_method = v_eff THEN RAISE EXCEPTION 'CORRECTION_NO_CHANGE: the payment already has the method %', v_eff USING ERRCODE = '22023'; END IF;
        NEW.old_method := v_eff;
        NEW.paid_at := v_pay.paid_at;
        NEW.corrected_by := v_email;
        NEW.created_at := now();
        RETURN NEW;
    END $f$;
    CREATE FUNCTION public.hotel_h015_immutable() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
        RAISE EXCEPTION '% is append-only (% blocked)', TG_TABLE_NAME, TG_OP USING ERRCODE = '42501';
    END $f$;
    CREATE TRIGGER trg_hotel_h015_corr_before BEFORE INSERT ON public.hotel_payment_method_corrections FOR EACH ROW EXECUTE FUNCTION public.hotel_h015_correction_before();
    CREATE TRIGGER trg_hotel_h015_period_guard BEFORE INSERT ON public.hotel_payment_method_corrections FOR EACH ROW EXECUTE FUNCTION public.hotel_period_guard('paid_at');
    CREATE TRIGGER trg_hotel_h015_audit AFTER INSERT ON public.hotel_payment_method_corrections FOR EACH ROW EXECUTE FUNCTION public.hotel_audit_row();
    CREATE TRIGGER trg_hotel_h015_immutable BEFORE UPDATE OR DELETE ON public.hotel_payment_method_corrections FOR EACH ROW EXECUTE FUNCTION public.hotel_h015_immutable();
    CREATE TRIGGER trg_hotel_h015_no_truncate BEFORE TRUNCATE ON public.hotel_payment_method_corrections FOR EACH STATEMENT EXECUTE FUNCTION public.hotel_h015_immutable();

    CREATE VIEW public.vw_booking_payments_effective WITH (security_invoker = true) AS
    SELECT p.id, p.id_company, p.booking_id, p.paid_at, p.amount, p.method AS original_method,
           coalesce(c.new_method, p.method) AS effective_method, coalesce(c.n, 0) AS corrections, p.date_source
      FROM public.hotel_booking_payments p
      LEFT JOIN LATERAL (SELECT x.new_method, count(*) OVER () AS n FROM public.hotel_payment_method_corrections x
                          WHERE x.payment_id = p.id AND x.id_company = p.id_company ORDER BY x.id DESC LIMIT 1) c ON true;

    -- Gateway models. hotel_cash_tracking is read only. Corrections: the client sends ONLY payment_id, new_method and reason (id_company comes from the token).
    INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, allowed_ops, hooks, allowed_roles_select, allowed_roles_insert,
                                    allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant, schema_json)
    VALUES
    ('hotel_cash_tracking', 'hotel_cash_tracking', 'id_company',
     '["id_company", "start_date"]'::jsonb, ARRAY['SELECT', 'GETALL', 'GETONE'], '{"pre": [], "post": []}'::jsonb, 'ADMIN', 'ADMIN', 'ADMIN', 'ADMIN', '[]'::jsonb, false, true,
     '{"start_date": {"type": "date", "label": "Inicio del seguimiento"}}'::jsonb),
    ('hotel_payment_method_corrections', 'hotel_payment_method_corrections', 'id',
     '["id_company", "payment_id", "new_method", "reason"]'::jsonb, ARRAY['SELECT', 'INSERT', 'GETALL', 'GETONE'], '{"pre": [], "post": []}'::jsonb, 'ADMIN', 'ADMIN', 'ADMIN', 'ADMIN', '[]'::jsonb, false, true,
     '{"payment_id": {"type": "number", "label": "Cobro", "required": true}, "new_method": {"type": "text", "label": "Metodo nuevo", "required": true}, "reason": {"type": "text", "label": "Motivo", "required": true}}'::jsonb);

    -- verify
    SELECT count(*) INTO n FROM public.crud_models WHERE model_name IN ('hotel_cash_tracking', 'hotel_payment_method_corrections')
       AND NOT (allowed_ops && ARRAY['UPDATE', 'DELETE']) AND allowed_roles_select = 'ADMIN';
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: the two models must exist, ADMIN only and without UPDATE and DELETE (found %). Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM public.crud_models WHERE model_name = 'hotel_cash_tracking' AND NOT (allowed_ops && ARRAY['INSERT']);
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: hotel_cash_tracking must be read only. Nothing was changed.'; END IF;
    fp1 := pg_temp.h015_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: existing payments, movements or other crud_models rows changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H015: objects created; the fingerprint of the existing rows is unchanged.';
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h015.noop', true), '') = 'true' AS h015_noop \gset
\if :h015_noop
ROLLBACK;
\echo 'H015: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H015 COMMITTED - verify with H015_state_check.sql ***'
\elif :rehearse
ROLLBACK;
\echo '*** H015 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H015 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
