-- 117_state_check.sql: READ-ONLY (BEGIN READ ONLY ... ROLLBACK).
-- psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 117_state_check.sql
--
-- * 117 replaces sp_agri_register_sale (PUE or PPD, the real method is stored) and relaxes the table CHECK ck_agri_sale_invoices_method. Nothing else changes:
--   the FINGERPRINT block below must be identical in "before", "applied" and "rolled_back" (save the three outputs and diff that block).
-- * before / rolled_back: the 112 procedure text, the CHECK is PUE only and no PPD sale exists.
--   applied: the 117 procedure text and the CHECK accepts PUE and PPD (PPD sales may exist).
-- * Older fingerprints that cover the procedure (112_state_check.sql register_sale_md5) change on purpose across 117: compare them only within the same side of 117.
\set ON_ERROR_STOP on
\if :{?embedded}
\else
BEGIN READ ONLY;
\endif
SELECT set_config('t117.expect', :'expect', false) AS expect;

\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;

\echo === FINGERPRINTS (identical at every step)
SELECT 'crud_models' AS fingerprint, md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name)) AS md5 FROM crud_models c
UNION ALL SELECT 'sale_columns', md5(string_agg(column_name || ':' || data_type, '|' ORDER BY ordinal_position))
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'agri_sale_invoices'
UNION ALL SELECT 'sale_audit_columns', md5(string_agg(column_name || ':' || data_type, '|' ORDER BY ordinal_position))
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'agri_sale_audit'
UNION ALL SELECT 'other_sale_constraints', md5(string_agg(conname || ':' || pg_get_constraintdef(oid), '|' ORDER BY conname))
  FROM pg_constraint WHERE conrelid = 'public.agri_sale_invoices'::regclass AND conname <> 'ck_agri_sale_invoices_method'
UNION ALL SELECT 'sp_agri_void_sale', md5(pg_get_functiondef('public.sp_agri_void_sale(integer,text,uuid,text)'::regprocedure))
UNION ALL SELECT 'sp_agri_sales_balance', md5(pg_get_functiondef('public.sp_agri_sales_balance(integer,date,date,character varying,uuid,uuid,character varying)'::regprocedure))
UNION ALL SELECT 'fn_trg_agri_sale_invoices_guard', md5(pg_get_functiondef('public.fn_trg_agri_sale_invoices_guard()'::regprocedure))
UNION ALL SELECT 'fn_trg_agri_sale_invoices_detail_guard', md5(pg_get_functiondef('public.fn_trg_agri_sale_invoices_detail_guard()'::regprocedure))
UNION ALL SELECT 'vw_agri_sale_summary', md5(pg_get_viewdef('public.vw_agri_sale_summary'::regclass))
UNION ALL SELECT 'vw_agri_sale_list', md5(pg_get_viewdef('public.vw_agri_sale_list'::regclass))
UNION ALL SELECT 'vw_agri_sale_ui_list', md5(pg_get_viewdef('public.vw_agri_sale_ui_list'::regclass))
UNION ALL SELECT 'sale_triggers', count(*)::text FROM pg_trigger
 WHERE tgrelid IN ('public.agri_sale_invoices'::regclass, 'public.agri_sale_audit'::regclass, 'public.company_flags'::regclass, 'public.company_issuer_rfcs'::regclass)
   AND NOT tgisinternal AND tgenabled = 'O'
UNION ALL SELECT 'company_issuer_rfcs_rows', md5(coalesce(string_agg(concat_ws('|', id_company::text, rfc, is_active::text), '#' ORDER BY id_company, rfc), '')) FROM public.company_issuer_rfcs;

\echo === 117 OBJECTS (information)
SELECT md5(pg_get_functiondef('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure)) AS register_sale_md5,
       (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conname = 'ck_agri_sale_invoices_method' AND c.conrelid = 'public.agri_sale_invoices'::regclass) AS method_check,
       (SELECT count(*) FROM public.agri_sale_invoices) AS sale_rows_info,
       (SELECT count(*) FROM public.agri_sale_invoices WHERE payment_method = 'PUE') AS pue_rows_info,
       (SELECT count(*) FROM public.agri_sale_invoices WHERE payment_method = 'PPD') AS ppd_rows_info;

\echo === PRIVILEGES AND ATTRIBUTES (information: save it in "before" and compare it with "applied"; the rows must not change)
SELECT p.oid::regprocedure AS routine, pg_get_userbyid(p.proowner) AS owner, coalesce(p.proacl::text, '-') AS acl, p.prosecdef AS security_definer,
       coalesce(p.proconfig::text, '-') AS config, p.provolatile AS volatility,
       has_function_privilege('public', p.oid, 'EXECUTE') AS public_can_execute,
       CASE WHEN to_regrole('n8n_user') IS NULL THEN NULL ELSE has_function_privilege('n8n_user', p.oid, 'EXECUTE') END AS n8n_user_can_execute
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.proname IN ('sp_agri_register_sale', 'sp_agri_void_sale', 'sp_agri_sales_balance')
 ORDER BY 1::text;

\echo === ASSERTIONS
DO $$
DECLARE
    e        text := current_setting('t117.expect');
    c_sp112  constant text := '83a5d0a7bad97dcfe1372aa4db961d49';
    c_sp117  constant text := 'a811a12aa939591a1f65336e6991c4d2';
    c_ck_old constant text := 'CHECK ((payment_method = ''PUE''::text))';
    c_ck_new constant text := 'CHECK ((payment_method = ANY (ARRAY[''PUE''::text, ''PPD''::text])))';
    v_sp     text;
    v_def    text;
    v_ck     text;
    v_ppd    bigint;
    v_other  bigint;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back (got %)', e; END IF;
    IF to_regclass('public.agri_sale_invoices') IS NULL
       OR to_regprocedure('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)') IS NULL
       OR to_regprocedure('public.fn_trg_agri_sale_invoices_detail_guard()') IS NULL THEN
        RAISE EXCEPTION 'FAIL: migrations 104, 105 and 112 are missing - 117 needs them in every state';
    END IF;
    v_def := pg_get_functiondef('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure);
    v_sp := md5(v_def);
    SELECT pg_get_constraintdef(c.oid) INTO v_ck FROM pg_constraint c WHERE c.conname = 'ck_agri_sale_invoices_method' AND c.conrelid = 'public.agri_sale_invoices'::regclass;
    SELECT count(*) INTO v_ppd FROM public.agri_sale_invoices WHERE payment_method = 'PPD';
    SELECT count(*) INTO v_other FROM public.agri_sale_invoices WHERE payment_method IS DISTINCT FROM 'PUE' AND payment_method IS DISTINCT FROM 'PPD';
    IF v_other <> 0 THEN RAISE EXCEPTION 'FAIL: % sale row(s) with a payment method that is neither PUE nor PPD', v_other; END IF;
    IF v_def LIKE '%disabled%' THEN RAISE EXCEPTION 'FAIL: the procedure carries the word used by the 104 rollback stub'; END IF;
    IF (SELECT count(DISTINCT (p.proowner, coalesce(p.proacl::text, '-'), p.prosecdef, coalesce(p.proconfig::text, '-'), p.prolang, p.provolatile))
          FROM pg_proc p WHERE p.oid IN ('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure, 'public.sp_agri_void_sale(integer,text,uuid,text)'::regprocedure)) <> 1 THEN
        RAISE EXCEPTION 'FAIL: sp_agri_register_sale does not have the owner / ACL / attributes of sp_agri_void_sale';
    END IF;

    IF e = 'applied' THEN
        IF v_sp <> c_sp117 THEN RAISE EXCEPTION 'FAIL: sp_agri_register_sale is not the 117 text (md5 %)', v_sp; END IF;
        IF v_ck IS DISTINCT FROM c_ck_new THEN RAISE EXCEPTION 'FAIL: the method CHECK does not accept PUE and PPD (%)', coalesce(v_ck, '(missing)'); END IF;
    ELSE
        IF v_sp <> c_sp112 THEN RAISE EXCEPTION 'FAIL: sp_agri_register_sale is not the 112 text (md5 %)', v_sp; END IF;
        IF v_ck IS DISTINCT FROM c_ck_old THEN RAISE EXCEPTION 'FAIL: the method CHECK is not PUE only (%)', coalesce(v_ck, '(missing)'); END IF;
        IF v_ppd <> 0 THEN RAISE EXCEPTION 'FAIL: % PPD sale(s) exist while the PUE-only rule is in force', v_ppd; END IF;
    END IF;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
\if :{?embedded}
\else
ROLLBACK;
\endif
