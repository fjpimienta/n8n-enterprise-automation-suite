-- H014_period_close.sql  (PROPOSAL: not applied anywhere)
-- Period close for the financial tables of the hotel, enforced in the database. ADDITIVE ONLY: one table, four functions, three triggers, one crud_models row.
--   hotel_period_closes   append-only history, one row per CLOSE or REOPEN per company (id_company NOT NULL). The effective "closed through" date of a company is the
--                         closed_through of its LATEST row (NULL after a full reopen = nothing closed). Actor, role and previous value are filled by the database.
--   hotel_closed_through(company)  the effective date.
--   hotel_period_guard()  BEFORE INSERT/UPDATE/DELETE trigger on hotel_booking_payments (paid_at), hotel_cash_movements (movement_date) and hotel_expenses
--                         (expense_date): any row whose date, old or new, is on or before the closed-through date of ITS company is refused (message PERIOD_CLOSED).
--                         The date is compared as a calendar day, so 2026-10-31 23:59 is inside a period closed through 2026-10-31. A row whose date is NULL (hotel_expenses.expense_date
--                         accepts NULL in production) can not be placed in any period: once the company has a closed period it can not be inserted, changed or deleted (PERIOD_DATE_REQUIRED).
--                         Nothing bypasses it, a direct psql session included: correcting a closed period means reopening it first (logged).
--   hotel_period_close_row()  BEFORE INSERT on hotel_period_closes: only the ADMIN role (hotel.actor_role, set by hotel_set_actor from the verified token) may close or reopen;
--                         the acting company must equal the row company; CLOSE moves the date forward to the END of a COMPLETED month (Mexico City); REOPEN moves it back
--                         (or to NULL) and REQUIRES a reason. AFTER INSERT it writes PERIOD_CLOSE / PERIOD_REOPEN to hotel_audit_log through hotel_audit_event() (H013).
--   crud_models           hotel_period_closes: SELECT/INSERT/GETALL/GETONE, ADMIN only; the client may send only action, closed_through and reason (id_company comes from the token).
-- NOT frozen: hotel_bookings payment fields. Every new collection updates amount_paid of a possibly old booking, so freezing them would block late collections;
-- the payments themselves (dated in the open period) are what is controlled. vw_booking_payment_drift keeps reporting differences.
-- HARD PRECONDITIONS: H010 and H013 applied. H011 and H012 must be applied BEFORE the first close: they insert collections dated before the cut-off.
-- No DROP, no DELETE, no TRUNCATE, no existing column or row changes: a fingerprint of the three guarded tables and of the OTHER crud_models rows is compared at the end.
-- The first close (2026-10-31) is NOT done by this file: it creates the mechanism only. See H014_RUNBOOK.md for the separate, reviewed step.
--
-- Modes (psql variables): (default) DRY RUN, writes nothing, no lock | rehearse=true: full path, then ROLLBACK | apply=true: full path, then COMMIT.
-- Safety: ONE transaction, lock_timeout 5s, statement_timeout 30s; creating triggers takes SHARE ROW EXCLUSIVE on the three tables for a moment. CLOCK RULE: do not apply within a minute of :00, :15, :30 or :45.
-- Rollback: H014_rollback.sql (drops only the three guard triggers and disables the model; the history table stays). State: H014_state_check.sql. Tests: H014_tests.sql.
-- Usage:  psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true] -f H014_period_close.sql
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
SELECT set_config('h014.apply', :'apply', true) AS apply, set_config('h014.rehearse', :'rehearse', true) AS rehearse, set_config('h014.noop', 'false', true) AS noop;

CREATE OR REPLACE FUNCTION pg_temp.h014_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text; b text;
BEGIN
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO a FROM (
        SELECT 'e' || t::text AS x FROM public.hotel_expenses t UNION ALL SELECT 'p' || t::text FROM public.hotel_booking_payments t
        UNION ALL SELECT 'm' || t::text FROM public.hotel_cash_movements t) s;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO b FROM public.crud_models x WHERE x.model_name <> 'hotel_period_closes';
    RETURN md5(a || '|' || b);
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h014.apply')::boolean;
    v_rehearse boolean := current_setting('h014.rehearse')::boolean;
    v_write    boolean;
    n          bigint;
    t_tab boolean; m_tab boolean; f_cl boolean; f_guard boolean; f_row boolean; f_close boolean; trg int; trg_row int;
    r          record;
    fp0        text;
    fp1        text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;

    IF to_regclass('public.hotel_expenses') IS NULL OR to_regclass('public.hotel_booking_payments') IS NULL OR to_regclass('public.hotel_cash_movements') IS NULL
       OR to_regclass('public.companys') IS NULL OR to_regclass('public.crud_models') IS NULL THEN
        RAISE EXCEPTION 'ABORT: a required table is missing (H010 not applied?). Nothing was changed.';
    END IF;
    IF to_regclass('public.hotel_audit_log') IS NULL OR to_regprocedure('public.hotel_audit_event(integer,text,text,text,jsonb,jsonb)') IS NULL
       OR to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H013 is not applied (audit log or its functions are missing). Apply H013 first. Nothing was changed.';
    END IF;
    IF v_write THEN LOCK TABLE public.hotel_expenses, public.hotel_booking_payments, public.hotel_cash_movements IN SHARE ROW EXCLUSIVE MODE; END IF;

    -- the guarded date columns must exist with a date-like type, and every guarded table needs id_company integer NOT NULL
    FOR r IN SELECT * FROM (VALUES ('hotel_booking_payments', 'paid_at'), ('hotel_cash_movements', 'movement_date'), ('hotel_expenses', 'expense_date')) v(t, c) LOOP
        SELECT count(*) INTO n FROM pg_attribute a WHERE a.attrelid = ('public.' || r.t)::regclass AND NOT a.attisdropped AND a.attname = r.c
           AND format_type(a.atttypid, a.atttypmod) IN ('date', 'timestamp without time zone', 'timestamp with time zone');
        IF n <> 1 THEN RAISE EXCEPTION 'ABORT: %.% must be a date or timestamp column. Nothing was changed.', r.t, r.c; END IF;
        -- The date column may accept NULL (production hotel_expenses.expense_date does). A NULL date can not be placed in a period, so the guard refuses it once the
        -- company has a closed period (see hotel_period_guard). Report how many rows are affected today.
        EXECUTE format('SELECT count(*) FROM public.%I WHERE %I IS NULL', r.t, r.c) INTO n;
        IF n > 0 THEN RAISE NOTICE 'H014: % row(s) of % have a NULL %: they can not be changed or deleted once a period is closed. Review them first.', n, r.t, r.c; END IF;
        SELECT count(*) INTO n FROM pg_attribute a WHERE a.attrelid = ('public.' || r.t)::regclass AND NOT a.attisdropped
           AND a.attname = 'id_company' AND format_type(a.atttypid, a.atttypmod) = 'integer' AND a.attnotnull;
        IF n <> 1 THEN RAISE EXCEPTION 'ABORT: %.id_company must be integer NOT NULL. Nothing was changed.', r.t; END IF;
    END LOOP;
    SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'crud_models'
       AND column_name IN ('model_name','table_name','primary_key','allowed_fields','allowed_ops','hooks','allowed_roles_select','allowed_roles_insert','allowed_roles_update','allowed_roles_delete','joins','is_global','sp_requires_tenant','schema_json');
    IF n <> 14 THEN RAISE EXCEPTION 'ABORT: crud_models does not have the 14 expected columns (found %). Nothing was changed.', n; END IF;
    -- only the audit trigger (H013) and ours may exist on the guarded tables
    SELECT count(*) INTO n FROM pg_trigger WHERE tgrelid IN ('public.hotel_expenses'::regclass, 'public.hotel_booking_payments'::regclass, 'public.hotel_cash_movements'::regclass)
       AND NOT tgisinternal AND tgname NOT IN ('trg_hotel_audit', 'trg_hotel_period_guard');
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % unexpected trigger(s) on the guarded tables. Review them first. Nothing was changed.', n; END IF;

    t_tab := to_regclass('public.hotel_period_closes') IS NOT NULL;
    m_tab := EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_period_closes');
    f_cl := to_regprocedure('public.hotel_closed_through(integer)') IS NOT NULL;
    f_guard := to_regprocedure('public.hotel_period_guard()') IS NOT NULL;
    f_row := to_regprocedure('public.hotel_period_close_row()') IS NOT NULL;
    f_close := to_regprocedure('public.hotel_period_immutable()') IS NOT NULL;
    SELECT count(*) INTO trg FROM pg_trigger WHERE tgname = 'trg_hotel_period_guard' AND NOT tgisinternal
       AND tgrelid IN ('public.hotel_expenses'::regclass, 'public.hotel_booking_payments'::regclass, 'public.hotel_cash_movements'::regclass);

    IF t_tab AND m_tab AND f_cl AND f_guard AND f_row AND f_close AND trg = 3 THEN
        PERFORM set_config('h014.noop', 'true', true);
        RAISE NOTICE 'H014: already applied (history table, functions, three guard triggers and the model exist). Nothing was changed.';
        RETURN;
    END IF;
    IF t_tab OR m_tab OR f_cl OR f_guard OR f_row OR f_close OR trg <> 0 THEN
        RAISE EXCEPTION 'ABORT: H014 is partially present (table %, model %, closed_through fn %, guard fn %, close-row fn %, immutable fn %, guard triggers %/3). Review it. Nothing was changed.', t_tab, m_tab, f_cl, f_guard, f_row, f_close, trg;
    END IF;

    fp0 := pg_temp.h014_fp();
    IF NOT v_write THEN
        RAISE NOTICE 'H014 dry run: every precondition holds; it would create hotel_period_closes, four functions, three guard triggers and one crud_models row. No lock was taken.';
        RETURN;
    END IF;

    CREATE TABLE public.hotel_period_closes (
        id                      serial PRIMARY KEY,
        id_company              integer NOT NULL,
        action                  varchar(10) NOT NULL,
        closed_through          date,
        previous_closed_through date,
        reason                  text,
        actor_email             text NOT NULL,
        actor_role              text NOT NULL,
        created_at              timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT hotel_period_closes_action_chk CHECK (action IN ('CLOSE', 'REOPEN')),
        CONSTRAINT hotel_period_closes_shape_chk CHECK ((action = 'CLOSE' AND closed_through IS NOT NULL) OR action = 'REOPEN'),
        CONSTRAINT hotel_period_closes_reopen_reason_chk CHECK (action <> 'REOPEN' OR length(btrim(coalesce(reason, ''))) >= 5),
        CONSTRAINT hotel_period_closes_company_fkey FOREIGN KEY (id_company) REFERENCES public.companys (id_company) ON DELETE RESTRICT
    );
    CREATE INDEX idx_hotel_period_closes_company_id ON public.hotel_period_closes (id_company, id DESC);

    CREATE FUNCTION public.hotel_period_immutable() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
        RAISE EXCEPTION 'hotel_period_closes is append-only (% blocked)', TG_OP USING ERRCODE = '42501';
    END $f$;
    CREATE TRIGGER trg_hotel_period_closes_immutable BEFORE UPDATE OR DELETE ON public.hotel_period_closes FOR EACH ROW EXECUTE FUNCTION public.hotel_period_immutable();
    CREATE TRIGGER trg_hotel_period_closes_no_truncate BEFORE TRUNCATE ON public.hotel_period_closes FOR EACH STATEMENT EXECUTE FUNCTION public.hotel_period_immutable();

    CREATE FUNCTION public.hotel_closed_through(p_company integer) RETURNS date LANGUAGE sql STABLE AS $f$
        SELECT c.closed_through FROM public.hotel_period_closes c WHERE c.id_company = p_company ORDER BY c.id DESC LIMIT 1;
    $f$;

    -- Close / reopen rules. Actor, role and previous value are written by the database, never taken from the client.
    CREATE FUNCTION public.hotel_period_close_row() RETURNS trigger LANGUAGE plpgsql AS $f$
    DECLARE
        v_email text := nullif(btrim(coalesce(current_setting('hotel.actor_email', true), '')), '');
        v_role  text := nullif(btrim(coalesce(current_setting('hotel.actor_role', true), '')), '');
        v_comp  text := nullif(btrim(coalesce(current_setting('hotel.actor_company', true), '')), '');
        v_prev  date;
        v_first_open date := date_trunc('month', now() AT TIME ZONE 'America/Mexico_City')::date;
    BEGIN
        IF TG_WHEN = 'BEFORE' THEN
            IF v_email IS NULL OR v_role IS NULL OR v_comp IS NULL THEN RAISE EXCEPTION 'PERIOD_ACTOR_REQUIRED: closing or reopening needs a verified actor' USING ERRCODE = '42501'; END IF;
            IF v_role <> 'ADMIN' THEN RAISE EXCEPTION 'PERIOD_ADMIN_ONLY: only the ADMIN role can close or reopen a period' USING ERRCODE = '42501'; END IF;
            IF v_comp <> NEW.id_company::text THEN RAISE EXCEPTION 'PERIOD_COMPANY_MISMATCH: the acting company differs from the row company' USING ERRCODE = '42501'; END IF;
            PERFORM pg_advisory_xact_lock(hashtext('hotel_period_close'), NEW.id_company);
            v_prev := public.hotel_closed_through(NEW.id_company);
            IF NEW.action = 'CLOSE' THEN
                IF NEW.closed_through <> (date_trunc('month', NEW.closed_through) + interval '1 month' - interval '1 day')::date THEN
                    RAISE EXCEPTION 'PERIOD_NOT_MONTH_END: a period closes through the last day of a month (got %)', NEW.closed_through USING ERRCODE = '22023'; END IF;
                IF NEW.closed_through >= v_first_open THEN
                    RAISE EXCEPTION 'PERIOD_NOT_COMPLETED: only a completed month (before %) can be closed (got %)', v_first_open, NEW.closed_through USING ERRCODE = '22023'; END IF;
                IF v_prev IS NOT NULL AND NEW.closed_through <= v_prev THEN
                    RAISE EXCEPTION 'PERIOD_NOT_FORWARD: a close must move the date forward (current %, got %)', v_prev, NEW.closed_through USING ERRCODE = '22023'; END IF;
            ELSE
                IF v_prev IS NULL THEN RAISE EXCEPTION 'PERIOD_NOTHING_CLOSED: there is no closed period to reopen' USING ERRCODE = '22023'; END IF;
                IF NEW.closed_through IS NOT NULL AND NEW.closed_through >= v_prev THEN
                    RAISE EXCEPTION 'PERIOD_NOT_BACKWARD: a reopen must move the date backward (current %, got %)', v_prev, NEW.closed_through USING ERRCODE = '22023'; END IF;
                IF NEW.closed_through IS NOT NULL AND NEW.closed_through <> (date_trunc('month', NEW.closed_through) + interval '1 month' - interval '1 day')::date THEN
                    RAISE EXCEPTION 'PERIOD_NOT_MONTH_END: a period closes through the last day of a month (got %)', NEW.closed_through USING ERRCODE = '22023'; END IF;
            END IF;
            NEW.previous_closed_through := v_prev;
            NEW.actor_email := v_email;
            NEW.actor_role := v_role;
            NEW.created_at := now();
            RETURN NEW;
        END IF;
        -- AFTER INSERT: same log as every other financial change
        PERFORM public.hotel_audit_event(NEW.id_company, 'hotel_period_closes', NEW.id::text, CASE WHEN NEW.action = 'CLOSE' THEN 'PERIOD_CLOSE' ELSE 'PERIOD_REOPEN' END,
            jsonb_build_object('closed_through', NEW.previous_closed_through),
            jsonb_build_object('closed_through', NEW.closed_through, 'reason', NEW.reason));
        RETURN NULL;
    END $f$;
    CREATE TRIGGER trg_hotel_period_close_before BEFORE INSERT ON public.hotel_period_closes FOR EACH ROW EXECUTE FUNCTION public.hotel_period_close_row();
    CREATE TRIGGER trg_hotel_period_close_after AFTER INSERT ON public.hotel_period_closes FOR EACH ROW EXECUTE FUNCTION public.hotel_period_close_row();

    -- Guard on the financial tables. TG_ARGV[0] = the date column. Both the old and the new date are checked, each against the closed-through date of ITS row's company.
    CREATE FUNCTION public.hotel_period_guard() RETURNS trigger LANGUAGE plpgsql AS $f$
    DECLARE
        v_col text := TG_ARGV[0];
        v_closed date; v_day date;
    BEGIN
        IF TG_OP IN ('UPDATE', 'DELETE') THEN
            v_day := (to_jsonb(OLD) ->> v_col)::date;
            v_closed := public.hotel_closed_through(OLD.id_company);
            IF v_closed IS NOT NULL AND v_day IS NULL THEN
                RAISE EXCEPTION 'PERIOD_DATE_REQUIRED: % of a % row without a date is refused while a period is closed (through %)', TG_OP, TG_TABLE_NAME, v_closed USING ERRCODE = '55000';
            END IF;
            IF v_closed IS NOT NULL AND v_day <= v_closed THEN
                RAISE EXCEPTION 'PERIOD_CLOSED: % of % dated % is in a period closed through %', TG_OP, TG_TABLE_NAME, v_day, v_closed USING ERRCODE = '55000';
            END IF;
        END IF;
        IF TG_OP IN ('INSERT', 'UPDATE') THEN
            v_day := (to_jsonb(NEW) ->> v_col)::date;
            v_closed := public.hotel_closed_through(NEW.id_company);
            IF v_closed IS NOT NULL AND v_day IS NULL THEN
                RAISE EXCEPTION 'PERIOD_DATE_REQUIRED: % of a % row without a date is refused while a period is closed (through %)', TG_OP, TG_TABLE_NAME, v_closed USING ERRCODE = '55000';
            END IF;
            IF v_closed IS NOT NULL AND v_day <= v_closed THEN
                RAISE EXCEPTION 'PERIOD_CLOSED: % of % dated % is in a period closed through %', TG_OP, TG_TABLE_NAME, v_day, v_closed USING ERRCODE = '55000';
            END IF;
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END $f$;
    CREATE TRIGGER trg_hotel_period_guard BEFORE INSERT OR UPDATE OR DELETE ON public.hotel_booking_payments FOR EACH ROW EXECUTE FUNCTION public.hotel_period_guard('paid_at');
    CREATE TRIGGER trg_hotel_period_guard BEFORE INSERT OR UPDATE OR DELETE ON public.hotel_cash_movements FOR EACH ROW EXECUTE FUNCTION public.hotel_period_guard('movement_date');
    CREATE TRIGGER trg_hotel_period_guard BEFORE INSERT OR UPDATE OR DELETE ON public.hotel_expenses FOR EACH ROW EXECUTE FUNCTION public.hotel_period_guard('expense_date');

    -- Gateway model: the client sends only action, closed_through and reason. No UPDATE/DELETE operation exists.
    INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, allowed_ops, hooks, allowed_roles_select, allowed_roles_insert,
                                    allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant, schema_json)
    VALUES ('hotel_period_closes', 'hotel_period_closes', 'id',
     '["id_company", "action", "closed_through", "reason"]'::jsonb,
     ARRAY['SELECT', 'INSERT', 'GETALL', 'GETONE'], '{"pre": [], "post": []}'::jsonb, 'ADMIN', 'ADMIN', 'ADMIN', 'ADMIN', '[]'::jsonb, false, true,
     '{"action": {"type": "text", "label": "Accion", "required": true}, "closed_through": {"type": "date", "label": "Cerrado hasta"}, "reason": {"type": "text", "label": "Motivo"}}'::jsonb);

    -- verify
    SELECT count(*) INTO n FROM pg_trigger WHERE tgname = 'trg_hotel_period_guard' AND NOT tgisinternal;
    IF n <> 3 THEN RAISE EXCEPTION 'ABORT: expected 3 guard triggers, found %. Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM public.crud_models WHERE model_name = 'hotel_period_closes' AND NOT (allowed_ops && ARRAY['UPDATE', 'DELETE']);
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the model must exist without UPDATE and DELETE (found %). Nothing was changed.', n; END IF;
    fp1 := pg_temp.h014_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: a guarded table or another crud_models row changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H014: objects created; the fingerprint of the guarded tables and of the other crud_models rows is unchanged.';
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h014.noop', true), '') = 'true' AS h014_noop \gset
\if :h014_noop
ROLLBACK;
\echo 'H014: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H014 COMMITTED - verify with H014_state_check.sql ***'
\elif :rehearse
ROLLBACK;
\echo '*** H014 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H014 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
