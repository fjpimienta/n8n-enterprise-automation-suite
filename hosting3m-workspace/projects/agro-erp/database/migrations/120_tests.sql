-- 120_tests.sql: LOCAL / throwaway database ONLY (the name must contain "test" or "rehearsal"). One transaction, always rolled back.
-- psql -X -v ON_ERROR_STOP=1 -f 120_tests.sql     (run from this directory: it includes 109_*, 111_*, 120_* files)
-- Optional: -v mutation=M1..M15 breaks one protection of the 120 functions inside the transaction; the run must then FAIL (see 120_mutation_check.sh).
-- Needs 080, 081, 083, 091, 092, 104, 109, 110 and 111 applied. It includes 111 and then 120 itself (embedded), so it runs the same before and after 120 is applied.
-- The drift / rollback / re-apply section (D, T) is skipped under a mutation.
-- EXPECTED NOISE: the drift tests (D1, D3) run the migration on purpose over an edited function; psql prints the "ABORT 120 (drift)" errors and
-- "current transaction is aborted" lines for those two included runs. That is the passing result; the run ends with the assertions line and exit code 0.
-- Synthetic data only: fake companies, RFCs, e-mails, names and UUIDs generated here.
\set ON_ERROR_STOP on
SELECT current_database() ~ '(test|rehearsal)' AS scratch_ok \gset
\if :scratch_ok
\else
\echo 'ABORT: run this only against a throwaway database (name must contain test or rehearsal).'
\quit
\endif
\if :{?mutation}
\else
\set mutation none
\endif
BEGIN;
\set embedded true
\ir 111_palm_expense_invoices.sql
\ir 120_expense_confirm_stored_params.sql

CREATE TEMP TABLE ctx (k text PRIMARY KEY, v text) ON COMMIT DROP;
CREATE TEMP TABLE results (n serial, ok boolean, id text) ON COMMIT DROP;
GRANT ALL ON TABLE ctx, results TO PUBLIC;

CREATE FUNCTION pg_temp.c(k text) RETURNS text LANGUAGE sql AS $$ SELECT v FROM ctx WHERE ctx.k = $1 $$;
CREATE FUNCTION pg_temp.ok(p_id text, p_cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL [%]', p_id; END IF;
    INSERT INTO results (ok, id) VALUES (true, p_id);
END $$;
CREATE FUNCTION pg_temp.expect_err(p_id text, p_sql text, p_state text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE = p_state THEN
            INSERT INTO results (ok, id) VALUES (true, p_id);
            RETURN;
        END IF;
        RAISE EXCEPTION 'FAIL [%] expected % got % (%)', p_id, p_state, SQLSTATE, SQLERRM;
    END;
    RAISE EXCEPTION 'FAIL [%] the statement succeeded', p_id;
END $$;

-- Fixtures (synthetic) ---------------------------------------------------------------------------------------
-- The unit catalog is seeded by 081; a throwaway database restored without that seed gets the same rows here (rolled back with everything else).
INSERT INTO public.agri_unit_catalog (unit_code, unit_name, sort_order) VALUES
    ('KG', 'Kilogramos', 10), ('TON', 'Toneladas', 20), ('L', 'Litros', 30), ('PZA', 'Piezas', 40), ('BULTO', 'Bultos', 50),
    ('JORNAL', 'Jornales', 60), ('HA', 'Hectáreas', 70), ('VIAJE', 'Viajes', 80), ('SERVICIO', 'Servicios', 90)
ON CONFLICT (unit_code) DO NOTHING;

-- PA  palm company, 2 plantations (PA1 with lots N-01 and S-01, PA2 with lots N-01 and ONLY-B), own RFCs TPA..PA1 and TPA..PA2, 4 members
-- PT  palm TEST company (company_flags.is_test), one plantation, own RFC TPT..PT1
-- PB  palm company, one plantation, own RFC TPB..PB1 (isolation from PA)
-- L   livestock company with one member
DO $$
DECLARE pa integer; pt integer; pb integer; cl integer; a1 uuid; a2 uuid; t1 uuid; b1 uuid;
BEGIN
    INSERT INTO public.companys (company_name, industry) VALUES ('T120 Palm A', 'Agricultura') RETURNING id_company INTO pa;
    INSERT INTO public.companys (company_name, industry) VALUES ('T120 Palm Test', 'Agricultura') RETURNING id_company INTO pt;
    INSERT INTO public.companys (company_name, industry) VALUES ('T120 Palm B', 'Agricultura') RETURNING id_company INTO pb;
    INSERT INTO public.companys (company_name, industry) VALUES ('T120 Cattle', 'Ganadería') RETURNING id_company INTO cl;
    INSERT INTO ctx VALUES ('pa', pa::text), ('pt', pt::text), ('pb', pb::text), ('l', cl::text);

    PERFORM set_config('app.platform_seed', 'on', true);
    INSERT INTO public.company_flags (id_company, is_test) VALUES (pt, true);
    INSERT INTO public.company_issuer_rfcs (id_company, rfc) VALUES
        (pa, 'TPA010101PA1'), (pa, 'TPA010101PA2'), (pt, 'TPT010101PT1'), (pb, 'TPB010101PB1');
    PERFORM set_config('app.platform_seed', '', true);
    INSERT INTO public.company_tax_ids (id_company, rfc, created_by_email) VALUES (cl, 'TLA010101LA1', 'seed@example.invalid');

    INSERT INTO public.agri_plantations (id_company, plantation_code, plantation_name, total_area_ha, tenure) VALUES (pa, 'TP-A1', 'T120 Alfa', 10, 'PROPIA') RETURNING id INTO a1;
    INSERT INTO public.agri_plantations (id_company, plantation_code, plantation_name, total_area_ha, tenure) VALUES (pa, 'TP-A2', 'T120 Beta', 10, 'PROPIA') RETURNING id INTO a2;
    INSERT INTO public.agri_plantations (id_company, plantation_code, plantation_name, total_area_ha, tenure) VALUES (pt, 'TP-T1', 'T120 Unica', 10, 'PROPIA') RETURNING id INTO t1;
    INSERT INTO public.agri_plantations (id_company, plantation_code, plantation_name, total_area_ha, tenure) VALUES (pb, 'TP-B1', 'T120 Otra', 10, 'PROPIA') RETURNING id INTO b1;
    INSERT INTO ctx VALUES ('a1', a1::text), ('a2', a2::text), ('t1', t1::text), ('b1', b1::text);
    INSERT INTO public.agri_lots (id_company, plantation_id, lot_code, lot_name, area_ha) VALUES
        (pa, a1, 'N-01', 'T120 Lote Norte A', 5), (pa, a1, 'S-01', 'T120 Lote Sur', 5),
        (pa, a2, 'N-01', 'T120 Lote Norte B', 5), (pa, a2, 'ONLY-B', 'T120 Solo B', 5);

    INSERT INTO public.users (email, names, password, role, is_active) VALUES
        ('adm.a@example.invalid', 'AA', 'x', 'ADMIN', true), ('own.a@example.invalid', 'OA', 'x', 'ADMIN', true),
        ('edt.a@example.invalid', 'EA', 'x', 'EDITOR', true), ('cus.a@example.invalid', 'CA', 'x', 'CUSTOMER', true),
        ('adm.t@example.invalid', 'AT', 'x', 'ADMIN', true), ('adm.b@example.invalid', 'AB', 'x', 'ADMIN', true),
        ('adm.l@example.invalid', 'AL', 'x', 'ADMIN', true), ('outsider@example.invalid', 'O', 'x', 'ADMIN', true);
    INSERT INTO public.user_companies (email, id_company, role, is_active) VALUES
        ('adm.a@example.invalid', pa, 'ADMIN', true), ('own.a@example.invalid', pa, 'OWNER', true),
        ('edt.a@example.invalid', pa, 'EDITOR', true), ('cus.a@example.invalid', pa, 'CUSTOMER', true),
        ('adm.t@example.invalid', pt, 'ADMIN', true), ('adm.b@example.invalid', pb, 'ADMIN', true),
        ('adm.l@example.invalid', cl, 'ADMIN', true);
END $$;

-- Helpers ----------------------------------------------------------------------------------------------------
-- kind: fuel (one concept, litres), multi_mixed (fuel + another key), multi_fuel (two fuel concepts), unmapped (unknown key and unit),
--       fuel_kg (fuel key, kilograms), fuel_xyz (fuel key, unknown unit), fuel_dec4 (fuel key, 4 decimals)
CREATE FUNCTION pg_temp.inv(p_uuid text, p_emisor text, p_receptor text, p_kind text DEFAULT 'fuel', p_days integer DEFAULT 10,
                            p_pay text DEFAULT '03', p_uso text DEFAULT 'G03', p_tipo text DEFAULT 'I') RETURNS jsonb LANGUAGE sql AS $$
    SELECT jsonb_build_object('uuid', p_uuid, 'serie', 'T', 'folio', '1',
        'fechaEmision', (public.fn_agri_today_cdmx() - p_days)::text || 'T08:49:01', 'fechaTimbrado', (public.fn_agri_today_cdmx() - p_days)::text || 'T08:49:13',
        'emisor', jsonb_build_object('rfc', p_emisor, 'nombre', 'EMISOR DE PRUEBA'),
        'receptor', jsonb_build_object('rfc', p_receptor, 'nombre', 'RECEPTOR DE PRUEBA', 'usoCfdi', p_uso),
        'moneda', 'MXN', 'tipoComprobante', p_tipo, 'formaPago', p_pay, 'metodoPago', 'PUE',
        'subtotalCents', 345842, 'descuentoCents', 0, 'totalCents', 400013,
        'traslados', jsonb_build_array(jsonb_build_object('impuesto', '002', 'tipoFactor', 'Tasa', 'tasaOCuota', '0.160000', 'baseCents', 338569, 'importeCents', 54171)),
        'retenciones', '[]'::jsonb, 'sourceSha256', repeat('a', 64),
        'conceptos', CASE p_kind
            WHEN 'fuel' THEN jsonb_build_array(jsonb_build_object('claveProdServ', '15101505', 'descripcion', 'Diesel', 'claveUnidad', 'LTR', 'cantidad', '10.500000', 'valorUnitario', '32.94', 'importeCents', 345842))
            WHEN 'multi_mixed' THEN jsonb_build_array(
                jsonb_build_object('claveProdServ', '15101505', 'descripcion', 'Diesel', 'claveUnidad', 'LTR', 'cantidad', '5', 'valorUnitario', '40', 'importeCents', 200000),
                jsonb_build_object('claveProdServ', '81111500', 'descripcion', 'Servicio', 'claveUnidad', 'E48', 'cantidad', '1', 'valorUnitario', '1458.42', 'importeCents', 145842))
            WHEN 'multi_fuel' THEN jsonb_build_array(
                jsonb_build_object('claveProdServ', '15101505', 'descripcion', 'Diesel', 'claveUnidad', 'LTR', 'cantidad', '5', 'valorUnitario', '40', 'importeCents', 200000),
                jsonb_build_object('claveProdServ', '15101506', 'descripcion', 'Gasolina', 'claveUnidad', 'LTR', 'cantidad', '4', 'valorUnitario', '36.46', 'importeCents', 145842))
            WHEN 'unmapped' THEN jsonb_build_array(jsonb_build_object('claveProdServ', '99999999', 'descripcion', 'Otro', 'claveUnidad', 'XYZ', 'cantidad', '3', 'valorUnitario', '1', 'importeCents', 345842))
            WHEN 'fuel_kg' THEN jsonb_build_array(jsonb_build_object('claveProdServ', '15101505', 'descripcion', 'Diesel', 'claveUnidad', 'KGM', 'cantidad', '25', 'valorUnitario', '1', 'importeCents', 345842))
            WHEN 'fuel_xyz' THEN jsonb_build_array(jsonb_build_object('claveProdServ', '15101505', 'descripcion', 'Diesel', 'claveUnidad', 'XYZ', 'cantidad', '3', 'valorUnitario', '1', 'importeCents', 345842))
            WHEN 'fuel_dec4' THEN jsonb_build_array(jsonb_build_object('claveProdServ', '15101505', 'descripcion', 'Diesel', 'claveUnidad', 'LTR', 'cantidad', '1.2345', 'valorUnitario', '1', 'importeCents', 345842))
        END)
$$;
CREATE FUNCTION pg_temp.uid() RETURNS text LANGUAGE sql AS $$ SELECT upper(gen_random_uuid()::text) $$;
CREATE FUNCTION pg_temp.path(p_co text) RETURNS text LANGUAGE sql AS $$ SELECT p_co || '/2026/10/' || repeat('a', 64) || '.xml' $$;
-- Draft of the given company and user; returns the draft id (NULL when the procedure refused).
CREATE FUNCTION pg_temp.dr(p_co text, p_email text, p_uuid text, p_emisor text, p_receptor text, p_kind text DEFAULT 'fuel',
                           p_sat text DEFAULT 'VIGENTE', p_days integer DEFAULT 10, p_pay text DEFAULT '03', p_uso text DEFAULT 'G03') RETURNS text LANGUAGE sql AS $$
    SELECT public.sp_agri_expense_invoice_draft_create(p_co, p_email, 'CHAT_WEB', pg_temp.inv(p_uuid, p_emisor, p_receptor, p_kind, p_days, p_pay, p_uso)::text, pg_temp.path(p_co), p_sat) ->> 'draft_id'
$$;
CREATE FUNCTION pg_temp.pv(p_co text, p_email text, p_draft text, p_cat text DEFAULT NULL, p_desc text DEFAULT NULL, p_date text DEFAULT NULL,
                           p_pl text DEFAULT NULL, p_lot text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
    SELECT public.sp_agri_expense_invoice_preview(p_co, p_email, p_draft, p_cat, p_desc, p_date, p_pl, p_lot) $$;
CREATE FUNCTION pg_temp.cf(p_co text, p_email text, p_draft text, p_cat text DEFAULT NULL, p_desc text DEFAULT NULL, p_date text DEFAULT NULL,
                           p_pl text DEFAULT NULL, p_lot text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
    SELECT public.sp_agri_expense_invoice_confirm(p_co, p_email, p_draft, p_cat, p_desc, p_date, p_pl, p_lot) $$;
-- Direct call of register, unconfirmed or confirmed.
CREATE FUNCTION pg_temp.rg(p_co text, p_email text, p_uuid text, p_emisor text, p_receptor text, p_confirmed text, p_kind text DEFAULT 'fuel',
                           p_sat text DEFAULT 'VIGENTE', p_cat text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
    SELECT public.sp_agri_expense_invoice_register(p_co, p_email, pg_temp.inv(p_uuid, p_emisor, p_receptor, p_kind)::text, pg_temp.path(p_co), p_sat, p_cat, NULL, NULL, NULL, NULL, p_confirmed) $$;
-- Everything a registration can write, as one comparable text.
CREATE FUNCTION pg_temp.snap() RETURNS text LANGUAGE sql AS $$
    SELECT (SELECT count(*) FROM public.agri_expenses)::text || '|' || (SELECT count(*) FROM public.agri_expense_invoices)::text || '|'
        || (SELECT count(*) FROM public.expense_invoice_drafts WHERE consumed_at IS NOT NULL)::text || '|' || (SELECT count(*) FROM public.company_issuer_rfcs)::text || '|'
        || (SELECT count(*) FROM public.company_tax_ids)::text || '|' || (SELECT count(*) FROM public.expense_invoices)::text || '|'
        || (SELECT count(*) FROM public.cattle_expenses)::text
$$;
CREATE FUNCTION pg_temp.clean(p_msg text) RETURNS boolean LANGUAGE sql AS $$
    SELECT p_msg IS NOT NULL AND p_msg !~ '[A-Z&Ñ]{3,4}[0-9]{6}' AND p_msg !~ '[0-9]' AND p_msg !~ 'T120|EMISOR|RECEPTOR'
$$;
CREATE FUNCTION pg_temp.row_of(p_uuid text, p_co text) RETURNS public.agri_expense_invoices LANGUAGE sql AS $$
    SELECT i FROM public.agri_expense_invoices i WHERE i.uuid = p_uuid AND i.id_company = p_co::int ORDER BY i.created_at DESC LIMIT 1 $$;
CREATE FUNCTION pg_temp.exp_of(p_uuid text, p_co text) RETURNS public.agri_expenses LANGUAGE sql AS $$
    SELECT e FROM public.agri_expenses e JOIN public.agri_expense_invoices i ON i.expense_id = e.id WHERE i.uuid = p_uuid AND i.id_company = p_co::int ORDER BY i.created_at DESC LIMIT 1 $$;


-- Mutations (inside the transaction; the real files are never changed) --------------------------------------------------------
SELECT set_config('t120.mutation', :'mutation', true) AS mutation_in_use;
DO $$
DECLARE
    v_m    text := current_setting('t120.mutation');
    c_conf constant text := 'public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)';
    c_prev constant text := 'public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)';
    c_grd  constant text := 'public.fn_trg_expense_invoice_drafts_guard()';
    v_sig  text;
    v_old  text;
    v_new  text;
BEGIN
    IF v_m = 'none' THEN RETURN; END IF;
    v_sig := CASE
        WHEN v_m IN ('M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11') THEN c_conf
        WHEN v_m IN ('M12', 'M13') THEN c_prev
        WHEN v_m IN ('M14', 'M15') THEN c_grd
        ELSE NULL END;
    IF v_sig IS NULL THEN RAISE EXCEPTION 'unknown mutation %', v_m; END IF;
    v_old := pg_get_functiondef(v_sig::regprocedure);
    v_new := CASE v_m
        -- M1 the 15-minute window is dropped
        WHEN 'M1' THEN replace(v_old, 'd.previewed_at < now() - interval ''15 minutes''', 'false')
        -- M2 the tenant check is dropped from the draft lookup
        WHEN 'M2' THEN replace(v_old, 'AND id_company = v_co AND user_email', 'AND user_email')
        -- M3 the hash is ignored when arguments are supplied
        WHEN 'M3' THEN replace(v_old, 'IF d.previewed_hash IS DISTINCT FROM public.fn_agri_expense_invoice_params_hash(p_category', 'IF false AND d.previewed_hash IS DISTINCT FROM public.fn_agri_expense_invoice_params_hash(p_category')
        -- M4 the supplied (empty) arguments are used instead of the stored ones when all are NULL
        WHEN 'M4' THEN replace(v_old, 'v_cat := d.previewed_params ->> ''category'';', 'v_cat := p_category;')
        -- M5 the NULL-params check is removed
        WHEN 'M5' THEN replace(v_old, 'OR d.previewed_hash IS NULL OR d.previewed_params IS NULL', 'OR d.previewed_hash IS NULL')
        -- M6 consumed_at is never set
        WHEN 'M6' THEN replace(v_old, 'UPDATE public.expense_invoice_drafts SET consumed_at = now() WHERE id = d.id;', 'NULL;')
        -- M7 the consistency check (stored params must hash to the stored hash) is removed
        WHEN 'M7' THEN replace(v_old, 'OR d.previewed_hash IS DISTINCT FROM public.fn_agri_expense_invoice_params_hash(
              d.previewed_params', 'OR false AND d.previewed_hash IS DISTINCT FROM public.fn_agri_expense_invoice_params_hash(
              d.previewed_params')
        -- M8 a partial set of arguments is treated as "all NULL" (only plantation and lot decide)
        WHEN 'M8' THEN replace(v_old, 'IF public.fn_agri_chat_txt(p_category) IS NULL AND public.fn_agri_chat_txt(p_description) IS NULL AND public.fn_agri_chat_txt(p_expense_date) IS NULL
       AND public.fn_agri_chat_txt(p_plantation) IS NULL', 'IF public.fn_agri_chat_txt(p_plantation) IS NULL')
        -- M9 the role gate lets EDITOR through
        WHEN 'M9' THEN replace(v_old, 'ARRAY[''ADMIN'', ''OWNER'']', 'ARRAY[''ADMIN'', ''OWNER'', ''EDITOR'']')
        -- M10 the user ownership of the draft is dropped
        WHEN 'M10' THEN replace(v_old, 'AND user_email = (v_ctx ->> ''actor'') FOR UPDATE', 'FOR UPDATE')
        -- M11 the stored lot is dropped from the effective arguments (all-NULL path)
        WHEN 'M11' THEN replace(v_old, 'v_lot := d.previewed_params ->> ''lot'';', 'v_lot := NULL;')
        -- M12 the preview stores the params for every status, not only for 'preview'
        WHEN 'M12' THEN replace(v_old, 'IF r ->> ''status'' = ''preview'' THEN', 'IF true THEN')
        -- M13 the preview does not store the params
        WHEN 'M13' THEN replace(v_old, 'previewed_params = jsonb_build_object(', 'previewed_params = previewed_params, previewed_at = coalesce(previewed_at, now()), previewed_hash = previewed_hash || coalesce(NULLIF(jsonb_build_object(')
        -- M14 the guard no longer protects the other columns
        WHEN 'M14' THEN replace(v_old, 'IF TG_OP = ''UPDATE'' THEN', 'IF TG_OP = ''UPDATE'' THEN RETURN NEW; END IF; IF TG_OP = ''UPDATE'' THEN')
        -- M15 consumed_at can be changed once set
        WHEN 'M15' THEN replace(v_old, 'IF OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at THEN', 'IF false THEN')
    END;
    IF v_m = 'M13' THEN
        -- simpler and explicit: previewed_params is written as NULL (the preview "forgets" the arguments)
        v_new := regexp_replace(v_old, 'previewed_params = jsonb_build_object\(.*?''lot'', public\.fn_agri_chat_txt\(p_lot\)\),', 'previewed_params = NULL,', '');
    END IF;
    IF v_new = v_old THEN RAISE EXCEPTION 'mutation % did not change the function', v_m; END IF;
    EXECUTE v_new;
END $$;

-- Helpers of this file ----------------------------------------------------------------------------------------------------
CREATE FUNCTION pg_temp.dd(p_draft text) RETURNS public.expense_invoice_drafts LANGUAGE sql AS $$ SELECT d FROM public.expense_invoice_drafts d WHERE d.id = p_draft::uuid $$;
CREATE FUNCTION pg_temp.today(p_back integer) RETURNS text LANGUAGE sql AS $$ SELECT (public.fn_agri_today_cdmx() - p_back)::text $$;
-- A fresh draft of the palm company (ADMIN) with a new voucher; the voucher uuid is stored in ctx under p_key.
CREATE FUNCTION pg_temp.nd(p_key text, p_email text DEFAULT 'adm.a@example.invalid') RETURNS text LANGUAGE plpgsql AS $$
DECLARE u text := pg_temp.uid();
BEGIN
    INSERT INTO ctx VALUES (p_key, u) ON CONFLICT (k) DO UPDATE SET v = excluded.v;
    RETURN pg_temp.dr(pg_temp.c('pa'), p_email, u, 'TEX010101EX1', 'TPA010101PA1');
END $$;
-- The expense of the voucher stored under p_key.
CREATE FUNCTION pg_temp.ex(p_key text) RETURNS public.agri_expenses LANGUAGE sql AS $$ SELECT pg_temp.exp_of(pg_temp.c(p_key), pg_temp.c('pa')) $$;
CREATE FUNCTION pg_temp.catcode(p_expense public.agri_expenses) RETURNS text LANGUAGE sql AS $$ SELECT category_code FROM public.agri_expense_categories WHERE id = p_expense.category_id $$;
CREATE FUNCTION pg_temp.lotid(p_code text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM public.agri_lots WHERE plantation_id = pg_temp.c('a1')::uuid AND lot_code = p_code $$;
CREATE FUNCTION pg_temp.nexp(p_key text) RETURNS bigint LANGUAGE sql AS $$
    SELECT count(*) FROM public.agri_expense_invoices WHERE uuid = pg_temp.c(p_key) AND id_company = pg_temp.c('pa')::int $$;

-- A. Objects ------------------------------------------------------------------------------------------------------------------
SELECT pg_temp.ok('A1 previewed_params is a nullable jsonb column',
    (SELECT data_type = 'jsonb' AND is_nullable = 'YES' AND column_default IS NULL FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'expense_invoice_drafts' AND column_name = 'previewed_params'));
SELECT pg_temp.ok('A2 the three replaced functions are plain plpgsql, not SECURITY DEFINER, one signature each',
    (SELECT count(*) FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
      WHERE p.pronamespace = 'public'::regnamespace AND l.lanname = 'plpgsql' AND NOT p.prosecdef AND p.proconfig IS NULL
        AND p.proname IN ('sp_agri_expense_invoice_preview', 'sp_agri_expense_invoice_confirm', 'fn_trg_expense_invoice_drafts_guard')) = 3
    AND (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('sp_agri_expense_invoice_preview', 'sp_agri_expense_invoice_confirm', 'fn_trg_expense_invoice_drafts_guard')) = 3);
SELECT pg_temp.ok('A3 both guard triggers are enabled and nothing is registered in crud_models',
    (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.expense_invoice_drafts'::regclass AND tgname IN ('trg_eid_guard_row', 'trg_eid_guard_trunc') AND tgenabled = 'O') = 2
    AND (SELECT count(*) FROM public.crud_models WHERE table_name ~ 'expense_invoice' OR model_name ~ 'expense_invoice') = 0);

-- P. The preview stores the arguments it validated -------------------------------------------------------------------------------
DO $$
DECLARE d text; r jsonb; row_ public.expense_invoice_drafts; dx text; s0 text;
BEGIN
    d := pg_temp.nd('p1');
    r := pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, ' otros ', '  Desc  X ', pg_temp.today(3), ' TP-A1 ', 'S-01');
    row_ := pg_temp.dd(d);
    PERFORM pg_temp.ok('P1 a preview stores previewed_params (normalised like the hash) with the hash and the time',
        r ->> 'status' = 'preview' AND row_.previewed_at IS NOT NULL AND row_.consumed_at IS NULL
        AND row_.previewed_params = jsonb_build_object('category', 'otros', 'description', 'Desc  X', 'expense_date', pg_temp.today(3), 'plantation', 'TP-A1', 'lot', 'S-01')
        AND row_.previewed_hash = public.fn_agri_expense_invoice_params_hash('OTROS', 'Desc  X', pg_temp.today(3), 'TP-A1', 'S-01'));
    d := pg_temp.nd('p2');
    r := pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', '', 'null', 'undefined', '   ');
    row_ := pg_temp.dd(d);
    PERFORM pg_temp.ok('P2 blank / "null" / "undefined" arguments are stored as JSON null (the same as NULL)',
        r ->> 'status' = 'preview' AND row_.previewed_params = jsonb_build_object('category', 'OTROS', 'description', NULL, 'expense_date', NULL, 'plantation', NULL, 'lot', NULL)
        AND jsonb_typeof(row_.previewed_params -> 'description') = 'null' AND row_.previewed_params IS NOT NULL);
    r := pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'Mano de obra', 'Otra descripcion', pg_temp.today(2), 'TP-A1', 'N-01');
    row_ := pg_temp.dd(d);
    PERFORM pg_temp.ok('P3 a second preview replaces the stored arguments together with the hash',
        r ->> 'status' = 'preview' AND row_.previewed_params ->> 'category' = 'Mano de obra' AND row_.previewed_params ->> 'lot' = 'N-01'
        AND row_.previewed_hash = public.fn_agri_expense_invoice_params_hash('Mano de obra', 'Otra descripcion', pg_temp.today(2), 'TP-A1', 'N-01'));
    -- Nothing but 'preview' writes: a refused preview of a fresh draft, and a refused preview over a good one.
    dx := pg_temp.nd('p4');
    s0 := pg_temp.snap();
    r := pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', dx, 'OTROS', NULL, 'manana');
    row_ := pg_temp.dd(dx);
    PERFORM pg_temp.ok('P4 an unreadable date (not a preview): nothing stored', r ->> 'status' <> 'preview' AND row_.previewed_params IS NULL AND row_.previewed_hash IS NULL AND row_.previewed_at IS NULL);
    r := pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', dx, 'OTROS', NULL, pg_temp.today(-3));
    row_ := pg_temp.dd(dx);
    PERFORM pg_temp.ok('P5 a future date (not a preview): nothing stored', r ->> 'status' <> 'preview' AND row_.previewed_params IS NULL AND row_.previewed_hash IS NULL AND row_.previewed_at IS NULL);
    r := pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', dx, 'OTROS', NULL, NULL, 'PLANTACION-QUE-NO-EXISTE');
    row_ := pg_temp.dd(dx);
    PERFORM pg_temp.ok('P6 an unknown plantation (need_info): nothing stored', r ->> 'status' <> 'preview' AND row_.previewed_params IS NULL AND row_.previewed_hash IS NULL AND row_.previewed_at IS NULL);
    r := pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', dx, 'CATEGORIA-QUE-NO-EXISTE');
    row_ := pg_temp.dd(dx);
    PERFORM pg_temp.ok('P7 an unknown category (need_info): nothing stored', r ->> 'status' <> 'preview' AND row_.previewed_params IS NULL AND row_.previewed_hash IS NULL AND row_.previewed_at IS NULL);
    d := pg_temp.nd('p8');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    row_ := pg_temp.dd(d);
    r := pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', NULL, 'manana');
    PERFORM pg_temp.ok('P8 a refused preview over a good one leaves the stored arguments, hash and time untouched',
        r ->> 'status' <> 'preview' AND pg_temp.dd(d) = row_);
    -- duplicate: the voucher is already registered, the new draft answers duplicate at preview and gets no mark
    d := pg_temp.nd('p9');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    PERFORM pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d);
    dx := pg_temp.dr(pg_temp.c('pa'), 'adm.a@example.invalid', pg_temp.c('p9'), 'TEX010101EX1', 'TPA010101PA1');
    r := pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', dx, 'OTROS');
    row_ := pg_temp.dd(dx);
    PERFORM pg_temp.ok('P9 a duplicate voucher at preview (not a preview): nothing stored', r ->> 'status' = 'duplicate' AND row_.previewed_params IS NULL AND row_.previewed_hash IS NULL AND row_.previewed_at IS NULL);
    -- a role that cannot register: no mark
    dx := pg_temp.nd('p10');
    r := pg_temp.pv(pg_temp.c('pa'), 'edt.a@example.invalid', dx, 'OTROS');
    PERFORM pg_temp.ok('P10 EDITOR preview (forbidden): nothing stored', r ->> 'status' = 'forbidden' AND (pg_temp.dd(dx)).previewed_params IS NULL AND (pg_temp.dd(dx)).previewed_at IS NULL);
END $$;

-- C. Confirm registers exactly what was previewed -------------------------------------------------------------------------------
DO $$
DECLARE d text; r jsonb; e public.agri_expenses; s0 text; row_ public.expense_invoice_drafts;
BEGIN
    -- C1: five NULL arguments after a matching preview: the stored params are the effective arguments
    d := pg_temp.nd('c1');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'Mano de obra', 'Jornal de la semana', pg_temp.today(4), 'TP-A1', 'S-01');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d);
    e := pg_temp.ex('c1');
    PERFORM pg_temp.ok('C1 confirm with five NULL arguments records the expense with exactly the stored params',
        r ->> 'status' = 'recorded' AND e.id IS NOT NULL AND e.description = 'Jornal de la semana' AND e.expense_date = public.fn_agri_today_cdmx() - 4
        AND e.plantation_id::text = pg_temp.c('a1') AND e.lot_id = pg_temp.lotid('S-01') AND NOT e.is_void
        AND pg_temp.catcode(e) = (SELECT category_code FROM public.agri_expense_categories WHERE id_company = pg_temp.c('pa')::int AND (category_name ILIKE 'Mano de obra' OR category_code ILIKE 'Mano de obra') LIMIT 1));
    PERFORM pg_temp.ok('C2 ...and sets consumed_at (the stored arguments stay as evidence)',
        (SELECT consumed_at IS NOT NULL AND previewed_params ->> 'category' = 'Mano de obra' FROM public.expense_invoice_drafts WHERE id = d::uuid));
    -- C3: blank-ish arguments count as NULL
    d := pg_temp.nd('c3');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion C3', pg_temp.today(5), 'TP-A1');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, '', 'null', '  ', 'undefined', '');
    e := pg_temp.ex('c3');
    PERFORM pg_temp.ok('C3 empty, "null", "undefined" and blank arguments are "all NULL": the stored params are used',
        r ->> 'status' = 'recorded' AND e.description = 'Descripcion C3' AND e.expense_date = public.fn_agri_today_cdmx() - 5 AND pg_temp.catcode(e) = 'OTROS' AND e.plantation_id::text = pg_temp.c('a1'));
    -- C4: the incident: previewed with the category only; the agent confirms with the draft id only
    d := pg_temp.nd('c4');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d);
    e := pg_temp.ex('c4');
    PERFORM pg_temp.ok('C4 previewed with the category only, confirmed with the draft id only: recorded with the voucher date and description',
        r ->> 'status' = 'recorded' AND e.expense_date = public.fn_agri_today_cdmx() - 10 AND e.description = 'CFDI T1 EMISOR DE PRUEBA' AND e.plantation_id IS NULL AND e.lot_id IS NULL AND pg_temp.catcode(e) = 'OTROS');
    -- C5: supplied arguments equal to the preview
    d := pg_temp.nd('c5');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion C5', pg_temp.today(6), 'TP-A1', 'N-01');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion C5', pg_temp.today(6), 'TP-A1', 'N-01');
    e := pg_temp.ex('c5');
    PERFORM pg_temp.ok('C5 supplied arguments equal to the preview: recorded with them',
        r ->> 'status' = 'recorded' AND e.description = 'Descripcion C5' AND e.expense_date = public.fn_agri_today_cdmx() - 6 AND e.lot_id = pg_temp.lotid('N-01'));
    d := pg_temp.nd('c6');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion C6', NULL, 'TP-A1');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'otros', ' Descripcion C6 ', NULL, ' tp-a1 ');
    PERFORM pg_temp.ok('C6 supplied arguments that differ only in case and spacing hash the same: recorded', r ->> 'status' = 'recorded' AND (pg_temp.ex('c6')).description = 'Descripcion C6');
    -- C7: each supplied argument that differs from the preview: preview_required, nothing written, the draft is still usable
    d := pg_temp.nd('c7');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion C7', pg_temp.today(3), 'TP-A1', 'S-01');
    row_ := pg_temp.dd(d);
    s0 := pg_temp.snap();
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'Mano de obra', 'Descripcion C7', pg_temp.today(3), 'TP-A1', 'S-01');
    PERFORM pg_temp.ok('C7a a different category: preview_required', r ->> 'status' = 'preview_required');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion C7', pg_temp.today(2), 'TP-A1', 'S-01');
    PERFORM pg_temp.ok('C7b a different date: preview_required', r ->> 'status' = 'preview_required');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Otra descripcion', pg_temp.today(3), 'TP-A1', 'S-01');
    PERFORM pg_temp.ok('C7c a different description: preview_required', r ->> 'status' = 'preview_required');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion C7', pg_temp.today(3), 'TP-A2', 'S-01');
    PERFORM pg_temp.ok('C7d a different plantation: preview_required', r ->> 'status' = 'preview_required');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion C7', pg_temp.today(3), 'TP-A1', 'N-01');
    PERFORM pg_temp.ok('C7e a different lot: preview_required', r ->> 'status' = 'preview_required');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion C7', pg_temp.today(3), 'TP-A1');
    PERFORM pg_temp.ok('C7f a missing lot (one argument dropped): preview_required', r ->> 'status' = 'preview_required');
    PERFORM pg_temp.ok('C7g nothing was written, the draft is not consumed and its preview is untouched', pg_temp.snap() = s0 AND pg_temp.dd(d) = row_);
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d);
    PERFORM pg_temp.ok('C7h ...and the same draft is still confirmable with the draft id only', r ->> 'status' = 'recorded' AND (pg_temp.ex('c7')).description = 'Descripcion C7' AND (pg_temp.ex('c7')).lot_id = pg_temp.lotid('S-01'));
    -- C8: PARTIAL arguments are not "all NULL": they go through the hash comparison
    d := pg_temp.nd('c8');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion C8', NULL, 'TP-A1');
    s0 := pg_temp.snap();
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    PERFORM pg_temp.ok('C8a only the category (the same as previewed): hash comparison, the rest of the preview is not filled in: preview_required', r ->> 'status' = 'preview_required');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'Mano de obra');
    PERFORM pg_temp.ok('C8b only a different category: preview_required', r ->> 'status' = 'preview_required');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, NULL, NULL, NULL, 'TP-A1');
    PERFORM pg_temp.ok('C8c only the plantation: preview_required', r ->> 'status' = 'preview_required');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, NULL, 'Descripcion C8');
    PERFORM pg_temp.ok('C8d only the description: preview_required', r ->> 'status' = 'preview_required');
    PERFORM pg_temp.ok('C8e nothing written by the partial attempts', pg_temp.snap() = s0);
    -- C9: the incident: previewed with the category, the agent adds arguments at confirm
    d := pg_temp.nd('c9');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion inventada', pg_temp.today(1), 'TP-A1', 'S-01');
    PERFORM pg_temp.ok('C9 extra arguments at confirm that the preview did not have: preview_required', r ->> 'status' = 'preview_required' AND pg_temp.nexp('c9') = 0);
END $$;

-- N. A usable preview must exist ----------------------------------------------------------------------------------------------------
DO $$
DECLARE d text; r jsonb; s0 text; row_ public.expense_invoice_drafts;
BEGIN
    d := pg_temp.nd('n1');
    s0 := pg_temp.snap();
    PERFORM pg_temp.ok('N1 never previewed: preview_required (no arguments, and with arguments)',
        pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'preview_required'
        AND pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS') ->> 'status' = 'preview_required' AND pg_temp.snap() = s0);
    -- simulated pre-120 drafts: the preview mark exists, previewed_params is NULL
    d := pg_temp.nd('n2');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d);
    UPDATE public.expense_invoice_drafts SET previewed_params = NULL WHERE id = d::uuid;
    s0 := pg_temp.snap();
    PERFORM pg_temp.ok('N2 NULL previewed_params (draft previewed before 120), no arguments: preview_required',
        pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'preview_required' AND pg_temp.snap() = s0 AND (pg_temp.dd(d)).consumed_at IS NULL);
    d := pg_temp.nd('n3');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion N3');
    UPDATE public.expense_invoice_drafts SET previewed_params = NULL WHERE id = d::uuid;
    s0 := pg_temp.snap();
    PERFORM pg_temp.ok('N3 NULL previewed_params, the same arguments as the preview: still preview_required (previewed again first)',
        pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion N3') ->> 'status' = 'preview_required' AND pg_temp.snap() = s0);
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion N3');
    PERFORM pg_temp.ok('N3b ...after a new preview the draft works', pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'recorded');
    -- stale
    d := pg_temp.nd('n4');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    UPDATE public.expense_invoice_drafts SET previewed_at = now() - interval '16 minutes' WHERE id = d::uuid;
    s0 := pg_temp.snap();
    PERFORM pg_temp.ok('N4 a preview older than 15 minutes: preview_required (no arguments, and with the same arguments)',
        pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'preview_required'
        AND pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS') ->> 'status' = 'preview_required' AND pg_temp.snap() = s0);
    UPDATE public.expense_invoice_drafts SET previewed_at = now() - interval '14 minutes' WHERE id = d::uuid;
    PERFORM pg_temp.ok('N5 a preview of 14 minutes is still valid', pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'recorded');
    -- internal consistency: stored params that do not hash to the stored hash, a missing hash
    d := pg_temp.nd('n6');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion N6');
    UPDATE public.expense_invoice_drafts SET previewed_params = previewed_params || '{"description":"Cambiada"}'::jsonb WHERE id = d::uuid;
    s0 := pg_temp.snap();
    PERFORM pg_temp.ok('N6 stored params that do not hash to previewed_hash: preview_required (no arguments)',
        pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'preview_required' AND pg_temp.snap() = s0);
    d := pg_temp.nd('n7');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    UPDATE public.expense_invoice_drafts SET previewed_hash = NULL WHERE id = d::uuid;
    PERFORM pg_temp.ok('N7 a NULL previewed_hash: preview_required', pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'preview_required');
END $$;

-- S. Tenant, user, role, state ------------------------------------------------------------------------------------------------------
DO $$
DECLARE d text; r jsonb; s0 text; row_ public.expense_invoice_drafts; dc text;
BEGIN
    d := pg_temp.nd('s1');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    row_ := pg_temp.dd(d);
    s0 := pg_temp.snap();
    r := pg_temp.cf(pg_temp.c('pb'), 'adm.b@example.invalid', d);
    PERFORM pg_temp.ok('S1 a draft of another company (admin of that other company): not_found', r ->> 'status' = 'not_found');
    -- a user who is ADMIN of both companies: the draft belongs to ONE company, so the other company's context never finds it (tenant check of the lookup)
    INSERT INTO public.user_companies (email, id_company, role, is_active) VALUES ('adm.a@example.invalid', pg_temp.c('pb')::int, 'ADMIN', true);
    r := pg_temp.cf(pg_temp.c('pb'), 'adm.a@example.invalid', d);
    PERFORM pg_temp.ok('S1b the same user, ADMIN of both companies, confirming this draft in the other company: not_found, nothing written',
        r ->> 'status' = 'not_found' AND pg_temp.snap() = s0 AND pg_temp.dd(d) = row_);
    r := pg_temp.pv(pg_temp.c('pb'), 'adm.a@example.invalid', d, 'OTROS');
    PERFORM pg_temp.ok('S1c ...and the preview of it in the other company: not_found, the preview mark untouched', r ->> 'status' = 'not_found' AND pg_temp.dd(d) = row_);
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.b@example.invalid', d);
    PERFORM pg_temp.ok('S2 the admin of another company with this company''s id: refused by the membership gate, nothing written', r ->> 'status' = 'forbidden');
    r := pg_temp.cf(pg_temp.c('pa'), 'own.a@example.invalid', d);
    PERFORM pg_temp.ok('S3 another ADMIN/OWNER of the same company cannot confirm a draft of someone else: not_found', r ->> 'status' = 'not_found');
    r := pg_temp.cf(pg_temp.c('pa'), 'edt.a@example.invalid', d);
    PERFORM pg_temp.ok('S4 EDITOR: forbidden', r ->> 'status' = 'forbidden');
    r := pg_temp.cf(pg_temp.c('pa'), 'cus.a@example.invalid', d);
    PERFORM pg_temp.ok('S5 CUSTOMER: forbidden', r ->> 'status' = 'forbidden');
    r := pg_temp.cf(pg_temp.c('pa'), 'outsider@example.invalid', d);
    PERFORM pg_temp.ok('S6 not a member: forbidden', r ->> 'status' = 'forbidden');
    r := pg_temp.cf(pg_temp.c('l'), 'adm.l@example.invalid', d);
    PERFORM pg_temp.ok('S7 a livestock company (not palm): refused', r ->> 'status' <> 'recorded' AND r ->> 'status' <> 'preview_required');
    PERFORM pg_temp.ok('S8 none of those wrote anything or touched the draft', pg_temp.snap() = s0 AND pg_temp.dd(d) = row_);
    PERFORM pg_temp.ok('S9 a draft id that is not a uuid, and a random uuid: not_found',
        pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', 'no-es-un-uuid') ->> 'status' = 'not_found'
        AND pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', gen_random_uuid()::text) ->> 'status' = 'not_found');
    -- double confirm
    d := pg_temp.nd('s10');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d);
    s0 := pg_temp.snap();
    PERFORM pg_temp.ok('S10 the first confirm records', r ->> 'status' = 'recorded' AND pg_temp.nexp('s10') = 1 AND (pg_temp.dd(d)).consumed_at IS NOT NULL);
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d);
    PERFORM pg_temp.ok('S11 the second confirm of the same draft: already_registered, no second expense', r ->> 'status' = 'already_registered' AND pg_temp.nexp('s10') = 1 AND pg_temp.snap() = s0);
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    PERFORM pg_temp.ok('S12 ...with or without arguments', r ->> 'status' = 'already_registered' AND pg_temp.snap() = s0);
    -- the same voucher in a second draft: duplicate, never a second expense
    dc := pg_temp.dr(pg_temp.c('pa'), 'adm.a@example.invalid', pg_temp.c('s10'), 'TEX010101EX1', 'TPA010101PA1');
    UPDATE public.expense_invoice_drafts SET previewed_at = now(), previewed_hash = public.fn_agri_expense_invoice_params_hash('OTROS', NULL, NULL, NULL, NULL),
           previewed_params = jsonb_build_object('category', 'OTROS', 'description', NULL, 'expense_date', NULL, 'plantation', NULL, 'lot', NULL) WHERE id = dc::uuid;
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', dc);
    PERFORM pg_temp.ok('S13 the same voucher confirmed from a second draft: duplicate, still exactly one expense', r ->> 'status' = 'duplicate' AND pg_temp.nexp('s10') = 1 AND (pg_temp.dd(dc)).consumed_at IS NOT NULL);
    -- expired draft (the guard forbids changing expires_at, so the test switches it off for this one statement)
    d := pg_temp.nd('s14');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    ALTER TABLE public.expense_invoice_drafts DISABLE TRIGGER trg_eid_guard_row;
    UPDATE public.expense_invoice_drafts SET expires_at = now() - interval '1 minute' WHERE id = d::uuid;
    ALTER TABLE public.expense_invoice_drafts ENABLE TRIGGER trg_eid_guard_row;
    s0 := pg_temp.snap();
    PERFORM pg_temp.ok('S14 an expired draft: draft_expired, nothing written',
        pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'draft_expired' AND pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS') ->> 'status' = 'draft_expired' AND pg_temp.snap() = s0);
    -- order of the checks: expired before preview, consumed before expired / stale
    d := pg_temp.nd('s15');
    ALTER TABLE public.expense_invoice_drafts DISABLE TRIGGER trg_eid_guard_row;
    UPDATE public.expense_invoice_drafts SET expires_at = now() - interval '1 minute' WHERE id = d::uuid;
    ALTER TABLE public.expense_invoice_drafts ENABLE TRIGGER trg_eid_guard_row;
    PERFORM pg_temp.ok('S15 expired and never previewed: draft_expired (checked before the preview)', pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'draft_expired');
    d := pg_temp.nd('s16');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    PERFORM pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d);
    UPDATE public.expense_invoice_drafts SET previewed_at = now() - interval '1 hour' WHERE id = d::uuid;
    PERFORM pg_temp.ok('S16 consumed with a stale preview: already_registered (checked before the preview)', pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'already_registered');
END $$;

-- G. The guard trigger -------------------------------------------------------------------------------------------------------------
DO $$
DECLARE d text; dd_ text; c text;
BEGIN
    d := pg_temp.nd('g1');
    UPDATE public.expense_invoice_drafts SET previewed_params = '{"category":"X"}'::jsonb WHERE id = d::uuid;
    PERFORM pg_temp.ok('G1 previewed_params is updatable', (SELECT previewed_params = '{"category":"X"}'::jsonb FROM public.expense_invoice_drafts WHERE id = d::uuid));
    UPDATE public.expense_invoice_drafts SET previewed_params = '{"category":"Y"}'::jsonb, previewed_hash = 'h', previewed_at = now(), consumed_at = now() WHERE id = d::uuid;
    PERFORM pg_temp.ok('G2 previewed_params changes together with the hash, the time and consumed_at', (SELECT previewed_params ->> 'category' = 'Y' AND consumed_at IS NOT NULL FROM public.expense_invoice_drafts WHERE id = d::uuid));
    PERFORM pg_temp.expect_err('G3 consumed_at cannot be unset', format('UPDATE public.expense_invoice_drafts SET consumed_at = NULL WHERE id = %L', d), 'P0095');
    PERFORM pg_temp.expect_err('G4 consumed_at cannot be changed once set', format('UPDATE public.expense_invoice_drafts SET consumed_at = now() + interval ''1 day'' WHERE id = %L', d), 'P0095');
    dd_ := pg_temp.nd('g5');
    PERFORM pg_temp.expect_err('G5 invoice stays immutable', format('UPDATE public.expense_invoice_drafts SET invoice = ''{}''::jsonb WHERE id = %L', dd_), 'P0095');
    PERFORM pg_temp.expect_err('G6 user_email stays immutable', format('UPDATE public.expense_invoice_drafts SET user_email = ''otro@example.invalid'' WHERE id = %L', dd_), 'P0095');
    PERFORM pg_temp.expect_err('G7 id_company stays immutable', format('UPDATE public.expense_invoice_drafts SET id_company = %s WHERE id = %L', pg_temp.c('pb'), dd_), 'P0095');
    PERFORM pg_temp.expect_err('G8 expires_at stays immutable', format('UPDATE public.expense_invoice_drafts SET expires_at = now() + interval ''1 day'' WHERE id = %L', dd_), 'P0095');
    PERFORM pg_temp.expect_err('G9 sat_status stays immutable', format('UPDATE public.expense_invoice_drafts SET sat_status = ''CANCELADO'' WHERE id = %L', dd_), 'P0095');
    PERFORM pg_temp.expect_err('G10 a change of an immutable column together with previewed_params is still refused',
        format('UPDATE public.expense_invoice_drafts SET previewed_params = ''{}''::jsonb, channel = ''WHATSAPP'' WHERE id = %L', dd_), 'P0095');
    PERFORM pg_temp.expect_err('G11 a row cannot be deleted', format('DELETE FROM public.expense_invoice_drafts WHERE id = %L', dd_), 'P0095');
    PERFORM pg_temp.expect_err('G12 the table cannot be truncated', 'TRUNCATE public.expense_invoice_drafts', 'P0095');
END $$;

-- R. Drift guard, rollback, re-apply (skipped under a mutation: the live text is then not a known one) -----------------------------------
SELECT :'mutation' = 'none' AS no_mutation \gset
\if :no_mutation
CREATE FUNCTION pg_temp.md5s() RETURNS text LANGUAGE sql AS $$
    SELECT md5(pg_get_functiondef('public.fn_trg_expense_invoice_drafts_guard()'::regprocedure)) || '|'
        || md5(pg_get_functiondef('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)'::regprocedure)) || '|'
        || md5(pg_get_functiondef('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)'::regprocedure)) $$;
CREATE FUNCTION pg_temp.drift(p_sig text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE replace(pg_get_functiondef(p_sig::regprocedure), 'BEGIN', E'BEGIN\n    -- local edit'); END $$;
SELECT pg_temp.md5s() AS m120 \gset
-- A draft previewed by the 120 text, to be previewed again by the 111 text after the rollback (stale stored arguments).
DO $$
DECLARE d text := pg_temp.nd('r0');
BEGIN
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion R0');
    INSERT INTO ctx VALUES ('r0d', d);
END $$;
-- D. drift guard: an edited function makes the migration abort and stay as it was
SAVEPOINT d0;
SELECT pg_temp.drift('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)');
SELECT pg_temp.md5s() AS drifted \gset
SAVEPOINT d1;
\echo '--- expected errors below: the drift guard aborting (confirm edited) ---'
\set ON_ERROR_STOP off
\ir 120_expense_confirm_stored_params.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT d1;
SELECT pg_temp.ok('D1 a drifted confirm: the migration aborted and nothing was overwritten', pg_temp.md5s() = :'drifted' AND :'drifted' <> :'m120');
ROLLBACK TO SAVEPOINT d0;
SELECT pg_temp.ok('D2 the edit was undone', pg_temp.md5s() = :'m120');
SAVEPOINT d2;
SELECT pg_temp.drift('public.fn_trg_expense_invoice_drafts_guard()');
SELECT pg_temp.md5s() AS drifted2 \gset
SAVEPOINT d3;
\echo '--- expected errors below: the drift guard aborting (guard function edited) ---'
\set ON_ERROR_STOP off
\ir 120_expense_confirm_stored_params.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT d3;
SELECT pg_temp.ok('D3 a drifted guard function: the migration aborted and nothing was overwritten', pg_temp.md5s() = :'drifted2');
ROLLBACK TO SAVEPOINT d2;
\ir 120_expense_confirm_stored_params.sql
SELECT pg_temp.ok('D4 re-applying over the 120 text is a no-op', pg_temp.md5s() = :'m120');

-- T. Rollback
SELECT count(*) AS n_before FROM results \gset
\ir 120_rollback.sql
SELECT pg_temp.ok('T1 the rollback restores the 092 guard and the 111 preview / confirm (md5)',
    pg_temp.md5s() = '70ae5e5865813df62f4f89b443022482|c505de13b69e73acedfcd1d86110e431|ccb84216872be74eb82dc5704673869f');
SELECT pg_temp.ok('T2 the nullable column stays', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'expense_invoice_drafts' AND column_name = 'previewed_params'));
DO $$
DECLARE d text := pg_temp.nd('t3'); r jsonb;
BEGIN
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d);
    PERFORM pg_temp.ok('T3 after the rollback a confirm without the arguments of the preview is refused again (111 behaviour)', r ->> 'status' = 'preview_required');
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS');
    PERFORM pg_temp.ok('T4 ...and with the previewed arguments it records', r ->> 'status' = 'recorded' AND pg_temp.nexp('t3') = 1);
    PERFORM pg_temp.expect_err('T5 the restored guard refuses a change of previewed_params (092 behaviour)',
        format('UPDATE public.expense_invoice_drafts SET previewed_params = ''{}''::jsonb WHERE id = %L', pg_temp.nd('t5')), 'P0095');
    -- the draft previewed by 120 (r0d) is previewed again by the 111 text with other arguments: hash B, stored params still A
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', pg_temp.c('r0d'), 'Mano de obra', 'Descripcion R0 B');
    PERFORM pg_temp.ok('T6 the 111 preview changed the hash and left the old arguments (the inconsistency 120 must detect)',
        (SELECT previewed_params ->> 'description' = 'Descripcion R0' AND previewed_hash = public.fn_agri_expense_invoice_params_hash('Mano de obra', 'Descripcion R0 B', NULL, NULL, NULL)
           FROM public.expense_invoice_drafts WHERE id = pg_temp.c('r0d')::uuid));
END $$;
\ir 120_expense_confirm_stored_params.sql
\ir 120_expense_confirm_stored_params.sql
SELECT pg_temp.ok('T7 re-applying 120 (twice) restores the 120 text', pg_temp.md5s() = :'m120');
DO $$
DECLARE r jsonb; d text;
BEGIN
    r := pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', pg_temp.c('r0d'));
    PERFORM pg_temp.ok('T8 after the re-apply a draft whose stored arguments no longer match its hash answers preview_required (nothing registered)', r ->> 'status' = 'preview_required' AND pg_temp.nexp('r0') = 0);
    d := pg_temp.nd('t9');
    PERFORM pg_temp.pv(pg_temp.c('pa'), 'adm.a@example.invalid', d, 'OTROS', 'Descripcion T9');
    PERFORM pg_temp.ok('T9 and the 120 behaviour works again', pg_temp.cf(pg_temp.c('pa'), 'adm.a@example.invalid', d) ->> 'status' = 'recorded' AND (pg_temp.ex('t9')).description = 'Descripcion T9');
END $$;
\endif

SELECT count(*) AS assertions_run FROM results \gset
\echo 120 TESTS: :assertions_run assertions passed (mutation=:mutation)
ROLLBACK;
