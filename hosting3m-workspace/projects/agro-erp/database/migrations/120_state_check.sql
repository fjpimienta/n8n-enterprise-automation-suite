-- 120_state_check.sql: READ-ONLY (BEGIN READ ONLY ... ROLLBACK). Prints fingerprints and attributes; never an RFC value and no table content (only counts).
-- psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 120_state_check.sql
--   before       : 092 guard text, 111 preview / confirm text, no previewed_params column
--   applied      : 120 guard text, 120 preview / confirm text, previewed_params column present
--   rolled_back  : 092 guard text, 111 preview / confirm text, the (harmless, nullable) previewed_params column still present
-- The FINGERPRINTS block must be identical in "before", "applied" and "rolled_back" (save the three outputs and diff that block). The md5 depends on the PostgreSQL
-- major version that deparses the function (constants below: 15.4).
\set ON_ERROR_STOP on
\if :{?embedded}
\else
BEGIN READ ONLY;
\endif
SELECT set_config('t120.expect', :'expect', false) AS expect;

\echo === ENVIRONMENT
SELECT current_database() AS database, split_part(version(), ' ', 2) AS postgres_version, now() AT TIME ZONE 'America/Mexico_City' AS checked_at_cdmx;

\echo === FINGERPRINTS (identical at every step)
SELECT 'crud_models' AS fingerprint, md5(string_agg(row_to_json(c)::text, '|' ORDER BY c.model_name)) AS md5 FROM crud_models c
UNION ALL SELECT 'draft_columns_except_previewed_params', md5(string_agg(column_name || ':' || data_type || ':' || is_nullable, '|' ORDER BY column_name))
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'expense_invoice_drafts' AND column_name <> 'previewed_params'
UNION ALL SELECT 'draft_constraints', md5(string_agg(conname || ':' || pg_get_constraintdef(oid), '|' ORDER BY conname)) FROM pg_constraint WHERE conrelid = 'public.expense_invoice_drafts'::regclass
UNION ALL SELECT 'draft_triggers', md5(string_agg(tgname || ':' || tgenabled::text || ':' || pg_get_triggerdef(oid), '|' ORDER BY tgname))
  FROM pg_trigger WHERE tgrelid = 'public.expense_invoice_drafts'::regclass AND NOT tgisinternal
UNION ALL SELECT s.name, md5(pg_get_functiondef(to_regprocedure(s.sig)))
  FROM (VALUES ('sp_agri_expense_invoice_register', 'public.sp_agri_expense_invoice_register(text,text,text,text,text,text,text,text,text,text,text)'),
               ('sp_agri_expense_invoice_draft_create', 'public.sp_agri_expense_invoice_draft_create(text,text,text,text,text,text)'),
               ('fn_agri_expense_invoice_params_hash', 'public.fn_agri_expense_invoice_params_hash(text,text,text,text,text)'),
               ('fn_agri_chat_txt', 'public.fn_agri_chat_txt(text)'),
               ('fn_agri_chat_ctx', 'public.fn_agri_chat_ctx(text,text,text[],text)'),
               ('sp_expense_invoice_preview_cattle', 'public.sp_expense_invoice_preview(text,text,text,text,text,text)'),
               ('sp_expense_invoice_confirm_cattle', 'public.sp_expense_invoice_confirm(text,text,text,text,text,text)')) AS s(name, sig)
  WHERE to_regprocedure(s.sig) IS NOT NULL;

\echo === 120 OBJECTS (information)
SELECT md5(pg_get_functiondef('public.fn_trg_expense_invoice_drafts_guard()'::regprocedure)) AS guard_md5,
       md5(pg_get_functiondef('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)'::regprocedure)) AS preview_md5,
       md5(pg_get_functiondef('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)'::regprocedure)) AS confirm_md5,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'expense_invoice_drafts' AND column_name = 'previewed_params') AS has_previewed_params,
       (SELECT count(*) FROM public.expense_invoice_drafts) AS draft_rows_info;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'expense_invoice_drafts' AND column_name = 'previewed_params') THEN
        RAISE NOTICE 'drafts with previewed_params: %', (SELECT count(*) FROM public.expense_invoice_drafts WHERE to_jsonb(expense_invoice_drafts) -> 'previewed_params' <> 'null'::jsonb);
    END IF;
END $$;

\echo === PRIVILEGES AND ATTRIBUTES (information: save it in "before" and compare it with "applied"; the rows must not change)
SELECT p.oid::regprocedure AS routine, pg_get_userbyid(p.proowner) AS owner, coalesce(p.proacl::text, '-') AS acl, p.prosecdef AS security_definer,
       coalesce(p.proconfig::text, '-') AS config, p.provolatile AS volatility,
       has_function_privilege('public', p.oid, 'EXECUTE') AS public_can_execute,
       CASE WHEN to_regrole('n8n_user') IS NULL THEN NULL ELSE has_function_privilege('n8n_user', p.oid, 'EXECUTE') END AS n8n_user_can_execute
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.proname IN ('sp_agri_expense_invoice_preview', 'sp_agri_expense_invoice_confirm', 'fn_trg_expense_invoice_drafts_guard')
 ORDER BY 1::text;

\echo === ASSERTIONS
DO $$
DECLARE
    e         text := current_setting('t120.expect');
    c_g_old   constant text := '70ae5e5865813df62f4f89b443022482';
    c_p_old   constant text := 'c505de13b69e73acedfcd1d86110e431';
    c_c_old   constant text := 'ccb84216872be74eb82dc5704673869f';
    c_g_new   constant text := 'f0fbdd4f07314cfa3cbb0f1c71b160e7';
    c_p_new   constant text := '5eec2c914f8f491115a1580dcbde5b79';
    c_c_new   constant text := 'fa33ce750354953dab3b5add115b70ea';
    v_g       text;
    v_p       text;
    v_c       text;
    v_col     boolean;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back (got %)', e; END IF;
    IF to_regclass('public.expense_invoice_drafts') IS NULL
       OR to_regprocedure('public.fn_trg_expense_invoice_drafts_guard()') IS NULL
       OR to_regprocedure('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)') IS NULL
       OR to_regprocedure('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)') IS NULL THEN
        RAISE EXCEPTION 'FAIL: migrations 092 and 111 are missing - 120 needs them in every state';
    END IF;
    v_g := md5(pg_get_functiondef('public.fn_trg_expense_invoice_drafts_guard()'::regprocedure));
    v_p := md5(pg_get_functiondef('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)'::regprocedure));
    v_c := md5(pg_get_functiondef('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)'::regprocedure));
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'expense_invoice_drafts' AND column_name = 'previewed_params') INTO v_col;
    IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.expense_invoice_drafts'::regclass AND tgname IN ('trg_eid_guard_row', 'trg_eid_guard_trunc') AND tgenabled = 'O') <> 2 THEN
        RAISE EXCEPTION 'FAIL: the two guard triggers are not both enabled';
    END IF;
    IF e = 'applied' THEN
        IF v_g <> c_g_new THEN RAISE EXCEPTION 'FAIL: the guard function is not the 120 text (md5 %)', v_g; END IF;
        IF v_p <> c_p_new THEN RAISE EXCEPTION 'FAIL: the preview is not the 120 text (md5 %)', v_p; END IF;
        IF v_c <> c_c_new THEN RAISE EXCEPTION 'FAIL: the confirm is not the 120 text (md5 %)', v_c; END IF;
        IF NOT v_col THEN RAISE EXCEPTION 'FAIL: previewed_params is missing'; END IF;
    ELSE
        IF v_g <> c_g_old THEN RAISE EXCEPTION 'FAIL: the guard function is not the 092 text (md5 %)', v_g; END IF;
        IF v_p <> c_p_old THEN RAISE EXCEPTION 'FAIL: the preview is not the 111 text (md5 %)', v_p; END IF;
        IF v_c <> c_c_old THEN RAISE EXCEPTION 'FAIL: the confirm is not the 111 text (md5 %)', v_c; END IF;
        IF e = 'before' AND v_col THEN RAISE EXCEPTION 'FAIL: previewed_params exists but 120 was never applied here (use expect=rolled_back after a rollback)'; END IF;
        IF e = 'rolled_back' AND NOT v_col THEN RAISE EXCEPTION 'FAIL: previewed_params is missing after a rollback (it should stay)'; END IF;
    END IF;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
\if :{?embedded}
\else
ROLLBACK;
\endif
