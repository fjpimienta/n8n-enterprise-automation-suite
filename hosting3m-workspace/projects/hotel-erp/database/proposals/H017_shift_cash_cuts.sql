-- H017_shift_cash_cuts.sql  (PROPOSAL: not applied anywhere)
-- Cash count at the end of a shift ("corte de caja"). ADDITIVE: one table, one function that computes the open shift, one view, four triggers and two crud_models rows.
-- No existing row is changed.
--   hotel_shift_cuts        append-only, id_company NOT NULL. The client sends ONLY counted_cash, withdrawn_cash, note, and what it was shown: previous_id and expected_cash.
--                           A BEFORE INSERT trigger takes the actor from hotel_set_actor (ADMIN or EDITOR, same company) and computes everything else.
--                           When previous_id or expected_cash no longer match, the cut is refused with SHIFT_CHANGED: somebody recorded a payment, an expense or another cut meanwhile.
--   hotel_shift_state(co)   the open shift of one company. Used by the view and by the trigger, so the screen and the saved cut can never use different rules.
--   vw_hotel_shift_open     one row per company with the open shift (gateway model hotel_shift_open, read only). security_invoker so the caller's rights apply.
-- Rule: expected = cash left by the previous cut + cash payments - cash expenses +/- cancelled bookings, all RECORDED since the previous cut.
--   * "Since the previous cut" uses row ids (last_payment_id, last_expense_id, last_audit_id), never clocks: a row belongs to exactly one cut.
--   * Method: vw_booking_payments_effective ('cash') and vw_expenses_effective ('Efectivo', status APPROVED), as the reconciliation screen does.
--   * A payment of a cancelled booking counts as returned, as the ledger does. If it belonged to an earlier cut, it is subtracted in the cut of the shift in which the booking
--     was cancelled (cancelled_cash, read from the H013 audit log); a booking that is active again adds it back.
--   * A payment or expense DATED before the day of the previous cut (late capture) is not part of this shift: its cash was already counted then. It is reported in late_cash.
--   * An edit or a method correction of a row that an earlier cut already included does not reach the next cut: the drawer was counted by hand in that cut.
--   * Moves between cash and bank (hotel_cash_movements) are not included. Money taken out of the drawer is withdrawn_cash, at the cut.
--   * The first cut of a company only sets the starting fund: expected = counted, difference 0.
--   * A difference needs a note of at least 5 characters.
-- Locks while a cut is saved: an advisory lock per company, and SHARE on payments, expenses and bookings (writers wait a few milliseconds), so an id lower than the saved
-- mark can never be committed later. lock_timeout 5s.
-- Order: H010, H013, H015 and H016 applied, then H017.
-- Multi-tenant: id_company integer NOT NULL, no DEFAULT, FK to companys (RESTRICT). The gateway scopes both models by the company of the verified token.
-- No DROP, no DELETE, no TRUNCATE, no row changes in existing tables: a fingerprint of the OTHER crud_models rows is compared at the end.
--
-- Modes (psql variables): (default) DRY RUN, writes nothing | rehearse=true: full path, then ROLLBACK | apply=true: full path, then COMMIT.
-- Safety: ONE transaction, lock_timeout 5s, statement_timeout 30s. CLOCK RULE: do not apply within a minute of :00, :15, :30, :45.
-- Rollback: H017_rollback.sql. State: H017_state_check.sql. Tests: H017_tests.sql. Procedure: H017_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true] -f H017_shift_cash_cuts.sql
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
SELECT set_config('h017.apply', :'apply', true) AS apply, set_config('h017.rehearse', :'rehearse', true) AS rehearse, set_config('h017.noop', 'false', true) AS noop;

CREATE OR REPLACE FUNCTION pg_temp.h017_fp() RETURNS text LANGUAGE sql AS $f$
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM public.crud_models x WHERE x.model_name NOT IN ('hotel_shift_cuts', 'hotel_shift_open');
$f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h017.apply')::boolean;
    v_rehearse boolean := current_setting('h017.rehearse')::boolean;
    n          bigint;
    t_cut boolean; v_view boolean; f_state boolean; m_n int; trg int;
    fp0 text; fp1 text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;

    IF to_regclass('public.companys') IS NULL OR to_regclass('public.crud_models') IS NULL OR to_regclass('public.hotel_bookings') IS NULL THEN
        RAISE EXCEPTION 'ABORT: companys, crud_models or hotel_bookings does not exist. Nothing was changed.';
    END IF;
    IF to_regclass('public.hotel_audit_log') IS NULL OR to_regprocedure('public.hotel_audit_row()') IS NULL OR to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H013 is not applied. Nothing was changed.';
    END IF;
    IF to_regclass('public.hotel_booking_payments') IS NULL OR to_regclass('public.vw_booking_payments_effective') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H010 or H015 is not applied. Nothing was changed.';
    END IF;
    IF to_regclass('public.hotel_expenses') IS NULL OR to_regclass('public.vw_expenses_effective') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H016 is not applied. Nothing was changed.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.hotel_bookings'::regclass AND tgname = 'trg_hotel_audit' AND NOT tgisinternal AND tgenabled = 'O') THEN
        RAISE EXCEPTION 'ABORT: the H013 audit trigger of hotel_bookings is missing or disabled; cancelled bookings could not be tracked. Nothing was changed.';
    END IF;
    SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'crud_models'
       AND column_name IN ('model_name','table_name','primary_key','allowed_fields','allowed_ops','hooks','allowed_roles_select','allowed_roles_insert','allowed_roles_update','allowed_roles_delete','joins','is_global','sp_requires_tenant','schema_json');
    IF n <> 14 THEN RAISE EXCEPTION 'ABORT: crud_models does not have the 14 expected columns (found %). Nothing was changed.', n; END IF;

    t_cut := to_regclass('public.hotel_shift_cuts') IS NOT NULL;
    v_view := to_regclass('public.vw_hotel_shift_open') IS NOT NULL;
    f_state := to_regprocedure('public.hotel_shift_state(integer)') IS NOT NULL;
    SELECT count(*) INTO m_n FROM public.crud_models WHERE model_name IN ('hotel_shift_cuts', 'hotel_shift_open');
    SELECT count(*) INTO trg FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h017_%';

    IF t_cut AND v_view AND f_state AND m_n = 2 AND trg = 4 THEN
        PERFORM set_config('h017.noop', 'true', true);
        RAISE NOTICE 'H017: already applied. Nothing was changed.';
        RETURN;
    END IF;
    IF t_cut OR v_view OR f_state OR m_n <> 0 OR trg <> 0 THEN
        RAISE EXCEPTION 'ABORT: H017 is partially present (table %, view %, function %, models %/2, triggers %/4). Review it. Nothing was changed.', t_cut, v_view, f_state, m_n, trg;
    END IF;
    IF NOT (v_apply OR v_rehearse) THEN
        RAISE NOTICE 'H017 dry run: every precondition holds; it would only create the objects.';
        RETURN;
    END IF;
    fp0 := pg_temp.h017_fp();

    CREATE TABLE public.hotel_shift_cuts (
        id              serial PRIMARY KEY,
        id_company      integer NOT NULL,
        previous_id     integer,
        opened_at       timestamptz,
        opening_cash    numeric(12,2) NOT NULL,
        cash_in         numeric(12,2) NOT NULL,
        cash_in_count   integer NOT NULL,
        cash_out        numeric(12,2) NOT NULL,
        cash_out_count  integer NOT NULL,
        cancelled_cash  numeric(12,2) NOT NULL,
        late_cash       numeric(12,2) NOT NULL,
        expected_cash   numeric(12,2) NOT NULL,
        counted_cash    numeric(12,2) NOT NULL,
        difference      numeric(12,2) NOT NULL,
        withdrawn_cash  numeric(12,2) NOT NULL,
        left_cash       numeric(12,2) NOT NULL,
        note            text,
        last_payment_id integer NOT NULL,
        last_expense_id integer NOT NULL,
        last_audit_id   bigint NOT NULL,
        closed_by       text NOT NULL,
        closed_by_role  text NOT NULL,
        created_at      timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT hotel_shift_cuts_counted_chk CHECK (counted_cash >= 0),
        CONSTRAINT hotel_shift_cuts_withdrawn_chk CHECK (withdrawn_cash >= 0 AND withdrawn_cash <= counted_cash),
        CONSTRAINT hotel_shift_cuts_expected_chk CHECK (previous_id IS NULL OR expected_cash = opening_cash + cash_in - cash_out + cancelled_cash),
        CONSTRAINT hotel_shift_cuts_math_chk CHECK (difference = counted_cash - expected_cash AND left_cash = counted_cash - withdrawn_cash),
        CONSTRAINT hotel_shift_cuts_note_chk CHECK (difference = 0 OR length(btrim(coalesce(note, ''))) >= 5),
        CONSTRAINT hotel_shift_cuts_note_len_chk CHECK (length(note) <= 300),
        CONSTRAINT hotel_shift_cuts_id_company_key UNIQUE (id, id_company),
        CONSTRAINT hotel_shift_cuts_company_fkey FOREIGN KEY (id_company) REFERENCES public.companys (id_company) ON DELETE RESTRICT,
        CONSTRAINT hotel_shift_cuts_previous_fkey FOREIGN KEY (previous_id, id_company) REFERENCES public.hotel_shift_cuts (id, id_company) ON DELETE RESTRICT
    );
    -- The cuts of a company form one chain: one first cut, and one follower per cut.
    CREATE UNIQUE INDEX hotel_shift_cuts_chain_key ON public.hotel_shift_cuts (id_company, coalesce(previous_id, 0));

    -- The open shift of one company. STABLE: inside the trigger each call sees what was committed before the locks were granted.
    CREATE FUNCTION public.hotel_shift_state(p_company integer)
    RETURNS TABLE (previous_id integer, opened_at timestamptz, opening_cash numeric, cash_in numeric, cash_in_count integer, cash_out numeric, cash_out_count integer,
                   cancelled_cash numeric, late_cash numeric, expected_cash numeric, last_payment_id integer, last_expense_id integer, last_audit_id bigint)
    LANGUAGE plpgsql STABLE AS $f$
    DECLARE
        c        public.hotel_shift_cuts%ROWTYPE;
        v_day    date;
        v_late_in numeric; v_late_out numeric;
    BEGIN
        SELECT * INTO c FROM public.hotel_shift_cuts x WHERE x.id_company = p_company ORDER BY x.id DESC LIMIT 1;
        SELECT coalesce(max(p.id), 0) INTO last_payment_id FROM public.hotel_booking_payments p WHERE p.id_company = p_company;
        SELECT coalesce(max(e.id), 0) INTO last_expense_id FROM public.hotel_expenses e WHERE e.id_company = p_company;
        SELECT coalesce(max(a.id), 0) INTO last_audit_id FROM public.hotel_audit_log a WHERE a.id_company = p_company;
        IF c.id IS NULL THEN   -- no cut yet: the first count sets the starting fund
            opening_cash := 0; cash_in := 0; cash_in_count := 0; cash_out := 0; cash_out_count := 0; cancelled_cash := 0; late_cash := 0;
            RETURN NEXT; RETURN;
        END IF;
        previous_id := c.id; opened_at := c.created_at; opening_cash := c.left_cash;
        v_day := (c.created_at AT TIME ZONE 'America/Mexico_City')::date;

        SELECT coalesce(sum(p.amount) FILTER (WHERE p.paid_at >= v_day), 0), count(*) FILTER (WHERE p.paid_at >= v_day), coalesce(sum(p.amount) FILTER (WHERE p.paid_at < v_day), 0)
          INTO cash_in, cash_in_count, v_late_in
          FROM public.vw_booking_payments_effective p
          JOIN public.hotel_bookings b ON b.id = p.booking_id AND b.id_company = p.id_company
         WHERE p.id_company = p_company AND p.id > c.last_payment_id AND p.effective_method = 'cash' AND lower(btrim(coalesce(b.status, ''))) <> 'cancelled';

        SELECT coalesce(sum(e.amount) FILTER (WHERE e.expense_date::date >= v_day OR e.expense_date IS NULL), 0), count(*) FILTER (WHERE e.expense_date::date >= v_day OR e.expense_date IS NULL),
               coalesce(sum(e.amount) FILTER (WHERE e.expense_date::date < v_day), 0)
          INTO cash_out, cash_out_count, v_late_out
          FROM public.vw_expenses_effective e
         WHERE e.id_company = p_company AND e.id > c.last_expense_id AND e.effective_method = 'Efectivo' AND upper(btrim(coalesce(e.status, ''))) = 'APPROVED';
        late_cash := v_late_in - v_late_out;

        -- Bookings whose status changed since the previous cut: compare the status they had then with the one they have now, for the payments already counted.
        SELECT coalesce(sum(CASE WHEN s.was = 'cancelled' AND s.now_status <> 'cancelled' THEN p.amount WHEN s.was <> 'cancelled' AND s.now_status = 'cancelled' THEN -p.amount ELSE 0 END), 0)
          INTO cancelled_cash
          FROM (SELECT DISTINCT ON (a.record_id) b.id AS booking_id, lower(btrim(coalesce(a.old_values ->> 'status', ''))) AS was, lower(btrim(coalesce(b.status, ''))) AS now_status
                  FROM public.hotel_audit_log a
                  JOIN public.hotel_bookings b ON b.id::text = a.record_id AND b.id_company = a.id_company
                 WHERE a.id_company = p_company AND a.id > c.last_audit_id AND a.table_name = 'hotel_bookings' AND a.action = 'UPDATE' AND 'status' = ANY (a.changed_fields)
                 ORDER BY a.record_id, a.id) s
          JOIN public.vw_booking_payments_effective p ON p.booking_id = s.booking_id AND p.id_company = p_company
         WHERE p.id <= c.last_payment_id AND p.effective_method = 'cash';

        -- hotel_expenses.amount has no fixed scale; the client sends back the amount it was shown, so everything is in cents
        cash_in := round(cash_in, 2); cash_out := round(cash_out, 2); cancelled_cash := round(cancelled_cash, 2); late_cash := round(late_cash, 2);
        expected_cash := opening_cash + cash_in - cash_out + cancelled_cash;
        RETURN NEXT;
    END $f$;

    CREATE VIEW public.vw_hotel_shift_open WITH (security_invoker = true) AS
    SELECT co.id_company, s.previous_id, s.opened_at, s.opening_cash, s.cash_in, s.cash_in_count, s.cash_out, s.cash_out_count, s.cancelled_cash, s.late_cash, s.expected_cash,
           now() AS created_at   -- the v5 gateway sorts getall by created_at
      FROM public.companys co
     CROSS JOIN LATERAL public.hotel_shift_state(co.id_company) s;

    CREATE FUNCTION public.hotel_h017_cut_before() RETURNS trigger LANGUAGE plpgsql AS $f$
    DECLARE
        v_email text := nullif(btrim(coalesce(current_setting('hotel.actor_email', true), '')), '');
        v_role  text := nullif(btrim(coalesce(current_setting('hotel.actor_role', true), '')), '');
        v_comp  text := nullif(btrim(coalesce(current_setting('hotel.actor_company', true), '')), '');
        s       record;
    BEGIN
        IF v_email IS NULL OR v_role IS NULL OR v_comp IS NULL THEN RAISE EXCEPTION 'SHIFT_ACTOR_REQUIRED: a cut needs a verified actor' USING ERRCODE = '42501'; END IF;
        IF v_role NOT IN ('ADMIN', 'EDITOR') THEN RAISE EXCEPTION 'SHIFT_ROLE_NOT_ALLOWED: only ADMIN and EDITOR can close a shift' USING ERRCODE = '42501'; END IF;
        IF v_comp <> NEW.id_company::text THEN RAISE EXCEPTION 'SHIFT_COMPANY_MISMATCH: the acting company differs from the row company' USING ERRCODE = '42501'; END IF;
        IF NEW.counted_cash IS NULL OR NEW.counted_cash = 'NaN' OR NEW.counted_cash < 0 THEN RAISE EXCEPTION 'SHIFT_COUNT_INVALID: the counted cash must be zero or more' USING ERRCODE = '22023'; END IF;
        NEW.withdrawn_cash := coalesce(NEW.withdrawn_cash, 0);
        IF NEW.withdrawn_cash = 'NaN' OR NEW.withdrawn_cash < 0 OR NEW.withdrawn_cash > NEW.counted_cash THEN
            RAISE EXCEPTION 'SHIFT_WITHDRAWN_INVALID: the withdrawn cash must be between zero and the counted cash' USING ERRCODE = '22023';
        END IF;
        NEW.note := nullif(btrim(coalesce(NEW.note, '')), '');

        PERFORM set_config('lock_timeout', '5s', true);
        PERFORM pg_advisory_xact_lock(hashtext('hotel_h017_cut'), NEW.id_company);
        LOCK TABLE public.hotel_booking_payments, public.hotel_expenses, public.hotel_bookings IN SHARE MODE;
        SELECT * INTO s FROM public.hotel_shift_state(NEW.id_company);

        IF NEW.previous_id IS DISTINCT FROM s.previous_id OR (s.previous_id IS NOT NULL AND NEW.expected_cash IS DISTINCT FROM s.expected_cash) THEN
            RAISE EXCEPTION 'SHIFT_CHANGED: there are new movements or another cut since the amounts were read' USING ERRCODE = '40001';
        END IF;
        NEW.opened_at := s.opened_at;
        NEW.opening_cash := s.opening_cash;
        NEW.cash_in := s.cash_in;           NEW.cash_in_count := s.cash_in_count;
        NEW.cash_out := s.cash_out;         NEW.cash_out_count := s.cash_out_count;
        NEW.cancelled_cash := s.cancelled_cash;
        NEW.late_cash := s.late_cash;
        NEW.expected_cash := coalesce(s.expected_cash, NEW.counted_cash);
        NEW.difference := NEW.counted_cash - NEW.expected_cash;
        NEW.left_cash := NEW.counted_cash - NEW.withdrawn_cash;
        IF NEW.difference <> 0 AND length(coalesce(NEW.note, '')) < 5 THEN
            RAISE EXCEPTION 'SHIFT_NOTE_REQUIRED: a difference needs a note of at least 5 characters' USING ERRCODE = '22023';
        END IF;
        NEW.last_payment_id := s.last_payment_id;
        NEW.last_expense_id := s.last_expense_id;
        NEW.last_audit_id := s.last_audit_id;
        NEW.closed_by := v_email;
        NEW.closed_by_role := v_role;
        NEW.created_at := clock_timestamp();
        RETURN NEW;
    END $f$;
    CREATE FUNCTION public.hotel_h017_immutable() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
        RAISE EXCEPTION '% is append-only (% blocked)', TG_TABLE_NAME, TG_OP USING ERRCODE = '42501';
    END $f$;
    CREATE TRIGGER trg_hotel_h017_cut_before BEFORE INSERT ON public.hotel_shift_cuts FOR EACH ROW EXECUTE FUNCTION public.hotel_h017_cut_before();
    CREATE TRIGGER trg_hotel_h017_audit AFTER INSERT ON public.hotel_shift_cuts FOR EACH ROW EXECUTE FUNCTION public.hotel_audit_row();
    CREATE TRIGGER trg_hotel_h017_immutable BEFORE UPDATE OR DELETE ON public.hotel_shift_cuts FOR EACH ROW EXECUTE FUNCTION public.hotel_h017_immutable();
    CREATE TRIGGER trg_hotel_h017_no_truncate BEFORE TRUNCATE ON public.hotel_shift_cuts FOR EACH STATEMENT EXECUTE FUNCTION public.hotel_h017_immutable();

    -- Gateway models. Reception (EDITOR) reads and adds cuts; nobody updates or deletes them. id, the computed amounts, closed_by and created_at are not client fields.
    INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, allowed_ops, hooks, allowed_roles_select, allowed_roles_insert,
                                    allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant, schema_json)
    VALUES
    ('hotel_shift_cuts', 'hotel_shift_cuts', 'id',
     '["id_company", "previous_id", "expected_cash", "counted_cash", "withdrawn_cash", "note"]'::jsonb, ARRAY['SELECT', 'INSERT', 'GETALL', 'GETONE'], '{"pre": [], "post": []}'::jsonb,
     'ADMIN,EDITOR', 'ADMIN,EDITOR', 'ADMIN', 'ADMIN', '[]'::jsonb, false, true,
     '{"counted_cash": {"type": "number", "label": "Efectivo contado", "required": true}, "withdrawn_cash": {"type": "number", "label": "Efectivo retirado"}, "note": {"type": "text", "label": "Nota"}}'::jsonb),
    ('hotel_shift_open', 'vw_hotel_shift_open', 'id_company',
     '["id_company"]'::jsonb, ARRAY['SELECT', 'GETALL'], '{"pre": [], "post": []}'::jsonb,
     'ADMIN,EDITOR', 'ADMIN', 'ADMIN', 'ADMIN', '[]'::jsonb, false, true, '{"expected_cash": {"type": "number", "label": "Efectivo esperado"}}'::jsonb);

    -- verify
    SELECT count(*) INTO n FROM public.crud_models WHERE model_name IN ('hotel_shift_cuts', 'hotel_shift_open') AND NOT (allowed_ops && ARRAY['UPDATE', 'DELETE']) AND allowed_roles_select = 'ADMIN,EDITOR';
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: the two models must exist without UPDATE and DELETE (found %). Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h017_%';
    IF n <> 4 THEN RAISE EXCEPTION 'ABORT: expected 4 H017 triggers, found %. Nothing was changed.', n; END IF;
    fp1 := pg_temp.h017_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: other crud_models rows changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H017: objects created; the fingerprint of the other crud_models rows is unchanged.';
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h017.noop', true), '') = 'true' AS h017_noop \gset
\if :h017_noop
ROLLBACK;
\echo 'H017: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H017 COMMITTED - verify with H017_state_check.sql ***'
\elif :rehearse
ROLLBACK;
\echo '*** H017 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H017 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
