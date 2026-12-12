-- H013_hotel_audit_log.sql  (PROPOSAL: not applied anywhere)
-- Audit log ("bitacora de auditoria") for the financial tables of the hotel. ADDITIVE ONLY: one new table, four functions, four triggers and one crud_models row.
--   hotel_audit_log   append-only: who (actor_email, actor_role), what (table_name, record_id, action), when (occurred_at), previous and new value
--                     (old_values / new_values, jsonb, only the tracked columns) and the columns that changed. UPDATE, DELETE and TRUNCATE are blocked by triggers.
--   hotel_audit_row() AFTER INSERT/UPDATE/DELETE row trigger function. Captured tables and columns:
--                       hotel_booking_payments, hotel_cash_movements, hotel_expenses   every column
--                       hotel_bookings   ONLY status, payment_status, amount_paid, total_amount, payment_method (an UPDATE touching none of them writes no entry)
--                     Keys that look like secrets (password, token, secret, api_key, authorization) are never stored.
--   hotel_set_actor()  called by the gateway inside the write statement (in place of the tenant value) to record the verified actor for the triggers.
--   hotel_audit_event()  helper for non-row events. Period close (next proposal) uses it to log PERIOD_CLOSE and PERIOD_REOPEN in this same log.
--   crud_models       one row, hotel_audit_log, operations SELECT/GETALL/GETONE only, ADMIN only: the gateway can never write it.
-- WHO: the n8n v5 gateway sets three transaction-local settings inside the same statement as the write (hotel.actor_email, hotel.actor_role,
-- hotel.actor_company), all from the VERIFIED token, never from the request (see the "Build Query" snippet in H013_RUNBOOK.md). When the settings are absent the
-- entry is still written, as actor "DB:<current_user>" with actor_source 'DB', so direct psql changes are visible without breaking maintenance scripts.
-- When hotel.actor_company is set and differs from the row's id_company the write FAILS (fail-closed tenant check).
-- Multi-tenant: id_company NOT NULL without DEFAULT, FK to companys (RESTRICT); taken from the changed row; a row without id_company makes the write fail.
-- No DROP, no DELETE, no TRUNCATE, no existing column or row changes: a fingerprint of the four audited tables and of the OTHER crud_models rows is compared at
-- the end. HARD PRECONDITION: H010 applied (hotel_booking_payments and hotel_cash_movements exist). Order: H010, H011, H012, then H013.
--
-- Modes (psql variables)
--   (default)        DRY RUN: checks every precondition, writes nothing, takes no lock.
--   rehearse=true    REHEARSAL: locks and runs the FULL path inside the transaction, then ROLLBACK.
--   apply=true       APPLY: the same path, then COMMIT. Cannot be combined with rehearse=true.
-- Safety: ONE transaction, SET LOCAL lock_timeout '5s' and statement_timeout '30s'; creating a trigger takes SHARE ROW EXCLUSIVE on its table for a moment
-- (writes wait, reads never). CLOCK RULE: do not apply within a minute of :00, :15, :30 or :45.
-- Rollback: H013_rollback.sql (drops only the four triggers and disables the model; the log table and its rows stay). State: H013_state_check.sql.
-- Tests: H013_tests.sql. Procedure: H013_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true] -f H013_hotel_audit_log.sql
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
SELECT set_config('h013.apply', :'apply', true) AS apply, set_config('h013.rehearse', :'rehearse', true) AS rehearse, set_config('h013.noop', 'false', true) AS noop;

-- Fingerprint: every row of the four audited tables and every crud_models row except the new model. Must be identical before and after.
CREATE OR REPLACE FUNCTION pg_temp.h013_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text; b text;
BEGIN
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO a FROM (
        SELECT 'b' || t::text AS x FROM public.hotel_bookings t UNION ALL SELECT 'e' || t::text FROM public.hotel_expenses t
        UNION ALL SELECT 'p' || t::text FROM public.hotel_booking_payments t UNION ALL SELECT 'm' || t::text FROM public.hotel_cash_movements t) s;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO b FROM public.crud_models x WHERE x.model_name <> 'hotel_audit_log';
    RETURN md5(a || '|' || b);
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h013.apply')::boolean;
    v_rehearse boolean := current_setting('h013.rehearse')::boolean;
    v_write    boolean;
    n          bigint;
    t_log      boolean; m_log boolean; f_row boolean; f_evt boolean; f_imm boolean; f_set boolean; trg int;
    r          record;
    fp0        text;
    fp1        text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;

    IF to_regclass('public.hotel_bookings') IS NULL OR to_regclass('public.hotel_expenses') IS NULL OR to_regclass('public.companys') IS NULL OR to_regclass('public.crud_models') IS NULL THEN
        RAISE EXCEPTION 'ABORT: hotel_bookings, hotel_expenses, companys or crud_models does not exist. Nothing was changed.';
    END IF;
    IF to_regclass('public.hotel_booking_payments') IS NULL OR to_regclass('public.hotel_cash_movements') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H010 is not applied (hotel_booking_payments or hotel_cash_movements is missing). Apply H010 first. Nothing was changed.';
    END IF;
    IF v_write THEN
        LOCK TABLE public.hotel_bookings, public.hotel_expenses, public.hotel_booking_payments, public.hotel_cash_movements IN SHARE ROW EXCLUSIVE MODE;
    END IF;

    -- every audited table must carry id_company integer NOT NULL (fail-closed)
    FOR r IN SELECT unnest(ARRAY['hotel_bookings', 'hotel_expenses', 'hotel_booking_payments', 'hotel_cash_movements']) AS t LOOP
        SELECT count(*) INTO n FROM pg_attribute a WHERE a.attrelid = ('public.' || r.t)::regclass AND NOT a.attisdropped
           AND a.attname = 'id_company' AND format_type(a.atttypid, a.atttypmod) = 'integer' AND a.attnotnull;
        IF n <> 1 THEN RAISE EXCEPTION 'ABORT: %.id_company must be integer NOT NULL. Nothing was changed.', r.t; END IF;
    END LOOP;
    -- the tracked booking columns must exist
    SELECT count(*) INTO n FROM pg_attribute a WHERE a.attrelid = 'public.hotel_bookings'::regclass AND NOT a.attisdropped
       AND a.attname IN ('status', 'payment_status', 'amount_paid', 'total_amount', 'payment_method');
    IF n <> 5 THEN RAISE EXCEPTION 'ABORT: hotel_bookings lacks tracked columns (found % of 5). Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'crud_models'
       AND column_name IN ('model_name','table_name','primary_key','allowed_fields','allowed_ops','hooks','allowed_roles_select','allowed_roles_insert','allowed_roles_update','allowed_roles_delete','joins','is_global','sp_requires_tenant','schema_json');
    IF n <> 14 THEN RAISE EXCEPTION 'ABORT: crud_models does not have the 14 expected columns (found %). Nothing was changed.', n; END IF;
    -- no foreign trigger on the audited tables (ours are named trg_hotel_audit)
    SELECT count(*) INTO n FROM pg_trigger WHERE tgrelid IN ('public.hotel_bookings'::regclass, 'public.hotel_expenses'::regclass, 'public.hotel_booking_payments'::regclass, 'public.hotel_cash_movements'::regclass)
       AND NOT tgisinternal AND tgname NOT IN ('trg_hotel_audit', 'trg_hotel_period_guard');
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % unexpected trigger(s) on the audited tables. Review them first. Nothing was changed.', n; END IF;

    t_log := to_regclass('public.hotel_audit_log') IS NOT NULL;
    m_log := EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_audit_log');
    f_row := to_regprocedure('public.hotel_audit_row()') IS NOT NULL;
    f_evt := to_regprocedure('public.hotel_audit_event(integer,text,text,text,jsonb,jsonb)') IS NOT NULL;
    f_imm := to_regprocedure('public.hotel_audit_immutable()') IS NOT NULL;
    f_set := to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NOT NULL;
    SELECT count(*) INTO trg FROM pg_trigger WHERE tgname = 'trg_hotel_audit' AND NOT tgisinternal
       AND tgrelid IN ('public.hotel_bookings'::regclass, 'public.hotel_expenses'::regclass, 'public.hotel_booking_payments'::regclass, 'public.hotel_cash_movements'::regclass);

    IF t_log AND m_log AND f_row AND f_evt AND f_imm AND f_set AND trg = 4 THEN
        PERFORM set_config('h013.noop', 'true', true);
        RAISE NOTICE 'H013: already applied (log table, functions, four triggers and the model exist). Nothing was changed.';
        RETURN;
    END IF;
    IF t_log OR m_log OR f_row OR f_evt OR f_imm OR f_set OR trg <> 0 THEN
        RAISE EXCEPTION 'ABORT: H013 is partially present (table %, model %, row fn %, event fn %, immutable fn %, set-actor fn %, triggers %/4). Review it. Nothing was changed.', t_log, m_log, f_row, f_evt, f_imm, f_set, trg;
    END IF;

    fp0 := pg_temp.h013_fp();
    IF NOT v_write THEN
        RAISE NOTICE 'H013 dry run: every precondition holds; it would create hotel_audit_log, four functions, four triggers and one crud_models row. No lock was taken.';
        RETURN;
    END IF;

    CREATE TABLE public.hotel_audit_log (
        id            bigserial PRIMARY KEY,
        id_company    integer NOT NULL,
        table_name    varchar(63) NOT NULL,
        record_id     text NOT NULL,
        action        varchar(20) NOT NULL,
        old_values    jsonb,
        new_values    jsonb,
        changed_fields text[],
        actor_email   text NOT NULL,
        actor_role    text,
        actor_source  varchar(10) NOT NULL,
        txid          bigint NOT NULL DEFAULT txid_current(),
        occurred_at   timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT hotel_audit_log_action_chk CHECK (action IN ('INSERT', 'UPDATE', 'DELETE', 'PERIOD_CLOSE', 'PERIOD_REOPEN')),
        CONSTRAINT hotel_audit_log_source_chk CHECK (actor_source IN ('GATEWAY', 'DB')),
        CONSTRAINT hotel_audit_log_actor_chk CHECK (length(btrim(actor_email)) > 0),
        CONSTRAINT hotel_audit_log_company_fkey FOREIGN KEY (id_company) REFERENCES public.companys (id_company) ON DELETE RESTRICT
    );
    CREATE INDEX idx_hotel_audit_log_company_time ON public.hotel_audit_log (id_company, occurred_at DESC, id DESC);
    CREATE INDEX idx_hotel_audit_log_company_record ON public.hotel_audit_log (id_company, table_name, record_id);

    -- append-only: no UPDATE, DELETE or TRUNCATE, for any role (a superuser can still drop the trigger; that shows in the catalog and in the state check)
    CREATE FUNCTION public.hotel_audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
        RAISE EXCEPTION 'hotel_audit_log is append-only (% blocked)', TG_OP USING ERRCODE = '42501';
    END $f$;
    CREATE TRIGGER trg_hotel_audit_log_immutable BEFORE UPDATE OR DELETE ON public.hotel_audit_log FOR EACH ROW EXECUTE FUNCTION public.hotel_audit_immutable();
    CREATE TRIGGER trg_hotel_audit_log_no_truncate BEFORE TRUNCATE ON public.hotel_audit_log FOR EACH STATEMENT EXECUTE FUNCTION public.hotel_audit_immutable();

    -- Called by the gateway INSIDE the write statement, in place of the tenant value: it records the verified actor for the triggers (transaction-local) and returns
    -- the company unchanged, e.g. WHERE id_company = hotel_set_actor($1, $2, $3). Fails closed on an empty actor, an invalid role or a non-positive company.
    CREATE FUNCTION public.hotel_set_actor(p_email text, p_role text, p_company integer) RETURNS integer LANGUAGE plpgsql VOLATILE AS $f$
    BEGIN
        IF p_company IS NULL OR p_company <= 0 THEN RAISE EXCEPTION 'hotel_set_actor: invalid company' USING ERRCODE = '23502'; END IF;
        IF p_email IS NULL OR length(btrim(p_email)) = 0 OR length(p_email) > 254 THEN RAISE EXCEPTION 'hotel_set_actor: empty or oversized actor' USING ERRCODE = '23502'; END IF;
        IF p_role IS NULL OR p_role !~ '^[A-Z_]{1,30}$' THEN RAISE EXCEPTION 'hotel_set_actor: invalid role' USING ERRCODE = '23502'; END IF;
        PERFORM set_config('hotel.actor_email', btrim(p_email), true), set_config('hotel.actor_role', p_role, true), set_config('hotel.actor_company', p_company::text, true);
        RETURN p_company;
    END $f$;

    -- Event writer shared by the row trigger and by period close. Resolves the actor and enforces the tenant check.
    CREATE FUNCTION public.hotel_audit_event(p_company integer, p_table text, p_record text, p_action text, p_old jsonb, p_new jsonb) RETURNS void LANGUAGE plpgsql AS $f$
    DECLARE
        v_email text := nullif(btrim(coalesce(current_setting('hotel.actor_email', true), '')), '');
        v_role  text := nullif(btrim(coalesce(current_setting('hotel.actor_role', true), '')), '');
        v_comp  text := nullif(btrim(coalesce(current_setting('hotel.actor_company', true), '')), '');
        v_secret text := '(password|passwd|token|secret|api_?key|authorization)';
        v_changed text[];
    BEGIN
        IF p_company IS NULL OR p_company <= 0 THEN RAISE EXCEPTION 'hotel_audit: missing id_company (fail-closed)' USING ERRCODE = '23502'; END IF;
        IF v_comp IS NOT NULL AND v_comp <> p_company::text THEN
            RAISE EXCEPTION 'hotel_audit: the acting company (%) differs from the row company (%)', v_comp, p_company USING ERRCODE = '42501';
        END IF;
        -- never store anything that looks like a secret
        IF p_old IS NOT NULL THEN SELECT coalesce(jsonb_object_agg(k, v), '{}'::jsonb) INTO p_old FROM jsonb_each(p_old) e(k, v) WHERE k !~* v_secret; END IF;
        IF p_new IS NOT NULL THEN SELECT coalesce(jsonb_object_agg(k, v), '{}'::jsonb) INTO p_new FROM jsonb_each(p_new) e(k, v) WHERE k !~* v_secret; END IF;
        IF p_action = 'UPDATE' THEN
            SELECT coalesce(array_agg(k ORDER BY k), '{}') INTO v_changed FROM (
                SELECT k FROM jsonb_object_keys(p_old || p_new) k WHERE (p_old -> k) IS DISTINCT FROM (p_new -> k)) c;
        END IF;
        INSERT INTO public.hotel_audit_log (id_company, table_name, record_id, action, old_values, new_values, changed_fields, actor_email, actor_role, actor_source)
        VALUES (p_company, p_table, p_record, p_action, p_old, p_new, v_changed,
                coalesce(v_email, 'DB:' || current_user), v_role, CASE WHEN v_email IS NULL THEN 'DB' ELSE 'GATEWAY' END);
    END $f$;

    -- Row trigger. TG_ARGV = tracked columns (none = every column).
    CREATE FUNCTION public.hotel_audit_row() RETURNS trigger LANGUAGE plpgsql AS $f$
    DECLARE
        v_old jsonb; v_new jsonb; v_company integer; v_id text;
    BEGIN
        IF TG_OP IN ('UPDATE', 'DELETE') THEN v_old := to_jsonb(OLD); END IF;
        IF TG_OP IN ('INSERT', 'UPDATE') THEN v_new := to_jsonb(NEW); END IF;
        v_company := coalesce((v_new ->> 'id_company')::integer, (v_old ->> 'id_company')::integer);
        v_id := coalesce(v_new ->> 'id', v_old ->> 'id');
        IF TG_NARGS > 0 THEN
            IF v_old IS NOT NULL THEN SELECT coalesce(jsonb_object_agg(k, v), '{}'::jsonb) INTO v_old FROM jsonb_each(v_old) e(k, v) WHERE k = ANY (TG_ARGV); END IF;
            IF v_new IS NOT NULL THEN SELECT coalesce(jsonb_object_agg(k, v), '{}'::jsonb) INTO v_new FROM jsonb_each(v_new) e(k, v) WHERE k = ANY (TG_ARGV); END IF;
            IF TG_OP = 'UPDATE' AND v_old = v_new THEN RETURN NULL; END IF;   -- no tracked column changed
        END IF;
        PERFORM public.hotel_audit_event(v_company, TG_TABLE_NAME::text, coalesce(v_id, '?'), TG_OP, v_old, v_new);
        RETURN NULL;
    END $f$;

    CREATE TRIGGER trg_hotel_audit AFTER INSERT OR UPDATE OR DELETE ON public.hotel_booking_payments FOR EACH ROW EXECUTE FUNCTION public.hotel_audit_row();
    CREATE TRIGGER trg_hotel_audit AFTER INSERT OR UPDATE OR DELETE ON public.hotel_cash_movements FOR EACH ROW EXECUTE FUNCTION public.hotel_audit_row();
    CREATE TRIGGER trg_hotel_audit AFTER INSERT OR UPDATE OR DELETE ON public.hotel_expenses FOR EACH ROW EXECUTE FUNCTION public.hotel_audit_row();
    CREATE TRIGGER trg_hotel_audit AFTER INSERT OR UPDATE OR DELETE ON public.hotel_bookings FOR EACH ROW
        EXECUTE FUNCTION public.hotel_audit_row('status', 'payment_status', 'amount_paid', 'total_amount', 'payment_method');

    -- Gateway model: read only, ADMIN only. No INSERT/UPDATE/DELETE operation exists, so the gateway can never write the log.
    INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, allowed_ops, hooks, allowed_roles_select, allowed_roles_insert,
                                    allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant, schema_json)
    VALUES ('hotel_audit_log', 'hotel_audit_log', 'id',
     '["id", "id_company", "table_name", "record_id", "action", "old_values", "new_values", "changed_fields", "actor_email", "actor_role", "actor_source", "occurred_at"]'::jsonb,
     ARRAY['SELECT', 'GETALL', 'GETONE'], '{"pre": [], "post": []}'::jsonb, 'ADMIN', 'ADMIN', 'ADMIN', 'ADMIN', '[]'::jsonb, false, true,
     '{"table_name": {"type": "text", "label": "Tabla"}, "record_id": {"type": "text", "label": "Registro"}, "action": {"type": "text", "label": "Accion"}, "actor_email": {"type": "text", "label": "Usuario"}}'::jsonb);

    -- verify: structure, untouched data
    SELECT count(*) INTO n FROM pg_trigger WHERE tgname = 'trg_hotel_audit' AND NOT tgisinternal;
    IF n <> 4 THEN RAISE EXCEPTION 'ABORT: expected 4 audit triggers, found %. Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM public.crud_models WHERE model_name = 'hotel_audit_log' AND NOT (allowed_ops && ARRAY['INSERT', 'UPDATE', 'DELETE']);
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the model must exist as read only (found %). Nothing was changed.', n; END IF;
    fp1 := pg_temp.h013_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: an audited table or another crud_models row changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H013: objects created; the fingerprint of the audited tables and of the other crud_models rows is unchanged.';
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h013.noop', true), '') = 'true' AS h013_noop \gset
\if :h013_noop
ROLLBACK;
\echo 'H013: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H013 COMMITTED - verify with H013_state_check.sql ***'
\elif :rehearse
ROLLBACK;
\echo '*** H013 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H013 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
