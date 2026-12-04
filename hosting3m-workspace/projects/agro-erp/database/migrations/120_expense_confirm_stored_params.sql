-- 120_expense_confirm_stored_params.sql
-- Palm expense invoices: the confirm step registers EXACTLY what the last preview showed. Database layer only (the n8n tool and prompt change ships with it, see 120_RUNBOOK.md).
-- REQUIRES 092 and 111 (expense_invoice_drafts, its guard trigger function, the 111 preview / confirm). Aborts if missing.
--
-- Why: sp_agri_expense_invoice_confirm (111) refuses with preview_required unless md5(category, description, date, plantation, lot) given at confirm equals the hash
-- stored by the last preview. The chat agent previewed with the category only and then called the register tool with extra or different arguments copied from the
-- summary: the hash never matched, and on preview_required it printed text again instead of previewing again, so it looped forever. After 120 the agent can send only
-- the draft id and the database registers exactly the previewed arguments.
--
-- What changes (palm only; the cattle functions of 092 are not touched)
--   expense_invoice_drafts.previewed_params  new nullable jsonb: {category, description, expense_date, plantation, lot}, each text or null, normalised with
--                                            fn_agri_chat_txt exactly like the hash. Written only by the preview, together with previewed_hash / previewed_at.
--   fn_trg_expense_invoice_drafts_guard      the 092 text, but previewed_params may change together with previewed_hash / previewed_at / consumed_at. Every other column
--                                            stays immutable (P0095), consumed_at cannot change once set, rows are never deletable or truncatable (P0095). The triggers
--                                            themselves are not recreated.
--   sp_agri_expense_invoice_preview          same 8-arg signature; when the register dry run answers 'preview' it also stores previewed_params. Any other status writes nothing.
--   sp_agri_expense_invoice_confirm          same 8-arg signature, backward compatible. Same checks in the same order (ctx / role gate ADMIN-OWNER, tenant + user ownership, not_found,
--                                            already_registered, draft_expired), then the preview must exist (previewed_at within 15 minutes, previewed_hash and previewed_params not null,
--                                            and the stored params must hash to previewed_hash). If ALL five arguments are NULL / blank after normalisation the STORED params are the
--                                            effective arguments; if ANY is supplied, its hash must equal previewed_hash (else preview_required, as before) and the supplied ones are used.
--                                            Then sp_agri_expense_invoice_register(..., 'true') and consumed_at, exactly as in 111.
--   Drafts previewed before 120 have NULL previewed_params and answer preview_required until previewed again.
--   Not touched: sp_agri_expense_invoice_register, the 092 cattle functions, the 110 role gate, any fiscal / amount logic, crud_models.
--
-- DRIFT GUARD: each of the three replaced functions is replaced only if its live text is the repository text it replaces (md5 of pg_get_functiondef, constants below;
-- PostgreSQL 15.4 deparsing) or already the 120 text (re-running is idempotent). Otherwise the migration aborts instead of overwriting something unknown.
-- Safety pattern: dry run by default, one transaction, fail closed, lock_timeout 10s, nothing destructive (the column is only added; no rows are touched).
-- Rollback: 120_rollback.sql (restores the 111 preview / confirm and the 092 guard; the nullable column stays, it is harmless). State: 120_state_check.sql.
-- Tests: 120_tests.sql (+ 120_mutation_check.sh).
-- Usage:   psql -X -v ON_ERROR_STOP=1 -f 120_expense_confirm_stored_params.sql                (dry run: ROLLBACK)
--          psql -X -v ON_ERROR_STOP=1 -v apply=true -f 120_expense_confirm_stored_params.sql  (COMMIT)

\if :{?embedded}
\else
\set ON_ERROR_STOP on
\endif
\if :{?apply}
\else
\set apply false
\endif
\if :{?embedded}
\else
BEGIN;
\endif

SET LOCAL lock_timeout = '10s';

DO $$
DECLARE
    v_g text;
    v_p text;
    v_c text;
BEGIN
    IF to_regclass('public.expense_invoice_drafts') IS NULL
       OR to_regprocedure('public.fn_trg_expense_invoice_drafts_guard()') IS NULL THEN
        RAISE EXCEPTION 'ABORT 120: migration 092 must be applied first.';
    END IF;
    IF to_regprocedure('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)') IS NULL
       OR to_regprocedure('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)') IS NULL
       OR to_regprocedure('public.sp_agri_expense_invoice_register(text,text,text,text,text,text,text,text,text,text,text)') IS NULL
       OR to_regprocedure('public.fn_agri_expense_invoice_params_hash(text,text,text,text,text)') IS NULL
       OR to_regprocedure('public.fn_agri_chat_txt(text)') IS NULL THEN
        RAISE EXCEPTION 'ABORT 120: migration 111 must be applied first.';
    END IF;
    v_g := md5(pg_get_functiondef('public.fn_trg_expense_invoice_drafts_guard()'::regprocedure));
    v_p := md5(pg_get_functiondef('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)'::regprocedure));
    v_c := md5(pg_get_functiondef('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)'::regprocedure));
    IF v_g NOT IN ('70ae5e5865813df62f4f89b443022482', 'f0fbdd4f07314cfa3cbb0f1c71b160e7') THEN
        RAISE EXCEPTION 'ABORT 120 (drift): fn_trg_expense_invoice_drafts_guard is not the repository 092 text nor the 120 text (md5 %). Nothing was changed.', v_g;
    END IF;
    IF v_p NOT IN ('c505de13b69e73acedfcd1d86110e431', '5eec2c914f8f491115a1580dcbde5b79') THEN
        RAISE EXCEPTION 'ABORT 120 (drift): sp_agri_expense_invoice_preview is not the repository 111 text nor the 120 text (md5 %). Nothing was changed.', v_p;
    END IF;
    IF v_c NOT IN ('ccb84216872be74eb82dc5704673869f', 'fa33ce750354953dab3b5add115b70ea') THEN
        RAISE EXCEPTION 'ABORT 120 (drift): sp_agri_expense_invoice_confirm is not the repository 111 text nor the 120 text (md5 %). Nothing was changed.', v_c;
    END IF;
END $$;

-- 1) Column (nullable, no default: a metadata-only change) ----------------------------------------------------------------

ALTER TABLE public.expense_invoice_drafts ADD COLUMN IF NOT EXISTS previewed_params jsonb;
COMMENT ON COLUMN public.expense_invoice_drafts.previewed_params IS
  '120: the arguments of the last palm preview {category, description, expense_date, plantation, lot} (text or null, normalised with fn_agri_chat_txt). Written only by sp_agri_expense_invoice_preview with previewed_hash; the palm confirm registers these when called without arguments. NULL for drafts previewed before 120 and for cattle drafts.';

-- 2) Guard function (the 092 text; previewed_params may change with the preview mark) ----------------------------------------

CREATE OR REPLACE FUNCTION public.fn_trg_expense_invoice_drafts_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(OLD) - 'previewed_hash' - 'previewed_at' - 'previewed_params' - 'consumed_at') IS DISTINCT FROM (to_jsonb(NEW) - 'previewed_hash' - 'previewed_at' - 'previewed_params' - 'consumed_at') THEN
            RAISE EXCEPTION 'expense_invoice_drafts: only the preview mark and consumed_at can change.' USING ERRCODE = 'P0095';
        END IF;
        IF OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at THEN
            RAISE EXCEPTION 'expense_invoice_drafts: consumed_at cannot change once set.' USING ERRCODE = 'P0095';
        END IF;
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'expense_invoice_drafts rows are not deletable.' USING ERRCODE = 'P0095';
END $$;

-- 3) Preview: also stores the arguments it validated ------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sp_agri_expense_invoice_preview(
    p_tenant_id text, p_user_email text, p_draft_id text, p_category text,
    p_description text DEFAULT NULL, p_expense_date text DEFAULT NULL, p_plantation text DEFAULT NULL, p_lot text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    -- 111 palm expense invoice (120: also stores previewed_params)
    v_ctx jsonb := public.fn_agri_chat_ctx(p_tenant_id, p_user_email, ARRAY['ADMIN', 'OWNER'], 'Tu rol en la empresa no permite registrar facturas como gasto.');
    v_co  integer;
    d     public.expense_invoice_drafts;
    r     jsonb;
BEGIN
    IF NOT (v_ctx ->> 'ok')::boolean THEN RETURN v_ctx -> 'result'; END IF;
    v_co := (v_ctx ->> 'tenant')::integer;
    BEGIN
        SELECT * INTO d FROM public.expense_invoice_drafts
         WHERE id = p_draft_id::uuid AND id_company = v_co AND user_email = (v_ctx ->> 'actor') FOR UPDATE;
    EXCEPTION WHEN invalid_text_representation THEN
        RETURN jsonb_build_object('status', 'not_found', 'message', 'No encontre ese borrador de factura.');
    END;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found', 'message', 'No encontre ese borrador de factura.'); END IF;
    IF d.consumed_at IS NOT NULL THEN RETURN jsonb_build_object('status', 'already_registered', 'message', 'Esta factura ya se proceso.'); END IF;
    IF d.expires_at < now() THEN RETURN jsonb_build_object('status', 'draft_expired', 'message', 'El borrador expiro; vuelve a enviar el archivo.'); END IF;
    r := public.sp_agri_expense_invoice_register(p_tenant_id, p_user_email, d.invoice::text, d.original_path, d.sat_status,
                                                 p_category, p_description, p_expense_date, p_plantation, p_lot, 'false');
    IF r ->> 'status' = 'preview' THEN
        UPDATE public.expense_invoice_drafts
           SET previewed_hash = public.fn_agri_expense_invoice_params_hash(p_category, p_description, p_expense_date, p_plantation, p_lot),
               previewed_params = jsonb_build_object('category', public.fn_agri_chat_txt(p_category), 'description', public.fn_agri_chat_txt(p_description),
                                                     'expense_date', public.fn_agri_chat_txt(p_expense_date), 'plantation', public.fn_agri_chat_txt(p_plantation),
                                                     'lot', public.fn_agri_chat_txt(p_lot)),
               previewed_at = now()
         WHERE id = d.id;
    END IF;
    RETURN r || jsonb_build_object('draft_id', d.id);
END $$;

-- 4) Confirm: registers the stored preview arguments when called without arguments --------------------------------------------

CREATE OR REPLACE FUNCTION public.sp_agri_expense_invoice_confirm(
    p_tenant_id text, p_user_email text, p_draft_id text, p_category text,
    p_description text DEFAULT NULL, p_expense_date text DEFAULT NULL, p_plantation text DEFAULT NULL, p_lot text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    -- 111 palm expense invoice (120: stored preview arguments)
    v_ctx   jsonb := public.fn_agri_chat_ctx(p_tenant_id, p_user_email, ARRAY['ADMIN', 'OWNER'], 'Tu rol en la empresa no permite registrar facturas como gasto.');
    v_co    integer;
    d       public.expense_invoice_drafts;
    r       jsonb;
    v_cat   text;
    v_desc  text;
    v_date  text;
    v_plant text;
    v_lot   text;
BEGIN
    IF NOT (v_ctx ->> 'ok')::boolean THEN RETURN v_ctx -> 'result'; END IF;
    v_co := (v_ctx ->> 'tenant')::integer;
    BEGIN
        SELECT * INTO d FROM public.expense_invoice_drafts
         WHERE id = p_draft_id::uuid AND id_company = v_co AND user_email = (v_ctx ->> 'actor') FOR UPDATE;
    EXCEPTION WHEN invalid_text_representation THEN
        RETURN jsonb_build_object('status', 'not_found', 'message', 'No encontre ese borrador de factura.');
    END;
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found', 'message', 'No encontre ese borrador de factura.'); END IF;
    IF d.consumed_at IS NOT NULL THEN RETURN jsonb_build_object('status', 'already_registered', 'message', 'Esta factura ya se proceso.'); END IF;
    IF d.expires_at < now() THEN RETURN jsonb_build_object('status', 'draft_expired', 'message', 'El borrador expiro; vuelve a enviar el archivo.'); END IF;
    -- The preview must exist, be recent, and be internally consistent (the stored arguments are the ones the stored hash was made from).
    IF d.previewed_at IS NULL OR d.previewed_at < now() - interval '15 minutes'
       OR d.previewed_hash IS NULL OR d.previewed_params IS NULL
       OR d.previewed_hash IS DISTINCT FROM public.fn_agri_expense_invoice_params_hash(
              d.previewed_params ->> 'category', d.previewed_params ->> 'description', d.previewed_params ->> 'expense_date',
              d.previewed_params ->> 'plantation', d.previewed_params ->> 'lot') THEN
        RETURN jsonb_build_object('status', 'preview_required',
            'message', 'Antes de registrar, muestra la vista previa con esta misma categoria, fecha, descripcion, plantacion y lote y espera el Si del usuario.');
    END IF;
    IF public.fn_agri_chat_txt(p_category) IS NULL AND public.fn_agri_chat_txt(p_description) IS NULL AND public.fn_agri_chat_txt(p_expense_date) IS NULL
       AND public.fn_agri_chat_txt(p_plantation) IS NULL AND public.fn_agri_chat_txt(p_lot) IS NULL THEN
        -- No argument at all: register exactly what the last preview showed.
        v_cat := d.previewed_params ->> 'category';
        v_desc := d.previewed_params ->> 'description';
        v_date := d.previewed_params ->> 'expense_date';
        v_plant := d.previewed_params ->> 'plantation';
        v_lot := d.previewed_params ->> 'lot';
    ELSE
        -- Any argument supplied: it must be the previewed one (same hash as 111).
        IF d.previewed_hash IS DISTINCT FROM public.fn_agri_expense_invoice_params_hash(p_category, p_description, p_expense_date, p_plantation, p_lot) THEN
            RETURN jsonb_build_object('status', 'preview_required',
                'message', 'Antes de registrar, muestra la vista previa con esta misma categoria, fecha, descripcion, plantacion y lote y espera el Si del usuario.');
        END IF;
        v_cat := p_category;
        v_desc := p_description;
        v_date := p_expense_date;
        v_plant := p_plantation;
        v_lot := p_lot;
    END IF;
    r := public.sp_agri_expense_invoice_register(p_tenant_id, p_user_email, d.invoice::text, d.original_path, d.sat_status,
                                                 v_cat, v_desc, v_date, v_plant, v_lot, 'true');
    IF r ->> 'status' IN ('recorded', 'duplicate') THEN
        UPDATE public.expense_invoice_drafts SET consumed_at = now() WHERE id = d.id;
    END IF;
    RETURN r || jsonb_build_object('draft_id', d.id);
END $$;

COMMENT ON FUNCTION public.sp_agri_expense_invoice_preview(text, text, text, text, text, text, text, text) IS
  '111/120: agent tool 1 (palm). Preview of a draft voucher; writes only the preview mark (hash, arguments, time).';
COMMENT ON FUNCTION public.sp_agri_expense_invoice_confirm(text, text, text, text, text, text, text, text) IS
  '111/120: agent tool 2 (palm). With no arguments registers exactly the arguments of the last preview (15 minutes); with arguments they must hash like the preview.';

-- 5) Post-checks -----------------------------------------------------------------------------------------------------------

DO $$
BEGIN
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
         AND proname IN ('sp_agri_expense_invoice_preview', 'sp_agri_expense_invoice_confirm', 'fn_trg_expense_invoice_drafts_guard')) <> 3 THEN
        RAISE EXCEPTION '120: each replaced function must have exactly one signature';
    END IF;
    IF md5(pg_get_functiondef('public.fn_trg_expense_invoice_drafts_guard()'::regprocedure)) <> 'f0fbdd4f07314cfa3cbb0f1c71b160e7'
       OR md5(pg_get_functiondef('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)'::regprocedure)) <> '5eec2c914f8f491115a1580dcbde5b79'
       OR md5(pg_get_functiondef('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)'::regprocedure)) <> 'fa33ce750354953dab3b5add115b70ea' THEN
        RAISE EXCEPTION '120: a replaced function does not have the expected text (PostgreSQL %)', split_part(version(), ' ', 2);
    END IF;
    IF (SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'expense_invoice_drafts' AND column_name = 'previewed_params') IS DISTINCT FROM 'jsonb' THEN
        RAISE EXCEPTION '120: previewed_params is missing';
    END IF;
    IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.expense_invoice_drafts'::regclass AND tgname IN ('trg_eid_guard_row', 'trg_eid_guard_trunc') AND tgenabled = 'O') <> 2 THEN
        RAISE EXCEPTION '120: the guard triggers are not both enabled';
    END IF;
    RAISE NOTICE '120: OK';
END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 120 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 120 rolled back ***'
\endif
\endif
