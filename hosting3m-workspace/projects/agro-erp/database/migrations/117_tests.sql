-- 117_tests.sql: LOCAL / throwaway database only (name must contain "test" or "rehearsal"). Everything is rolled back.
-- psql -X -v ON_ERROR_STOP=1 -f 117_tests.sql
-- Optional: -v mutation=M1..M8 or C1..C2 breaks one rule of the procedure or of the table CHECK inside the transaction; the run must then FAIL
-- (see 117_mutation_check.sh). The rollback / re-apply section (T10, T11) is skipped under a mutation.
-- Works before or after 117 is applied: it includes 104 and 105 when they are missing, 112 when it is not applied and 117 when it is not applied (all
-- inside the rolled-back transaction). Uses ONLY synthetic data (fake UUIDs, fake RFCs, fake e-mails, new companies, invented amounts).
-- EXPECTED NOISE: T10 runs 117_rollback.sql on purpose while PPD sales exist; the rollback must refuse. psql then prints one error that starts with
-- "ABORT 117 rollback: N sale(s) with payment method PPD exist" followed by "current transaction is aborted" lines. That is the passing result of T10;
-- 117_mutation_check.sh requires that first message to be in the output.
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

SELECT to_regclass('public.agri_sale_invoices') IS NOT NULL AS has104 \gset
\if :has104
\else
\ir 104_agri_sale_invoices.sql
\ir 105_agri_sale_gateway_models.sql
\endif
SELECT pg_get_functiondef('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure) LIKE '%TNE%' AS has112 \gset
\if :has112
\else
\ir 112_agri_sale_multi_concept.sql
\endif
SELECT pg_get_functiondef('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure) LIKE '%''PPD''%' AS has117 \gset
\if :has117
\else
\ir 117_agri_sale_ppd.sql
\endif

-- Mutations (inside the transaction; the real files are never changed) -----------------------------------------------------
SELECT set_config('t117.mutation', :'mutation', true) AS mutation_in_use;
DO $$
DECLARE
    v_m   text := current_setting('t117.mutation');
    r     record;
    v_old text;
    v_new text;
    v_fn  regprocedure := 'public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure;
BEGIN
    IF v_m = 'none' THEN RETURN; END IF;
    IF v_m = 'C1' THEN   -- the table CHECK goes back to PUE only
        ALTER TABLE public.agri_sale_invoices DROP CONSTRAINT ck_agri_sale_invoices_method, ADD CONSTRAINT ck_agri_sale_invoices_method CHECK (payment_method = 'PUE');
        RETURN;
    END IF;
    IF v_m = 'C2' THEN   -- the table CHECK accepts any method
        ALTER TABLE public.agri_sale_invoices DROP CONSTRAINT ck_agri_sale_invoices_method, ADD CONSTRAINT ck_agri_sale_invoices_method CHECK (payment_method IS NOT NULL);
        RETURN;
    END IF;
    SELECT * INTO r FROM (VALUES
        ('M1', 'v_metodo NOT IN (''PUE'', ''PPD'')', 'v_metodo NOT IN (''PUE'')'),                                       -- PPD refused again
        ('M2', 'v_forma, v_metodo,', 'v_forma, ''PUE'','),                                                              -- the literal PUE is stored again
        ('M3', 'v_metodo IS NULL OR v_metodo NOT IN (''PUE'', ''PPD'')', 'v_metodo IS NULL'),                           -- any method accepted
        ('M4', 'v_metodo IS NULL OR v_metodo NOT IN (''PUE'', ''PPD'')', 'v_metodo NOT IN (''PUE'', ''PPD'')'),         -- a missing method accepted
        ('M5', '''sat_status'', v_sat, ''payment_method'', v_metodo,', '''sat_status'', v_sat,'),                       -- the answer does not carry the method
        ('M6', 'ELSIF v_is_test AND v_sat_in', 'ELSIF true AND v_sat_in'),                                              -- a real company may skip the SAT check
        ('M7', 's.id_company = p_tenant_id AND s.uuid = v_uuid AND s.status = ''ACTIVE''', 's.uuid = v_uuid AND s.status = ''ACTIVE'''),  -- idempotency not per company
        ('M8', 'IF v_tipo IS DISTINCT FROM ''I'' THEN', 'IF false THEN'),                                               -- voucher type rule off
        ('M9', 'IF v_role <> ''ADMIN'' THEN', 'IF false THEN'),                                                         -- any member may register
        ('M10', 'IF NOT EXISTS (SELECT 1 FROM public.company_issuer_rfcs r WHERE r.id_company = p_tenant_id AND r.is_active AND r.rfc = v_emisor) THEN', 'IF false THEN')  -- issuer RFC of the company not checked
    ) AS m(id, a, b) WHERE m.id = v_m;
    IF NOT FOUND THEN RAISE EXCEPTION 'unknown mutation %', v_m; END IF;
    v_old := pg_get_functiondef(v_fn);
    v_new := replace(v_old, r.a, r.b);
    IF v_new = v_old THEN RAISE EXCEPTION 'mutation % did not change the function', v_m; END IF;
    EXECUTE v_new;
END $$;

-- Helpers (session-local) -----------------------------------------------------------------------------
CREATE TEMP TABLE tcount (n integer NOT NULL) ON COMMIT DROP;
INSERT INTO tcount VALUES (0);
CREATE FUNCTION pg_temp.chk(p_cond boolean, p_name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', p_name; END IF;
    UPDATE tcount SET n = n + 1;
END $$;

CREATE FUNCTION pg_temp.expect_err(p_sql text, p_states text[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_state text;
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        v_state := SQLSTATE;
        IF v_state = ANY (p_states) THEN UPDATE tcount SET n = n + 1; RETURN; END IF;
        RAISE EXCEPTION 'FAIL: expected one of % but got % (%): %', p_states, v_state, SQLERRM, left(p_sql, 120);
    END;
    RAISE EXCEPTION 'FAIL: expected one of % but the statement succeeded: %', p_states, left(p_sql, 120);
END $$;

CREATE FUNCTION pg_temp.sha(p_uuid text) RETURNS text LANGUAGE sql AS $$ SELECT encode(sha256(convert_to(p_uuid, 'UTF8')), 'hex') $$;
CREATE FUNCTION pg_temp.path(p_tenant integer, p_uuid text) RETURNS text LANGUAGE sql AS $$
    SELECT p_tenant::text || '/2026/11/' || pg_temp.sha(p_uuid) || '.xml' $$;

CREATE FUNCTION pg_temp.cn(p_unit text, p_qty text, p_price text, p_cents bigint, p_desc text DEFAULT 'Fruto fresco de palma', p_key text DEFAULT '50307008')
RETURNS jsonb LANGUAGE sql AS $$
    SELECT jsonb_build_object('claveProdServ', p_key, 'claveUnidad', p_unit, 'cantidad', p_qty, 'valorUnitario', p_price, 'descripcion', p_desc, 'importeCents', p_cents) $$;

-- A PUE voucher with no taxes (total = subtotal unless given), issued p_days_ago days before today, with one concept of 100 kg at 100.00 (10000.00 = 1000000 cents).
CREATE FUNCTION pg_temp.vch(p_uuid text, p_emisor text, p_concepts jsonb, p_sub bigint, p_total bigint DEFAULT NULL, p_days_ago integer DEFAULT 1)
RETURNS jsonb LANGUAGE sql AS $$
    SELECT jsonb_build_object(
        'tipoComprobante', 'I', 'uuid', p_uuid, 'folio', '77',
        'fechaEmision', to_char(public.fn_agri_today_cdmx() - p_days_ago, 'YYYY-MM-DD') || 'T10:15:00',
        'fechaTimbrado', to_char(public.fn_agri_today_cdmx() - p_days_ago, 'YYYY-MM-DD') || 'T10:16:00',
        'emisor', jsonb_build_object('rfc', p_emisor, 'nombre', 'EMISOR SINTETICO'),
        'receptor', jsonb_build_object('rfc', 'CCC040404CCC', 'nombre', 'COMPRADOR SINTETICO'),
        'moneda', 'MXN', 'formaPago', '03', 'metodoPago', 'PUE',
        'subtotalCents', p_sub, 'descuentoCents', 0, 'totalCents', coalesce(p_total, p_sub),
        'traslados', '[]'::jsonb, 'retenciones', '[]'::jsonb, 'conceptos', p_concepts,
        'sourceSha256', pg_temp.sha(p_uuid)) $$;

-- The same voucher as a deferred-payment one: method PPD and form 99 ("por definir"), as the SAT requires for PPD.
CREATE FUNCTION pg_temp.ppd(p_v jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT p_v || '{"metodoPago":"PPD","formaPago":"99"}'::jsonb $$;
-- One 100 kg concept voucher, PUE.
CREATE FUNCTION pg_temp.one(p_uuid text, p_emisor text, p_days_ago integer DEFAULT 1) RETURNS jsonb LANGUAGE sql AS $$
    SELECT pg_temp.vch(p_uuid, p_emisor, jsonb_build_array(pg_temp.cn('KGM', '100', '100.00', 1000000, 'Fruto fresco de palma (ticket ' || right(p_uuid, 6) || ')')), 1000000, NULL, p_days_ago) $$;

CREATE FUNCTION pg_temp.reg(p_tenant integer, p_actor text, p_v jsonb, p_sat text DEFAULT 'VIGENTE') RETURNS jsonb LANGUAGE sql AS $$
    SELECT public.sp_agri_register_sale(p_tenant, p_actor, p_v, p_sat, pg_temp.path(p_tenant, p_v ->> 'uuid'), pg_temp.sha(p_v ->> 'uuid')) $$;
CREATE FUNCTION pg_temp.reason(p_tenant integer, p_actor text, p_v jsonb, p_sat text DEFAULT 'VIGENTE') RETURNS text LANGUAGE sql AS $$
    SELECT CASE WHEN q.r ->> 'status' = 'INVALID_VOUCHER' THEN q.r ->> 'reason' ELSE q.r ->> 'status' END
      FROM (SELECT pg_temp.reg(p_tenant, p_actor, p_v, p_sat) AS r) q $$;

-- Fixtures: palm companies A and B (real), D (balance tests), T (test company) and a livestock company L --------------------
CREATE TEMP TABLE ctx (k text PRIMARY KEY, v text) ON COMMIT DROP;
DO $$
DECLARE ca integer; cb integer; cd integer; ct integer; cl integer;
BEGIN
    INSERT INTO public.companys (company_name, industry) VALUES ('T117 Palm A', 'Agricultura') RETURNING id_company INTO ca;
    INSERT INTO public.companys (company_name, industry) VALUES ('T117 Palm B', 'Agricultura') RETURNING id_company INTO cb;
    INSERT INTO public.companys (company_name, industry) VALUES ('T117 Palm D', 'Agricultura') RETURNING id_company INTO cd;
    INSERT INTO public.companys (company_name, industry) VALUES ('T117 Palm Test', 'Agricultura') RETURNING id_company INTO ct;
    INSERT INTO public.companys (company_name, industry) VALUES ('T117 Cattle', 'Ganadería') RETURNING id_company INTO cl;
    INSERT INTO public.users (email, names, password, role) VALUES
        ('admin.a@example.invalid', 'A', 'x', 'ADMIN'), ('editor.a@example.invalid', 'E', 'x', 'EDITOR'),
        ('admin.b@example.invalid', 'B', 'x', 'ADMIN'), ('admin.d@example.invalid', 'D', 'x', 'ADMIN'),
        ('admin.t@example.invalid', 'T', 'x', 'ADMIN'), ('admin.l@example.invalid', 'L', 'x', 'ADMIN'),
        ('outsider@example.invalid', 'O', 'x', 'ADMIN');
    INSERT INTO public.user_companies (email, id_company, role) VALUES
        ('admin.a@example.invalid', ca, 'ADMIN'), ('editor.a@example.invalid', ca, 'EDITOR'),
        ('admin.b@example.invalid', cb, 'ADMIN'), ('admin.d@example.invalid', cd, 'ADMIN'),
        ('admin.t@example.invalid', ct, 'ADMIN'), ('admin.l@example.invalid', cl, 'ADMIN');
    INSERT INTO ctx VALUES ('a', ca::text), ('b', cb::text), ('d', cd::text), ('t', ct::text), ('l', cl::text);
    PERFORM set_config('app.platform_seed', 'on', true);
    INSERT INTO public.company_flags (id_company, is_test) VALUES (ct, true);
    INSERT INTO public.company_issuer_rfcs (id_company, rfc) VALUES (ca, 'AAA010101AAA'), (cb, 'BBB020202BBB'), (cd, 'DDD050505DDD'), (ct, 'TTT030303TTT');
    PERFORM set_config('app.platform_seed', '', true);
END $$;
CREATE FUNCTION pg_temp.co(p_k text) RETURNS integer LANGUAGE sql AS $$ SELECT v::integer FROM ctx WHERE k = p_k $$;

-- A direct INSERT of a row with a given payment method (the CHECK tests); everything else is a valid 104 row.
CREATE FUNCTION pg_temp.direct(p_company integer, p_uuid text, p_emisor text, p_method text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_id uuid;
BEGIN
    INSERT INTO public.agri_sale_invoices (id_company, uuid, emisor_rfc, receptor_rfc, buyer_name, issued_at, stamped_at, subtotal_cents, total_cents, taxes,
        payment_form, payment_method, product_key, unit_code, quantity, unit_price, ticket_ref, ticket_warning,
        source_sha256, original_path, sat_status, registered_by_email)
    VALUES (p_company, p_uuid, p_emisor, 'CCC040404CCC', 'COMPRADOR SINTETICO', public.fn_agri_today_cdmx()::timestamp, public.fn_agri_today_cdmx()::timestamp, 1000000, 1000000,
        '{"traslados":[],"retenciones":[]}'::jsonb, '03', p_method, '50307008', 'KGM', 100, 100, 'D1', false,
        pg_temp.sha(p_uuid), pg_temp.path(p_company, p_uuid), 'VIGENTE', 'admin@example.invalid')
    RETURNING id INTO v_id;
    RETURN v_id;
END $$;

-- Start of the test data: T11 goes back here (inside this transaction only) to have no PPD sale left, without deleting a single row.
SAVEPOINT t11_start;

-- T1. A PPD voucher with FormaPago 99 registers and the real method is stored ---------------------------------------------------------
DO $$
DECLARE ca integer := pg_temp.co('a'); r jsonb; s record; a text := 'admin.a@example.invalid';
BEGIN
    r := pg_temp.reg(ca, a, pg_temp.ppd(pg_temp.vch('C1000000-0000-4000-8000-000000000001', 'AAA010101AAA',
            jsonb_build_array(pg_temp.cn('KGM', '7900.000000', '3.940000', 3112600, 'Fruto fresco de palma (ticket 7001)')), 3112600)));
    PERFORM pg_temp.chk(r ->> 'status' = 'OK', 'T1a a PPD voucher with form 99 registers: ' || r::text);
    SELECT * INTO s FROM public.agri_sale_invoices WHERE id = (r ->> 'sale_id')::uuid;
    PERFORM pg_temp.chk(s.payment_method = 'PPD' AND s.payment_form = '99', 'T1b the real method (PPD) and the form (99) are stored');
    PERFORM pg_temp.chk(s.quantity = 7900 AND s.unit_price = 3.94 AND s.unit_code = 'KGM' AND s.total_cents = 3112600 AND s.subtotal_cents = 3112600 AND s.ticket_ref = '7001'
        AND NOT s.ticket_warning AND s.concept_count = 1 AND s.status = 'ACTIVE' AND s.issued_at::date = public.fn_agri_today_cdmx() - 1, 'T1c every other stored value is as for a PUE sale; the sale date is the voucher date');
    PERFORM pg_temp.chk(r -> 'summary' ->> 'payment_method' = 'PPD' AND r -> 'summary' ->> 'ticket_ref' = '7001' AND (r -> 'summary' ->> 'quantity_kg')::numeric = 7900
        AND (r -> 'summary' ->> 'total_amount')::numeric = 31126.00, 'T1d the answer summary carries the method and keeps its other keys');
    PERFORM pg_temp.chk((SELECT count(*) FROM public.agri_sale_audit WHERE sale_id = s.id AND event = 'REGISTER' AND code = 'OK') = 1, 'T1e one REGISTER audit row');
END $$;

-- T2. PUE still registers and is stored as PUE -------------------------------------------------------------------------------------------
DO $$
DECLARE ca integer := pg_temp.co('a'); r jsonb; a text := 'admin.a@example.invalid';
BEGIN
    r := pg_temp.reg(ca, a, pg_temp.one('C2000000-0000-4000-8000-000000000001', 'AAA010101AAA'));
    PERFORM pg_temp.chk(r ->> 'status' = 'OK' AND r -> 'summary' ->> 'payment_method' = 'PUE'
        AND (SELECT payment_method = 'PUE' AND payment_form = '03' FROM public.agri_sale_invoices WHERE id = (r ->> 'sale_id')::uuid), 'T2a a PUE voucher registers and is stored as PUE');
    -- PUE with a form other than 99 and PPD with a form other than 99: the form is stored as it comes (the SAT form/method pairing is not this procedure's rule)
    r := pg_temp.reg(ca, a, pg_temp.one('C2000000-0000-4000-8000-000000000002', 'AAA010101AAA') || '{"metodoPago":"PPD"}');
    PERFORM pg_temp.chk(r ->> 'status' = 'OK' AND (SELECT payment_method = 'PPD' AND payment_form = '03' FROM public.agri_sale_invoices WHERE id = (r ->> 'sale_id')::uuid),
        'T2b PPD with another form is stored as it comes (no new form rule)');
END $$;

-- T3. Any other method, or none, is refused with PAYMENT_METHOD; the refusal is audited and nothing is stored ----------------------------------
DO $$
DECLARE ca integer := pg_temp.co('a'); a text := 'admin.a@example.invalid'; v jsonb; r jsonb; n0 bigint; n1 bigint;
BEGIN
    v := pg_temp.one('C3000000-0000-4000-8000-000000000001', 'AAA010101AAA');
    SELECT count(*) INTO n0 FROM public.agri_sale_invoices WHERE id_company = ca;
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"metodoPago":"XXX"}') = 'PAYMENT_METHOD', 'T3a an unknown method');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"metodoPago":"PBP"}') = 'PAYMENT_METHOD', 'T3b a method that looks like PPD');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"metodoPago":""}') = 'PAYMENT_METHOD', 'T3c an empty method');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"metodoPago":null}') = 'PAYMENT_METHOD', 'T3d a JSON null method');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v - 'metodoPago') = 'PAYMENT_METHOD', 'T3e a missing method');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"metodoPago":"ppd"}') = 'PAYMENT_METHOD', 'T3f lowercase is not accepted (the parser sends the SAT code as is)');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"metodoPago":" PPD"}') = 'PAYMENT_METHOD', 'T3g a method with a space is not accepted');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"metodoPago":"PPD,PUE"}') = 'PAYMENT_METHOD', 'T3h two methods are not accepted');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"metodoPago":7}') = 'PAYMENT_METHOD', 'T3i a number is not a method');
    SELECT count(*) INTO n1 FROM public.agri_sale_invoices WHERE id_company = ca;
    PERFORM pg_temp.chk(n0 = n1, 'T3j nothing was stored by the refused vouchers');
    r := pg_temp.reg(ca, a, v || '{"metodoPago":"XXX"}');
    PERFORM pg_temp.chk(r ->> 'status' = 'INVALID_VOUCHER' AND r ->> 'reason' = 'PAYMENT_METHOD', 'T3k the answer shape is the same as before');
    PERFORM pg_temp.chk((SELECT count(*) FROM public.agri_sale_audit WHERE id_company = ca AND event = 'REJECT' AND code = 'INVALID_VOUCHER_PAYMENT_METHOD') >= 1, 'T3l the refusal is audited');
END $$;

-- T4. The other voucher rules apply to a PPD voucher exactly as to a PUE one ------------------------------------------------------------------
DO $$
DECLARE ca integer := pg_temp.co('a'); cl integer := pg_temp.co('l'); a text := 'admin.a@example.invalid'; v jsonb;
BEGIN
    v := pg_temp.ppd(pg_temp.one('C4000000-0000-4000-8000-000000000001', 'AAA010101AAA'));
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"moneda":"USD"}') = 'CURRENCY', 'T4a PPD in USD');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"tipoComprobante":"E"}') = 'TIPO', 'T4b PPD of type E');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"formaPago":"X"}') = 'PAYMENT_FORM', 'T4c PPD without a valid form');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || '{"totalCents":1000001}') = 'AMOUNTS_MISMATCH', 'T4d PPD with a total off by one cent');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || jsonb_build_object('conceptos', jsonb_build_array(pg_temp.cn('H87', '100', '100.00', 1000000)))) = 'UNIT', 'T4e PPD with a unit that is not KGM or TNE');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v || jsonb_build_object('fechaEmision', to_char(public.fn_agri_today_cdmx() - 400, 'YYYY-MM-DD') || 'T10:15:00',
            'fechaTimbrado', to_char(public.fn_agri_today_cdmx() - 400, 'YYYY-MM-DD') || 'T10:16:00')) = 'DATE_TOO_OLD', 'T4f PPD older than 365 days');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, pg_temp.ppd(pg_temp.one('C4000000-0000-4000-8000-000000000002', 'BBB020202BBB'))) = 'ISSUER_RFC_MISMATCH', 'T4g PPD with the RFC of another company');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v, 'CANCELADO') = 'SAT_NOT_VALID', 'T4h PPD cancelled at the SAT');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, v, 'NO_ENCONTRADO') = 'SAT_NOT_VALID', 'T4i PPD not found at the SAT in a real company');
    PERFORM pg_temp.chk(pg_temp.reason(ca, 'editor.a@example.invalid', v) = 'FORBIDDEN', 'T4j PPD by an EDITOR');
    PERFORM pg_temp.chk(pg_temp.reason(ca, 'outsider@example.invalid', v) = 'FORBIDDEN', 'T4k PPD by a non-member');
    PERFORM pg_temp.chk(pg_temp.reason(NULL, a, v) = 'FORBIDDEN', 'T4l PPD without a tenant');
    PERFORM pg_temp.chk(pg_temp.reason(cl, 'admin.l@example.invalid', v) = 'NOT_PALM', 'T4m PPD in a livestock company');
    -- the test company: SAT answers that a real company must not skip, a PPD voucher behaves like a PUE one
    PERFORM pg_temp.chk(pg_temp.reason(pg_temp.co('t'), 'admin.t@example.invalid', pg_temp.ppd(pg_temp.one('C4000000-0000-4000-8000-000000000003', 'TTT030303TTT')), 'NO_ENCONTRADO') = 'OK',
        'T4n PPD in the test company with SAT answer NO_ENCONTRADO registers like a PUE one');
    PERFORM pg_temp.chk((SELECT sat_status = 'SKIPPED_TEST' AND payment_method = 'PPD' AND is_test FROM public.agri_sale_invoices WHERE uuid = 'C4000000-0000-4000-8000-000000000003'), 'T4o stored as a test sale with the real method');
END $$;

-- T5. Idempotency per company and tenant isolation, unchanged -------------------------------------------------------------------------------
DO $$
DECLARE ca integer := pg_temp.co('a'); cb integer := pg_temp.co('b'); a text := 'admin.a@example.invalid'; r jsonb; v jsonb; vb jsonb;
BEGIN
    v := pg_temp.ppd(pg_temp.one('C5000000-0000-4000-8000-000000000001', 'AAA010101AAA'));
    r := pg_temp.reg(ca, a, v);
    PERFORM pg_temp.chk(r ->> 'status' = 'OK', 'T5a first load of a PPD voucher');
    r := pg_temp.reg(ca, a, v);
    PERFORM pg_temp.chk(r ->> 'status' = 'ALREADY_REGISTERED' AND r ->> 'sale_id' IS NOT NULL, 'T5b the same PPD voucher again answers ALREADY_REGISTERED');
    PERFORM pg_temp.chk((SELECT count(*) FROM public.agri_sale_invoices WHERE id_company = ca AND uuid = 'C5000000-0000-4000-8000-000000000001') = 1, 'T5c still one row');
    -- the same voucher read back with another method is still the same voucher
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, pg_temp.one('C5000000-0000-4000-8000-000000000001', 'AAA010101AAA')) = 'ALREADY_REGISTERED', 'T5d the same uuid as PUE is the same voucher');
    -- another real company cannot load the voucher UUID held by company A: the generic answer, nothing stored
    vb := pg_temp.ppd(pg_temp.one('C5000000-0000-4000-8000-000000000001', 'BBB020202BBB'));
    r := pg_temp.reg(cb, 'admin.b@example.invalid', vb);
    PERFORM pg_temp.chk(r ->> 'status' = 'DUPLICATE' AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(r) k) = ARRAY['code', 'message', 'status'], 'T5e the same PPD uuid in another real company: generic DUPLICATE');
    PERFORM pg_temp.chk((SELECT count(*) FROM public.agri_sale_invoices WHERE id_company = cb) = 0, 'T5f company B stored nothing');
    -- an administrator of company B cannot register for company A, and company A cannot see B
    PERFORM pg_temp.chk(pg_temp.reason(ca, 'admin.b@example.invalid', pg_temp.ppd(pg_temp.one('C5000000-0000-4000-8000-000000000002', 'AAA010101AAA'))) = 'FORBIDDEN', 'T5g ADMIN of another company');
    r := pg_temp.reg(cb, 'admin.b@example.invalid', pg_temp.ppd(pg_temp.one('C5000000-0000-4000-8000-000000000003', 'BBB020202BBB')));
    PERFORM pg_temp.chk(r ->> 'status' = 'OK' AND (SELECT id_company = cb FROM public.agri_sale_invoices WHERE id = (r ->> 'sale_id')::uuid), 'T5h a PPD sale of B belongs to B');
    PERFORM pg_temp.chk((SELECT count(*) FROM public.vw_agri_sale_list WHERE id_company = ca AND uuid = 'C5000000-0000-4000-8000-000000000003') = 0, 'T5i the sale of B is not in the list of A');
    -- a voided PPD voucher can be loaded again by the same company (112 / 104 rule, unchanged), and the new row keeps the real method
    PERFORM pg_temp.chk(public.sp_agri_void_sale(ca, a, (SELECT id FROM public.agri_sale_invoices WHERE id_company = ca AND uuid = 'C5000000-0000-4000-8000-000000000001' AND status = 'ACTIVE'), 'Loaded by mistake, voided in a test') ->> 'status' = 'OK', 'T5j void a PPD sale');
    r := pg_temp.reg(ca, a, v);
    PERFORM pg_temp.chk(r ->> 'status' = 'OK' AND r -> 'warnings' ? 'previous_sale_voided' AND (SELECT payment_method = 'PPD' FROM public.agri_sale_invoices WHERE id = (r ->> 'sale_id')::uuid), 'T5k after a void the PPD voucher registers again, with the warning');
END $$;

-- T6. PPD works with the 112 shapes: tonnes, several concepts, ticket detail --------------------------------------------------------------------
DO $$
DECLARE ca integer := pg_temp.co('a'); a text := 'admin.a@example.invalid'; r jsonb; s record;
BEGIN
    r := pg_temp.reg(ca, a, pg_temp.ppd(pg_temp.vch('C6000000-0000-4000-8000-000000000001', 'AAA010101AAA', jsonb_build_array(
            pg_temp.cn('TNE', '4.5', '4000.00', 1800000, 'x (ticket 8001)'), pg_temp.cn('TNE', '4.5', '4000.00', 1800000, 'x (ticket 8002)')), 3600000)));
    PERFORM pg_temp.chk(r ->> 'status' = 'OK', 'T6a a PPD voucher with two tonne concepts registers: ' || r::text);
    SELECT * INTO s FROM public.agri_sale_invoices WHERE id = (r ->> 'sale_id')::uuid;
    PERFORM pg_temp.chk(s.payment_method = 'PPD' AND s.concept_count = 2 AND s.quantity = 9000 AND s.unit_code = 'KGM' AND jsonb_array_length(s.ticket_detail) = 2, 'T6b stored as PPD with the kilograms and the detail of 112');
    PERFORM pg_temp.chk((SELECT payment_method = 'PPD' FROM public.vw_agri_sale_ui_list WHERE id = s.id) AND (SELECT payment_method = 'PPD' FROM public.vw_agri_sale_list WHERE id = s.id), 'T6c both list views show the method');
END $$;

-- T7. A PPD sale counts in the balance and the summary exactly like a PUE one (by its voucher date) -------------------------------------------
DO $$
DECLARE cd integer := pg_temp.co('d'); d text := 'admin.d@example.invalid'; t date := public.fn_agri_today_cdmx(); x jsonb; v_id uuid;
BEGIN
    PERFORM pg_temp.chk(pg_temp.reg(cd, d, pg_temp.one('C7000000-0000-4000-8000-000000000001', 'DDD050505DDD', 2)) ->> 'status' = 'OK', 'T7a a PUE sale, two days ago');
    PERFORM pg_temp.chk(pg_temp.reg(cd, d, pg_temp.ppd(pg_temp.one('C7000000-0000-4000-8000-000000000002', 'DDD050505DDD', 2))) ->> 'status' = 'OK', 'T7b a PPD sale, two days ago (same amounts)');
    PERFORM pg_temp.chk(pg_temp.reg(cd, d, pg_temp.ppd(pg_temp.one('C7000000-0000-4000-8000-000000000003', 'DDD050505DDD', 1))) ->> 'status' = 'OK', 'T7c a PPD sale, yesterday');
    x := public.sp_agri_sales_balance(cd, t - 3, t, 'DAY', NULL, NULL, d);
    PERFORM pg_temp.chk((x ->> 'sale_count')::int = 3 AND (x ->> 'total_amount')::numeric = 30000 AND (x ->> 'total_quantity_kg')::numeric = 300, 'T7d the balance counts the PUE and both PPD sales: ' || x::text);
    PERFORM pg_temp.chk((SELECT (e ->> 'sale_count')::int FROM jsonb_array_elements(x -> 'by_period') e WHERE (e ->> 'period_start')::date = t - 2) = 2
        AND (SELECT (e ->> 'sale_count')::int FROM jsonb_array_elements(x -> 'by_period') e WHERE (e ->> 'period_start')::date = t - 1) = 1, 'T7e by period: a PPD sale sits on its voucher date, next to the PUE one');
    PERFORM pg_temp.chk((SELECT sale_count = 2 AND total_amount = 20000 AND total_quantity = 200 FROM public.vw_agri_sale_summary WHERE id_company = cd AND grain = 'DAY' AND period_start = t - 2 AND plantation_id IS NULL AND lot_id IS NULL),
        'T7f the summary view counts the PPD sale like the PUE one on the same day');
    PERFORM pg_temp.chk((SELECT sale_count = 3 AND total_amount = 30000 FROM public.vw_agri_sale_summary WHERE id_company = cd AND grain = 'YEAR' AND period_start = date_trunc('year', t - 2)::date AND plantation_id IS NULL AND lot_id IS NULL)
        OR (SELECT sum(sale_count) = 3 AND sum(total_amount) = 30000 FROM public.vw_agri_sale_summary WHERE id_company = cd AND grain = 'YEAR' AND plantation_id IS NULL AND lot_id IS NULL),
        'T7g the summary view by year');
    PERFORM pg_temp.chk((SELECT count(*) FROM public.vw_agri_sale_list WHERE id_company = cd AND status = 'ACTIVE') = 3 AND (SELECT count(*) FROM public.vw_agri_sale_list WHERE id_company = cd AND payment_method = 'PPD') = 2, 'T7h the list shows the two methods');
    -- voiding a PPD sale takes it out of the balance like any other
    SELECT id INTO v_id FROM public.agri_sale_invoices WHERE id_company = cd AND uuid = 'C7000000-0000-4000-8000-000000000003';
    PERFORM pg_temp.chk(public.sp_agri_void_sale(cd, d, v_id, 'Voided in a test') ->> 'status' = 'OK', 'T7i void the PPD sale of yesterday');
    x := public.sp_agri_sales_balance(cd, t - 3, t, 'DAY', NULL, NULL, d);
    PERFORM pg_temp.chk((x ->> 'sale_count')::int = 2 AND (x ->> 'total_amount')::numeric = 20000, 'T7j the voided PPD sale is out of the balance');
    -- the balance of another company does not include these sales
    PERFORM pg_temp.expect_err(format('SELECT public.sp_agri_sales_balance(%s, NULL, NULL, NULL, NULL, NULL, %L)', cd, 'admin.a@example.invalid'), ARRAY['P0084']);
END $$;

-- T8. The table CHECK: PUE and PPD only -------------------------------------------------------------------------------------------------------------
DO $$
DECLARE ca integer := pg_temp.co('a');
BEGIN
    PERFORM pg_temp.chk(pg_temp.direct(ca, 'C8000000-0000-4000-8000-000000000001', 'AAA010101AAA', 'PPD') IS NOT NULL, 'T8a a direct row with PPD is accepted by the CHECK');
    PERFORM pg_temp.chk(pg_temp.direct(ca, 'C8000000-0000-4000-8000-000000000002', 'AAA010101AAA', 'PUE') IS NOT NULL, 'T8b a direct row with PUE is accepted');
    PERFORM pg_temp.expect_err(format('SELECT pg_temp.direct(%s, %L, %L, %L)', ca, 'C8000000-0000-4000-8000-000000000003', 'AAA010101AAA', 'XXX'), ARRAY['23514']);
    PERFORM pg_temp.expect_err(format('SELECT pg_temp.direct(%s, %L, %L, %L)', ca, 'C8000000-0000-4000-8000-000000000004', 'AAA010101AAA', 'ppd'), ARRAY['23514']);
    PERFORM pg_temp.expect_err(format('SELECT pg_temp.direct(%s, %L, %L, NULL)', ca, 'C8000000-0000-4000-8000-000000000005', 'AAA010101AAA'), ARRAY['23502', '23514']);
    PERFORM pg_temp.chk((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'ck_agri_sale_invoices_method' AND conrelid = 'public.agri_sale_invoices'::regclass)
        = 'CHECK ((payment_method = ANY (ARRAY[''PUE''::text, ''PPD''::text])))', 'T8c the CHECK definition');
    -- the append-only guard still holds for a PPD row (only the ACTIVE -> VOID transition is allowed, made by the void procedure)
    PERFORM pg_temp.expect_err(format('UPDATE public.agri_sale_invoices SET payment_method = %L WHERE uuid = %L', 'PUE', 'C8000000-0000-4000-8000-000000000001'), ARRAY['P0110']);
    PERFORM pg_temp.expect_err(format('DELETE FROM public.agri_sale_invoices WHERE uuid = %L', 'C8000000-0000-4000-8000-000000000001'), ARRAY['P0110']);
END $$;

-- T9. Attributes, text and exposure ---------------------------------------------------------------------------------------------------------------
DO $$
DECLARE v_def text := pg_get_functiondef('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure);
BEGIN
    PERFORM pg_temp.chk((SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'sp_agri_register_sale') = 1, 'T9a exactly one signature');
    PERFORM pg_temp.chk((SELECT count(DISTINCT (p.proowner, coalesce(p.proacl::text, '-'), p.prosecdef, coalesce(p.proconfig::text, '-'), p.prolang, p.provolatile))
        FROM pg_proc p WHERE p.oid IN ('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure, 'public.sp_agri_void_sale(integer,text,uuid,text)'::regprocedure)) = 1,
        'T9b the registration procedure has the owner, ACL and attributes of the void procedure');
    PERFORM pg_temp.chk(v_def NOT LIKE '%disabled%', 'T9c the text does not carry the word of the 104 rollback stub');
    PERFORM pg_temp.chk(v_def LIKE '%NOT IN (''PUE'', ''PPD'')%' AND v_def NOT LIKE '%v_forma, ''PUE''%', 'T9d the method rule and the stored value are the 117 ones');
    PERFORM pg_temp.chk((SELECT count(*) FROM public.crud_models WHERE model_name IN ('agri_sale_invoices', 'agri_sale_audit') AND cardinality(allowed_ops) <> 0) = 0, 'T9e nothing was exposed in crud_models');
    PERFORM pg_temp.chk(NOT EXISTS (SELECT 1 FROM public.agri_sale_audit WHERE code ~ '[0-9A-F]{8}-[0-9A-F]{4}-'), 'T9f the audit trail carries no voucher uuid');
    PERFORM pg_temp.chk((SELECT count(*) FROM public.agri_sale_invoices WHERE payment_method IS DISTINCT FROM 'PUE' AND payment_method IS DISTINCT FROM 'PPD') = 0, 'T9g no row has another method');
END $$;

-- T10 / T11. Rollback and re-apply inside the transaction (skipped under a mutation: the live text is then not a known one) -----------------------------
SELECT :'mutation' = 'none' AS no_mutation \gset
\if :no_mutation
-- T10. The rollback REFUSES while a PPD sale exists (ACTIVE or VOID). Expected: one error "ABORT 117 rollback: N sale(s) with payment method PPD exist", then the
-- aborted transaction is rolled back to the savepoint and nothing has changed.
SELECT (SELECT count(*) FROM public.agri_sale_invoices WHERE payment_method = 'PPD' AND status = 'ACTIVE') > 0 AND (SELECT count(*) FROM public.agri_sale_invoices WHERE payment_method = 'PPD' AND status = 'VOID') > 0 AS ppd_active_and_void \gset
\if :ppd_active_and_void
\else
\echo 'ABORT: the fixtures must hold an ACTIVE and a VOID PPD sale before T10'
\quit
\endif
SELECT md5(pg_get_functiondef('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure)) AS md5_before_rb,
       (SELECT count(*) FROM public.agri_sale_invoices) AS rows_before_rb,
       (SELECT count(*) FROM public.agri_sale_invoices WHERE payment_method = 'PPD') AS ppd_before_rb,
       (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'ck_agri_sale_invoices_method' AND conrelid = 'public.agri_sale_invoices'::regclass) AS ck_before_rb \gset
SELECT set_config('t117.md5', :'md5_before_rb', false) AS a, set_config('t117.rows', :'rows_before_rb', false) AS b, set_config('t117.ppd', :'ppd_before_rb', false) AS c,
       set_config('t117.ck', :'ck_before_rb', false) AS d \gset
SELECT n AS saved_n FROM tcount \gset
SAVEPOINT t10_refusal;
\set ON_ERROR_STOP off
\ir 117_rollback.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT t10_refusal;
UPDATE tcount SET n = :saved_n;
DO $$
BEGIN
    PERFORM pg_temp.chk(md5(pg_get_functiondef('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure)) = current_setting('t117.md5'), 'T10a the refused rollback left the procedure as it was');
    PERFORM pg_temp.chk((SELECT count(*) FROM public.agri_sale_invoices) = current_setting('t117.rows')::bigint AND (SELECT count(*) FROM public.agri_sale_invoices WHERE payment_method = 'PPD') = current_setting('t117.ppd')::bigint, 'T10b no sale was deleted or rewritten');
    PERFORM pg_temp.chk((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'ck_agri_sale_invoices_method' AND conrelid = 'public.agri_sale_invoices'::regclass) = current_setting('t117.ck'), 'T10c the CHECK is as it was');
    PERFORM pg_temp.chk(pg_temp.reason(pg_temp.co('a'), 'admin.a@example.invalid', pg_temp.ppd(pg_temp.one('CA000000-0000-4000-8000-000000000001', 'AAA010101AAA'))) = 'OK', 'T10d PPD still registers after the refused rollback');
END $$;

-- T11. With no PPD sale the rollback goes through and restores the 112 text and the PUE-only CHECK; re-applying restores PPD. The PPD sales of this test are
-- taken out by rolling back to the start of the test data (inside the test transaction only), never by deleting rows.
SELECT n AS saved_n FROM tcount \gset
ROLLBACK TO SAVEPOINT t11_start;
UPDATE tcount SET n = :saved_n;
\ir 117_rollback.sql
DO $$
DECLARE ca integer := pg_temp.co('a'); a text := 'admin.a@example.invalid'; r jsonb;
BEGIN
    PERFORM pg_temp.chk(md5(pg_get_functiondef('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure)) = '83a5d0a7bad97dcfe1372aa4db961d49', 'T11a the rollback restores the exact 112 procedure');
    PERFORM pg_temp.chk((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'ck_agri_sale_invoices_method' AND conrelid = 'public.agri_sale_invoices'::regclass)
        = 'CHECK ((payment_method = ''PUE''::text))', 'T11b the rollback restores the PUE-only CHECK');
    PERFORM pg_temp.chk(pg_temp.reason(ca, a, pg_temp.ppd(pg_temp.one('CB000000-0000-4000-8000-000000000001', 'AAA010101AAA'))) = 'PAYMENT_METHOD', 'T11c after the rollback PPD is refused again');
    r := pg_temp.reg(ca, a, pg_temp.one('CB000000-0000-4000-8000-000000000002', 'AAA010101AAA'));
    PERFORM pg_temp.chk(r ->> 'status' = 'OK' AND (SELECT payment_method = 'PUE' FROM public.agri_sale_invoices WHERE id = (r ->> 'sale_id')::uuid), 'T11d a PUE voucher still registers after the rollback');
    PERFORM pg_temp.expect_err(format('SELECT pg_temp.direct(%s, %L, %L, %L)', ca, 'CB000000-0000-4000-8000-000000000003', 'AAA010101AAA', 'PPD'), ARRAY['23514']);
END $$;
\ir 117_agri_sale_ppd.sql
\ir 117_agri_sale_ppd.sql
DO $$
DECLARE ca integer := pg_temp.co('a'); a text := 'admin.a@example.invalid'; r jsonb;
BEGIN
    PERFORM pg_temp.chk(md5(pg_get_functiondef('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure)) = 'a811a12aa939591a1f65336e6991c4d2', 'T11e re-applying 117 (twice) restores the 117 procedure');
    r := pg_temp.reg(ca, a, pg_temp.ppd(pg_temp.one('CB000000-0000-4000-8000-000000000004', 'AAA010101AAA')));
    PERFORM pg_temp.chk(r ->> 'status' = 'OK' AND (SELECT payment_method = 'PPD' FROM public.agri_sale_invoices WHERE id = (r ->> 'sale_id')::uuid), 'T11f PPD registers again after the re-apply');
    PERFORM pg_temp.chk((SELECT count(*) FROM public.agri_sale_invoices WHERE id_company = ca AND uuid = 'CB000000-0000-4000-8000-000000000001') = 0, 'T11g the refused PPD voucher of T11c left no row');
END $$;
\endif

SELECT '117 TESTS: ' || n || ' assertions passed (mutation=' || :'mutation' || ')' AS result FROM tcount;
ROLLBACK;
