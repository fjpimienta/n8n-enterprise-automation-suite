-- 120 ROLLBACK. Nothing is deleted or rewritten: the 111 preview / confirm and the 092 guard function are restored byte for byte (md5 checked), so confirm needs the
-- five arguments again. The nullable column expense_invoice_drafts.previewed_params STAYS (harmless: nothing reads it after the rollback, the 092 guard text compares it
-- like any other column but the 111 preview never writes it; dropping a column is not part of a rollback). Rows are not touched: a draft previewed by 120 keeps its
-- stored arguments, and if 120 is applied again later its confirm only uses them when they still hash to previewed_hash (a preview made by the 111 text in between
-- changes the hash and not the arguments, so such a draft answers preview_required until it is previewed again).
-- Re-applying 120_expense_confirm_stored_params.sql restores the 120 behaviour.
--
-- Usage:   psql -X -v ON_ERROR_STOP=1 -f 120_rollback.sql                -> dry run
--          psql -X -v ON_ERROR_STOP=1 -v apply=true -f 120_rollback.sql  -> commit
-- Then: 120_state_check.sql -v expect=rolled_back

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
BEGIN
    IF to_regprocedure('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)') IS NULL
       OR to_regprocedure('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)') IS NULL
       OR to_regprocedure('public.fn_trg_expense_invoice_drafts_guard()') IS NULL THEN
        RAISE EXCEPTION 'ABORT 120 rollback: 092 / 111 objects not found.';
    END IF;
    IF md5(pg_get_functiondef('public.fn_trg_expense_invoice_drafts_guard()'::regprocedure)) NOT IN ('70ae5e5865813df62f4f89b443022482', 'f0fbdd4f07314cfa3cbb0f1c71b160e7')
       OR md5(pg_get_functiondef('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)'::regprocedure)) NOT IN ('c505de13b69e73acedfcd1d86110e431', '5eec2c914f8f491115a1580dcbde5b79')
       OR md5(pg_get_functiondef('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)'::regprocedure)) NOT IN ('ccb84216872be74eb82dc5704673869f', 'fa33ce750354953dab3b5add115b70ea') THEN
        RAISE EXCEPTION 'ABORT 120 rollback: a live function is neither the 111 / 092 text nor the 120 text. Nothing was changed.';
    END IF;
END $$;

-- The 092 guard function, as in 092_expense_invoice_drafts.sql.
CREATE OR REPLACE FUNCTION public.fn_trg_expense_invoice_drafts_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(OLD) - 'previewed_hash' - 'previewed_at' - 'consumed_at') IS DISTINCT FROM (to_jsonb(NEW) - 'previewed_hash' - 'previewed_at' - 'consumed_at') THEN
            RAISE EXCEPTION 'expense_invoice_drafts: only the preview mark and consumed_at can change.' USING ERRCODE = 'P0095';
        END IF;
        IF OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at THEN
            RAISE EXCEPTION 'expense_invoice_drafts: consumed_at cannot change once set.' USING ERRCODE = 'P0095';
        END IF;
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'expense_invoice_drafts rows are not deletable.' USING ERRCODE = 'P0095';
END $$;

-- The 111 preview and confirm, as in 111_palm_expense_invoices.sql.
CREATE OR REPLACE FUNCTION public.sp_agri_expense_invoice_preview(
    p_tenant_id text, p_user_email text, p_draft_id text, p_category text,
    p_description text DEFAULT NULL, p_expense_date text DEFAULT NULL, p_plantation text DEFAULT NULL, p_lot text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    -- 111 palm expense invoice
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
           SET previewed_hash = public.fn_agri_expense_invoice_params_hash(p_category, p_description, p_expense_date, p_plantation, p_lot), previewed_at = now()
         WHERE id = d.id;
    END IF;
    RETURN r || jsonb_build_object('draft_id', d.id);
END $$;

CREATE OR REPLACE FUNCTION public.sp_agri_expense_invoice_confirm(
    p_tenant_id text, p_user_email text, p_draft_id text, p_category text,
    p_description text DEFAULT NULL, p_expense_date text DEFAULT NULL, p_plantation text DEFAULT NULL, p_lot text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    -- 111 palm expense invoice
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
    IF d.previewed_at IS NULL OR d.previewed_at < now() - interval '15 minutes'
       OR d.previewed_hash IS DISTINCT FROM public.fn_agri_expense_invoice_params_hash(p_category, p_description, p_expense_date, p_plantation, p_lot) THEN
        RETURN jsonb_build_object('status', 'preview_required',
            'message', 'Antes de registrar, muestra la vista previa con esta misma categoria, fecha, descripcion, plantacion y lote y espera el Si del usuario.');
    END IF;
    r := public.sp_agri_expense_invoice_register(p_tenant_id, p_user_email, d.invoice::text, d.original_path, d.sat_status,
                                                 p_category, p_description, p_expense_date, p_plantation, p_lot, 'true');
    IF r ->> 'status' IN ('recorded', 'duplicate') THEN
        UPDATE public.expense_invoice_drafts SET consumed_at = now() WHERE id = d.id;
    END IF;
    RETURN r || jsonb_build_object('draft_id', d.id);
END $$;

COMMENT ON FUNCTION public.sp_agri_expense_invoice_preview(text, text, text, text, text, text, text, text) IS
  '111: agent tool 1 (palm). Preview of a draft voucher; writes only the preview mark.';
COMMENT ON FUNCTION public.sp_agri_expense_invoice_confirm(text, text, text, text, text, text, text, text) IS
  '111: agent tool 2 (palm). Registers after a matching preview (same category, description, date, plantation and lot) in the last 15 minutes.';

DO $$
BEGIN
    IF md5(pg_get_functiondef('public.fn_trg_expense_invoice_drafts_guard()'::regprocedure)) <> '70ae5e5865813df62f4f89b443022482'
       OR md5(pg_get_functiondef('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)'::regprocedure)) <> 'c505de13b69e73acedfcd1d86110e431'
       OR md5(pg_get_functiondef('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)'::regprocedure)) <> 'ccb84216872be74eb82dc5704673869f' THEN
        RAISE EXCEPTION '120 rollback: a restored function does not have the 111 / 092 text (PostgreSQL %)', split_part(version(), ' ', 2);
    END IF;
    RAISE NOTICE '120 rollback: OK';
END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 120 ROLLBACK COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 120 rollback rolled back ***'
\endif
\endif
