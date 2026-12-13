-- H016_expense_method_corrections.sql  (PROPOSAL: not applied anywhere)
-- A change of the payment method of an EXPENSE needs a reason, and the only way to change it is a visible, audited correction. ADDITIVE: one table, one view,
-- (when missing) one unique constraint, six triggers and one crud_models row. No existing row is changed.
--   hotel_expense_method_corrections  (readable by ADMIN and EDITOR, written by ADMIN only) append-only: expense_id, old_method, new_method, reason (min 5 chars), expense_date, corrected_by, created_at, id_company NOT NULL.
--                           Composite FK (expense_id, id_company) -> hotel_expenses (id, id_company). The expense row keeps its ORIGINAL method: the effective method is the
--                           newest correction or the original. A BEFORE INSERT trigger takes the actor from hotel_set_actor (ADMIN only, same company), validates the new method
--                           and the reason, computes old_method from the database (never from the client), refuses a no-op and a deleted expense (status DELETED), copies the
--                           expense date into expense_date and takes corrected_by from the actor.
--                           The H014 guard function is attached to it (expense_date), so correcting an expense dated in a closed period fails with PERIOD_CLOSED.
--                           The H013 audit function is attached to it (every column: who, when, what), so every correction has its own audit entry.
--   trg_hotel_h016_method_guard on hotel_expenses  BEFORE UPDATE: refuses ANY change of payment_method (EXPENSE_METHOD_USE_CORRECTION), for ALL roles including ADMIN.
--                           It also fires on the UPDATE branch of the gateway upsert (INSERT ... ON CONFLICT (id) DO UPDATE), which today lets an EDITOR overwrite
--                           payment_method of an existing expense by inserting with an existing id. The other columns (amount, description, ...) keep working as today.
--                           A new expense still chooses its method on INSERT. A legacy expense with a NULL method gets its first method through a correction too.
--   vw_expenses_effective   every NOT deleted expense with its original and effective method and the number of corrections. security_invoker so the caller's rights apply.
-- Trigger names are NEW on purpose (trg_hotel_h016_*): H013 and H014 state checks count their own names, so they keep reporting "applied".
-- NOTE: H013 and H014 refuse to RE-RUN when an unknown trigger exists on the tables they touch (their precondition). After H016 they must not be re-run; their
-- state checks still work. Order: H010-H015 applied (H015 is not required by the code, only by the product), then H016.
-- Multi-tenant: the table has id_company integer NOT NULL, no DEFAULT, FK to companys (RESTRICT). The gateway scopes the model by the company of the verified token and
-- the client sends ONLY expense_id, new_method and reason.
-- No DROP, no DELETE, no TRUNCATE, no row changes in existing tables: a fingerprint of hotel_expenses and of the OTHER crud_models rows is compared at the end.
-- A hard DELETE of an expense that has corrections is refused by the foreign key (RESTRICT): expenses are removed with status = 'DELETED', as today.
-- A DBA who must fix a method directly has to disable trg_hotel_h016_method_guard on purpose, in a transaction, and the H013 audit still records it.
--
-- Modes (psql variables): (default) DRY RUN, writes nothing, no lock | rehearse=true: full path, then ROLLBACK | apply=true: full path, then COMMIT.
-- Safety: ONE transaction, lock_timeout 5s, statement_timeout 30s. CLOCK RULE: do not apply within a minute of :00, :15, :30, :45.
-- Rollback: H016_rollback.sql. State: H016_state_check.sql. Tests: H016_tests.sql. Procedure: H016_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true] -f H016_expense_method_corrections.sql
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
SELECT set_config('h016.apply', :'apply', true) AS apply, set_config('h016.rehearse', :'rehearse', true) AS rehearse, set_config('h016.noop', 'false', true) AS noop;

CREATE OR REPLACE FUNCTION pg_temp.h016_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text; b text;
BEGIN
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO a FROM public.hotel_expenses x;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO b FROM public.crud_models x WHERE x.model_name <> 'hotel_expense_method_corrections';
    RETURN md5(a || '|' || b);
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h016.apply')::boolean;
    v_rehearse boolean := current_setting('h016.rehearse')::boolean;
    v_write    boolean;
    n          bigint;
    t_cor boolean; v_view boolean; m_cor boolean; v_uq boolean; trg int;
    fp0 text; fp1 text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;

    IF to_regclass('public.hotel_expenses') IS NULL OR to_regclass('public.companys') IS NULL OR to_regclass('public.crud_models') IS NULL THEN
        RAISE EXCEPTION 'ABORT: hotel_expenses, companys or crud_models does not exist. Nothing was changed.';
    END IF;
    IF to_regclass('public.hotel_audit_log') IS NULL OR to_regprocedure('public.hotel_audit_row()') IS NULL OR to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H013 is not applied. Nothing was changed.';
    END IF;
    IF to_regprocedure('public.hotel_period_guard()') IS NULL OR to_regprocedure('public.hotel_closed_through(integer)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H014 is not applied. Nothing was changed.';
    END IF;
    SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'crud_models'
       AND column_name IN ('model_name','table_name','primary_key','allowed_fields','allowed_ops','hooks','allowed_roles_select','allowed_roles_insert','allowed_roles_update','allowed_roles_delete','joins','is_global','sp_requires_tenant','schema_json');
    IF n <> 14 THEN RAISE EXCEPTION 'ABORT: crud_models does not have the 14 expected columns (found %). Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM pg_attribute a WHERE a.attrelid = 'public.hotel_expenses'::regclass AND NOT a.attisdropped
       AND ((a.attname = 'id' AND format_type(a.atttypid, a.atttypmod) = 'integer') OR (a.attname = 'id_company' AND format_type(a.atttypid, a.atttypmod) = 'integer' AND a.attnotnull)
         OR a.attname IN ('payment_method', 'expense_date', 'status'));
    IF n <> 5 THEN RAISE EXCEPTION 'ABORT: hotel_expenses does not have the expected columns (matching % of 5). Nothing was changed.', n; END IF;
    -- the only triggers allowed on hotel_expenses: H013 audit, H014 guard and (when re-running) ours
    SELECT count(*) INTO n FROM pg_trigger WHERE tgrelid = 'public.hotel_expenses'::regclass AND NOT tgisinternal
       AND tgname NOT IN ('trg_hotel_audit', 'trg_hotel_period_guard', 'trg_hotel_h016_method_guard');
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % unexpected trigger(s) on hotel_expenses. Nothing was changed.', n; END IF;
    IF v_write THEN LOCK TABLE public.hotel_expenses IN SHARE ROW EXCLUSIVE MODE; END IF;

    t_cor := to_regclass('public.hotel_expense_method_corrections') IS NOT NULL;
    v_view := to_regclass('public.vw_expenses_effective') IS NOT NULL;
    m_cor := EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'hotel_expense_method_corrections');
    -- any plain unique index on exactly (id, id_company) serves the composite foreign key, whatever its name
    v_uq := EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = 'public.hotel_expenses'::regclass AND i.indisunique AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnatts = 2
                      AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text) FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)) = ARRAY['id', 'id_company']);
    SELECT count(*) INTO trg FROM pg_trigger WHERE NOT tgisinternal AND (
         (tgrelid = to_regclass('public.hotel_expenses') AND tgname = 'trg_hotel_h016_method_guard')
      OR (tgrelid = to_regclass('public.hotel_expense_method_corrections') AND tgname IN ('trg_hotel_h016_corr_before', 'trg_hotel_h016_period_guard', 'trg_hotel_h016_audit', 'trg_hotel_h016_immutable', 'trg_hotel_h016_no_truncate')));

    IF t_cor AND v_view AND m_cor AND v_uq AND trg = 6 THEN
        PERFORM set_config('h016.noop', 'true', true);
        RAISE NOTICE 'H016: already applied. Nothing was changed.';
        RETURN;
    END IF;
    IF t_cor OR v_view OR m_cor OR trg <> 0 THEN
        RAISE EXCEPTION 'ABORT: H016 is partially present (corrections %, view %, model %, triggers %/6). Review it. Nothing was changed.', t_cor, v_view, m_cor, trg;
    END IF;

    fp0 := pg_temp.h016_fp();
    IF NOT v_write THEN
        RAISE NOTICE 'H016 dry run: every precondition holds; it would % create the objects. No lock was taken.', CASE WHEN v_uq THEN 'only' ELSE 'add UNIQUE (id, id_company) to hotel_expenses and' END;
        RETURN;
    END IF;

    IF NOT v_uq THEN
        ALTER TABLE public.hotel_expenses ADD CONSTRAINT hotel_expenses_id_id_company_key UNIQUE (id, id_company);
    END IF;

    CREATE TABLE public.hotel_expense_method_corrections (
        id            serial PRIMARY KEY,
        id_company    integer NOT NULL,
        expense_id    integer NOT NULL,
        old_method    varchar(30),
        new_method    varchar(30) NOT NULL,
        reason        text NOT NULL,
        expense_date  date NOT NULL,
        corrected_by  text NOT NULL,
        created_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT hotel_emc_new_method_chk CHECK (new_method IN ('Efectivo', 'Transferencia', 'Tarjeta Corp')),
        CONSTRAINT hotel_emc_changed_chk CHECK (old_method IS DISTINCT FROM new_method),
        CONSTRAINT hotel_emc_reason_chk CHECK (length(btrim(reason)) >= 5),
        CONSTRAINT hotel_emc_company_fkey FOREIGN KEY (id_company) REFERENCES public.companys (id_company) ON DELETE RESTRICT,
        CONSTRAINT hotel_emc_expense_same_company_fkey FOREIGN KEY (expense_id, id_company) REFERENCES public.hotel_expenses (id, id_company) ON DELETE RESTRICT
    );
    -- old_method may be NULL only for a legacy expense that never had a method; it is computed by the database, never sent by the client.
    CREATE INDEX idx_hotel_emc_company_expense ON public.hotel_expense_method_corrections (id_company, expense_id, id DESC);

    -- The column is created_at (not corrected_at): the v5 gateway sorts getall by created_at by default.
    -- Fires BEFORE the period guard (trigger names fire alphabetically: corr_before < period_guard), so expense_date is set when the guard reads it.
    -- A column list is not enough to secure this: the client only sends expense_id, new_method and reason; everything else is overwritten here.
    CREATE FUNCTION public.hotel_h016_correction_before() RETURNS trigger LANGUAGE plpgsql AS $f$
    DECLARE
        v_email text := nullif(btrim(coalesce(current_setting('hotel.actor_email', true), '')), '');
        v_role  text := nullif(btrim(coalesce(current_setting('hotel.actor_role', true), '')), '');
        v_comp  text := nullif(btrim(coalesce(current_setting('hotel.actor_company', true), '')), '');
        v_exp   record;
        v_eff   text;
    BEGIN
        IF v_email IS NULL OR v_role IS NULL OR v_comp IS NULL THEN RAISE EXCEPTION 'EXPENSE_METHOD_ACTOR_REQUIRED: a correction needs a verified actor' USING ERRCODE = '42501'; END IF;
        IF v_role <> 'ADMIN' THEN RAISE EXCEPTION 'EXPENSE_METHOD_ADMIN_ONLY: only the ADMIN role can correct an expense payment method' USING ERRCODE = '42501'; END IF;
        IF v_comp <> NEW.id_company::text THEN RAISE EXCEPTION 'EXPENSE_METHOD_COMPANY_MISMATCH: the acting company differs from the row company' USING ERRCODE = '42501'; END IF;
        IF NEW.new_method IS NULL OR NEW.new_method NOT IN ('Efectivo', 'Transferencia', 'Tarjeta Corp') THEN
            RAISE EXCEPTION 'EXPENSE_METHOD_INVALID: the new method must be Efectivo, Transferencia or Tarjeta Corp' USING ERRCODE = '22023';
        END IF;
        IF length(btrim(coalesce(NEW.reason, ''))) < 5 THEN RAISE EXCEPTION 'EXPENSE_METHOD_REASON_REQUIRED: the reason needs at least 5 characters' USING ERRCODE = '22023'; END IF;
        PERFORM pg_advisory_xact_lock(hashtext('hotel_h016_correction'), NEW.expense_id);
        SELECT id, id_company, expense_date, payment_method, status INTO v_exp FROM public.hotel_expenses WHERE id = NEW.expense_id AND id_company = NEW.id_company;
        IF NOT FOUND THEN RAISE EXCEPTION 'EXPENSE_METHOD_NOT_FOUND: no such expense in this company' USING ERRCODE = '23503'; END IF;
        IF upper(btrim(coalesce(v_exp.status, ''))) = 'DELETED' THEN RAISE EXCEPTION 'EXPENSE_METHOD_DELETED: a deleted expense can not be corrected' USING ERRCODE = '22023'; END IF;
        IF v_exp.expense_date IS NULL THEN RAISE EXCEPTION 'EXPENSE_METHOD_NO_DATE: an expense without a date can not be corrected' USING ERRCODE = '55000'; END IF;
        SELECT new_method INTO v_eff FROM public.hotel_expense_method_corrections WHERE expense_id = NEW.expense_id AND id_company = NEW.id_company ORDER BY id DESC LIMIT 1;
        IF NOT FOUND THEN v_eff := v_exp.payment_method; END IF;
        IF NEW.new_method IS NOT DISTINCT FROM v_eff THEN RAISE EXCEPTION 'EXPENSE_METHOD_NO_CHANGE: the expense already has the method %', v_eff USING ERRCODE = '22023'; END IF;
        NEW.old_method := v_eff;
        NEW.expense_date := v_exp.expense_date::date;
        NEW.corrected_by := v_email;
        NEW.created_at := now();
        RETURN NEW;
    END $f$;
    CREATE FUNCTION public.hotel_h016_immutable() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
        RAISE EXCEPTION '% is append-only (% blocked)', TG_TABLE_NAME, TG_OP USING ERRCODE = '42501';
    END $f$;
    CREATE TRIGGER trg_hotel_h016_corr_before BEFORE INSERT ON public.hotel_expense_method_corrections FOR EACH ROW EXECUTE FUNCTION public.hotel_h016_correction_before();
    CREATE TRIGGER trg_hotel_h016_period_guard BEFORE INSERT ON public.hotel_expense_method_corrections FOR EACH ROW EXECUTE FUNCTION public.hotel_period_guard('expense_date');
    CREATE TRIGGER trg_hotel_h016_audit AFTER INSERT ON public.hotel_expense_method_corrections FOR EACH ROW EXECUTE FUNCTION public.hotel_audit_row();
    CREATE TRIGGER trg_hotel_h016_immutable BEFORE UPDATE OR DELETE ON public.hotel_expense_method_corrections FOR EACH ROW EXECUTE FUNCTION public.hotel_h016_immutable();
    CREATE TRIGGER trg_hotel_h016_no_truncate BEFORE TRUNCATE ON public.hotel_expense_method_corrections FOR EACH STATEMENT EXECUTE FUNCTION public.hotel_h016_immutable();

    -- The guard on the expense itself. Fires for a direct UPDATE and for the DO UPDATE branch of the gateway upsert, whatever the role.
    CREATE FUNCTION public.hotel_h016_expense_method_guard() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
        IF NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
            RAISE EXCEPTION 'EXPENSE_METHOD_USE_CORRECTION: the payment method of an expense is changed only with a correction that has a reason' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END $f$;
    CREATE TRIGGER trg_hotel_h016_method_guard BEFORE UPDATE ON public.hotel_expenses FOR EACH ROW EXECUTE FUNCTION public.hotel_h016_expense_method_guard();

    -- Deleted expenses (status DELETED) are left out, as the gateway default filter and the ledger (APPROVED only) already do.
    CREATE VIEW public.vw_expenses_effective WITH (security_invoker = true) AS
    SELECT e.id, e.id_company, e.expense_date, e.amount, e.status, e.payment_method AS original_method,
           CASE WHEN c.id IS NULL THEN e.payment_method ELSE c.new_method END AS effective_method, coalesce(c.n, 0) AS corrections
      FROM public.hotel_expenses e
      LEFT JOIN LATERAL (SELECT x.id, x.new_method, count(*) OVER () AS n FROM public.hotel_expense_method_corrections x
                          WHERE x.expense_id = e.id AND x.id_company = e.id_company ORDER BY x.id DESC LIMIT 1) c ON true
     WHERE upper(btrim(coalesce(e.status, ''))) <> 'DELETED';

    -- Gateway model: the client sends ONLY expense_id, new_method and reason (id_company comes from the token). No UPDATE and no DELETE. INSERT is ADMIN only; SELECT is ADMIN and
    -- EDITOR (like hotel_expenses) so every screen that reads expenses shows the SAME effective method (the daily report and the ledger). The audit log stays ADMIN only.
    INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, allowed_ops, hooks, allowed_roles_select, allowed_roles_insert,
                                    allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant, schema_json)
    VALUES
    ('hotel_expense_method_corrections', 'hotel_expense_method_corrections', 'id',
     '["id_company", "expense_id", "new_method", "reason"]'::jsonb, ARRAY['SELECT', 'INSERT', 'GETALL', 'GETONE'], '{"pre": [], "post": []}'::jsonb, 'ADMIN,EDITOR', 'ADMIN', 'ADMIN', 'ADMIN', '[]'::jsonb, false, true,
     '{"expense_id": {"type": "number", "label": "Gasto", "required": true}, "new_method": {"type": "text", "label": "Metodo nuevo", "required": true}, "reason": {"type": "text", "label": "Motivo", "required": true}}'::jsonb);

    -- verify
    SELECT count(*) INTO n FROM public.crud_models WHERE model_name = 'hotel_expense_method_corrections' AND NOT (allowed_ops && ARRAY['UPDATE', 'DELETE']) AND allowed_roles_select = 'ADMIN,EDITOR' AND allowed_roles_insert = 'ADMIN';
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the model must exist, readable by ADMIN and EDITOR, writable by ADMIN only and without UPDATE and DELETE (found %). Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h016_%';
    IF n <> 6 THEN RAISE EXCEPTION 'ABORT: expected 6 H016 triggers, found %. Nothing was changed.', n; END IF;
    fp1 := pg_temp.h016_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: existing expenses or other crud_models rows changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H016: objects created; the fingerprint of the existing rows is unchanged.';
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h016.noop', true), '') = 'true' AS h016_noop \gset
\if :h016_noop
ROLLBACK;
\echo 'H016: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H016 COMMITTED - verify with H016_state_check.sql ***'
\elif :rehearse
ROLLBACK;
\echo '*** H016 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H016 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
