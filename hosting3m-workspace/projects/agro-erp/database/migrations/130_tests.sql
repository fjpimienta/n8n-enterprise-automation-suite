-- 130_tests.sql: LOCAL / throwaway database only. Everything is rolled back.
-- psql -X -v ON_ERROR_STOP=1 -v palm=PALM_COMPANY -v other=OTHER_COMPANY -f 130_tests.sql
-- Users, plantations and amounts are synthetic. `other` may be of any domain: inside this transaction it is treated as another palm company.
\set ON_ERROR_STOP on
BEGIN;
\set embedded true
\ir 130_offline_capture.sql
\ir 130_offline_capture.sql
SELECT set_config('t130.a', :'palm', true) AS a, set_config('t130.b', :'other', true) AS b;
CREATE TEMP TABLE t_id (k text PRIMARY KEY, v text) ON COMMIT DROP;
CREATE FUNCTION pg_temp.id(p text) RETURNS text LANGUAGE sql AS $$ SELECT v FROM t_id WHERE k = p $$;
CREATE FUNCTION pg_temp.eq(p_label text, p_got anyelement, p_want anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_got, p_want; END IF;
    RAISE NOTICE 'OK %', p_label;
END $$;
-- status|code of one call
CREATE FUNCTION pg_temp.cap(p_company text, p_user text, p_n integer, p_kind text, p_data jsonb, p_accept text DEFAULT '') RETURNS text LANGUAGE sql AS $$
    SELECT concat_ws('|', r->>'status', r->>'code', CASE WHEN (r->>'repeated')::boolean THEN 'repeated' END)
      FROM public.sp_offline_capture(p_company::integer, '00000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'), p_kind, p_data::text, p_accept, p_user) r
$$;
DO $$
DECLARE
    a text := current_setting('t130.a'); b text := current_setting('t130.b');
    ed text := 't130-editor@example.test'; cu text := 't130-customer@example.test'; ow text := 't130-owner@example.test';
    today date := public.fn_agri_today_cdmx();
    c text; v_p uuid; v_l uuid; v_r uuid;
    ex jsonb; ce jsonb; n bigint;
BEGIN
    UPDATE public.companys SET industry = 'Agricultura' WHERE id_company IN (a::integer, b::integer);
    INSERT INTO public.users (email, names, password, role, is_active) VALUES (ed, 'T130', 'x', 'EDITOR', true), (cu, 'T130', 'x', 'CUSTOMER', true), (ow, 'T130', 'x', 'EDITOR', true);
    INSERT INTO public.user_companies (email, id_company, role, is_active) VALUES
        (ed, a::integer, 'EDITOR', true), (ed, b::integer, 'EDITOR', true), (cu, a::integer, 'CUSTOMER', true), (ow, a::integer, 'OWNER', true), (ow, b::integer, 'OWNER', false);
    FOREACH c IN ARRAY ARRAY[a, b] LOOP
        INSERT INTO public.agri_plantations (id_company, plantation_code, plantation_name, total_area_ha, tenure) VALUES (c::integer, 'T130', 'T130', 10, 'PROPIA') RETURNING id INTO v_p;
        INSERT INTO public.agri_lots (id_company, plantation_id, lot_code, area_ha) VALUES (c::integer, v_p, 'T130', 5) RETURNING id INTO v_l;
        PERFORM public.sp_agri_bulk_create_rows(c::integer, v_l, 1, 2, 20, CASE WHEN c = a THEN ow ELSE ed END) WHERE c = a;
        IF c = b THEN
            UPDATE public.user_companies SET role = 'OWNER' WHERE email = ed AND id_company = b::integer;
            PERFORM public.sp_agri_bulk_create_rows(c::integer, v_l, 1, 1, 20, ed);
        END IF;
        SELECT id INTO v_r FROM public.agri_rows WHERE lot_id = v_l AND row_number = 1;
        INSERT INTO t_id VALUES ('p' || (c = a)::int, v_p::text), ('l' || (c = a)::int, v_l::text), ('r' || (c = a)::int, v_r::text),
            ('c' || (c = a)::int, (SELECT id::text FROM public.agri_expense_categories WHERE id_company = c::integer AND is_active ORDER BY sort_order LIMIT 1));
    END LOOP;
    ex := jsonb_build_object('plantation_id', pg_temp.id('p1'), 'lot_id', pg_temp.id('l1'), 'category_id', pg_temp.id('c1'), 'expense_date', today, 'amount', '500.10',
        'quantity', null, 'unit_code', null, 'supplier_name', null, 'description', 'T130 it''s, "quoted"', 'is_invoiced', false, 'invoice_folio', null);
    ce := jsonb_build_object('row_id', pg_temp.id('r1'), 'alive_plants', 18, 'base_alive', 20, 'reason', 'CENSO', 'census_date', today - 2, 'notes', null, 'planting_positions', null);

    -- T1 refused calls write nothing
    PERFORM pg_temp.eq('T1 bad id', public.sp_offline_capture(a::integer, 'x', 'PALM_EXPENSE', ex::text, '', ed)->>'code', 'INVALID');
    PERFORM pg_temp.eq('T1 bad kind', pg_temp.cap(a, ed, 1, 'SALE', ex), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 no kind', pg_temp.cap(a, ed, 1, NULL, ex), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 no payload', pg_temp.cap(a, ed, 1, 'PALM_EXPENSE', NULL), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 list payload', pg_temp.cap(a, ed, 1, 'PALM_EXPENSE', '[]'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 not json', public.sp_offline_capture(a::integer, gen_random_uuid()::text, 'PALM_EXPENSE', '{', '', ed)->>'code', 'INVALID');
    PERFORM pg_temp.eq('T1 bad number', pg_temp.cap(a, ed, 1, 'PALM_EXPENSE', ex || '{"amount":"abc"}'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 no amount', pg_temp.cap(a, ed, 1, 'PALM_EXPENSE', ex - 'amount'), 'rejected|P0092');
    PERFORM pg_temp.eq('T1 no date', pg_temp.cap(a, ed, 1, 'PALM_EXPENSE', ex - 'expense_date'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 future', pg_temp.cap(a, ed, 1, 'PALM_EXPENSE', ex || jsonb_build_object('expense_date', today + 1)), 'rejected|P0083');
    PERFORM pg_temp.eq('T1 unknown user', pg_temp.cap(a, 't130-none@example.test', 1, 'PALM_EXPENSE', ex), 'rejected|FORBIDDEN');
    PERFORM pg_temp.eq('T1 no user', pg_temp.cap(a, NULL, 1, 'PALM_EXPENSE', ex), 'rejected|FORBIDDEN');
    PERFORM pg_temp.eq('T1 inactive membership', pg_temp.cap(b, ow, 1, 'PALM_EXPENSE', ex), 'rejected|FORBIDDEN');
    PERFORM pg_temp.eq('T1 role cannot capture', pg_temp.cap(a, cu, 1, 'PALM_EXPENSE', ex), 'rejected|P0084');
    PERFORM pg_temp.eq('T1 role cannot count', pg_temp.cap(a, cu, 1, 'PALM_CENSUS', ce), 'rejected|P0084');
    PERFORM pg_temp.eq('T1 nothing written', (SELECT count(*) FROM public.agri_expenses WHERE id_company = a::integer AND description LIKE 'T130%')
        + (SELECT count(*) FROM public.offline_capture_ledger WHERE user_email LIKE 't130-%'), 0::bigint);

    -- T2 ids of another company never pass, and the payload cannot choose the company
    PERFORM pg_temp.eq('T2 plantation of another company', pg_temp.cap(a, ed, 2, 'PALM_EXPENSE', ex || jsonb_build_object('plantation_id', pg_temp.id('p0'), 'lot_id', null)), 'rejected|P0080');
    PERFORM pg_temp.eq('T2 category of another company', pg_temp.cap(a, ed, 2, 'PALM_EXPENSE', ex || jsonb_build_object('category_id', pg_temp.id('c0'))), 'rejected|P0080');
    PERFORM pg_temp.eq('T2 row of another company', pg_temp.cap(a, ed, 2, 'PALM_CENSUS', ce || jsonb_build_object('row_id', pg_temp.id('r0'))), 'rejected|P0080');
    PERFORM pg_temp.eq('T2 company in the payload is ignored', pg_temp.cap(a, ed, 2, 'PALM_EXPENSE', ex || jsonb_build_object('id_company', b, 'tenant_id', b, 'amount', '1.00')), 'recorded');
    PERFORM pg_temp.eq('T2 other company untouched', (SELECT count(*) FROM public.agri_expenses WHERE id_company = b::integer AND description LIKE 'T130%'), 0::bigint);

    -- T3 an expense is recorded once, whatever the repeats
    PERFORM pg_temp.eq('T3 first', pg_temp.cap(a, ed, 3, 'PALM_EXPENSE', ex), 'recorded');
    PERFORM pg_temp.eq('T3 repeat', pg_temp.cap(a, upper(ed), 3, 'PALM_EXPENSE', ex), 'recorded|repeated');
    PERFORM pg_temp.eq('T3 same id, other data', pg_temp.cap(a, ed, 3, 'PALM_EXPENSE', ex || '{"amount":"501.00"}'), 'rejected|ID_REUSED');
    SELECT count(*) INTO n FROM public.agri_expenses WHERE id_company = a::integer AND amount = 500.10 AND description LIKE 'T130%';
    PERFORM pg_temp.eq('T3 one row', n, 1::bigint);
    PERFORM pg_temp.eq('T3 actor and date', (SELECT reported_by_email || expense_date FROM public.agri_expenses WHERE id_company = a::integer AND amount = 500.10 AND description LIKE 'T130%'), ed || today);
    PERFORM pg_temp.eq('T3 no amount in the ledger', (SELECT (l.result::text || l.accepted) LIKE '%500%' AND l.result->>'expense_id' NOT LIKE '%500%' FROM public.offline_capture_ledger l WHERE capture_id::text LIKE '%0003' AND user_email = ed), false);

    -- T4 an equal expense asks, from any user; accepted, it is recorded
    PERFORM pg_temp.eq('T4 asks', pg_temp.cap(a, ow, 4, 'PALM_EXPENSE', ex), 'confirm|POSSIBLE_DUPLICATE');
    PERFORM pg_temp.eq('T4 another answer is not enough', pg_temp.cap(a, ow, 4, 'PALM_EXPENSE', ex, 'OLD_DATE'), 'confirm|POSSIBLE_DUPLICATE');
    PERFORM pg_temp.eq('T4 accepted', pg_temp.cap(a, ow, 4, 'PALM_EXPENSE', ex, 'old_date, possible_duplicate'), 'recorded');
    PERFORM pg_temp.eq('T4 other lot does not ask', pg_temp.cap(a, ed, 5, 'PALM_EXPENSE', ex || '{"lot_id":null}'), 'recorded');

    -- T5 old dates ask
    PERFORM pg_temp.eq('T5 30 days', pg_temp.cap(a, ed, 6, 'PALM_EXPENSE', ex || jsonb_build_object('expense_date', today - 30)), 'recorded');
    PERFORM pg_temp.eq('T5 31 days', pg_temp.cap(a, ed, 7, 'PALM_EXPENSE', ex || jsonb_build_object('expense_date', today - 31)), 'confirm|OLD_DATE');
    PERFORM pg_temp.eq('T5 accepted', pg_temp.cap(a, ed, 7, 'PALM_EXPENSE', ex || jsonb_build_object('expense_date', today - 31), 'OLD_DATE'), 'recorded');

    -- T6 a count is recorded once, with its own day in the history
    PERFORM pg_temp.eq('T6 first', pg_temp.cap(a, ed, 10, 'PALM_CENSUS', ce), 'recorded');
    PERFORM pg_temp.eq('T6 repeat', pg_temp.cap(a, ed, 10, 'PALM_CENSUS', ce), 'recorded|repeated');
    PERFORM pg_temp.eq('T6 row', (SELECT alive_plants || '|' || last_census_date FROM public.agri_rows WHERE id = pg_temp.id('r1')::uuid), '18|' || (today - 2));
    PERFORM pg_temp.eq('T6 history', (SELECT string_agg(reason || new_alive || coalesce(census_date::text, '-'), ',' ORDER BY new_alive DESC) FROM public.agri_row_census_history WHERE row_id = pg_temp.id('r1')::uuid), 'ALTA20-,CENSO18' || (today - 2));

    -- T7 a late count never replaces a newer one by itself
    PERFORM public.sp_agri_record_row_census(a::integer, pg_temp.id('r1')::uuid, 15, 'PERDIDA', today, NULL, ow);
    PERFORM pg_temp.eq('T7 older day asks', pg_temp.cap(a, ed, 11, 'PALM_CENSUS', ce || jsonb_build_object('alive_plants', 17, 'base_alive', 15, 'census_date', today - 1)), 'confirm|COUNT_CHANGED');
    PERFORM pg_temp.eq('T7 changed since the copy asks', pg_temp.cap(a, ed, 12, 'PALM_CENSUS', ce || jsonb_build_object('alive_plants', 17, 'base_alive', 18, 'census_date', today)), 'confirm|COUNT_CHANGED');
    PERFORM pg_temp.eq('T7 row untouched', (SELECT alive_plants FROM public.agri_rows WHERE id = pg_temp.id('r1')::uuid), 15);
    PERFORM pg_temp.eq('T7 same number does not ask', pg_temp.cap(a, ed, 13, 'PALM_CENSUS', ce || jsonb_build_object('alive_plants', 15, 'census_date', today - 1)), 'recorded');
    PERFORM pg_temp.eq('T7 confirmed count keeps its day', (SELECT max(census_date) FROM public.agri_row_census_history WHERE row_id = pg_temp.id('r1')::uuid AND previous_alive = 15 AND new_alive = 15), today - 1);
    PERFORM pg_temp.eq('T7 accepted', pg_temp.cap(a, ed, 11, 'PALM_CENSUS', ce || jsonb_build_object('alive_plants', 17, 'base_alive', 15, 'census_date', today - 1), 'COUNT_CHANGED'), 'recorded');
    PERFORM pg_temp.eq('T7 the newest day stays', (SELECT alive_plants || '|' || last_census_date FROM public.agri_rows WHERE id = pg_temp.id('r1')::uuid), '17|' || today);
    PERFORM pg_temp.eq('T7 too many plants', pg_temp.cap(a, ed, 14, 'PALM_CENSUS', ce || jsonb_build_object('alive_plants', 21, 'base_alive', 17, 'census_date', today)), 'rejected|P0087');
    PERFORM pg_temp.eq('T7 EDITOR cannot change positions', pg_temp.cap(a, ed, 14, 'PALM_CENSUS', ce || jsonb_build_object('alive_plants', 17, 'base_alive', 17, 'census_date', today, 'planting_positions', 22)), 'rejected|P0084');
    PERFORM pg_temp.eq('T7 a rejected record can be corrected with its id', pg_temp.cap(a, ed, 14, 'PALM_CENSUS', ce || jsonb_build_object('alive_plants', 16, 'base_alive', 17, 'census_date', today)), 'recorded');

    -- T8 the same id of another user or company is another record
    PERFORM pg_temp.eq('T8 another user', pg_temp.cap(a, ow, 3, 'PALM_EXPENSE', ex || '{"amount":"7.00"}'), 'recorded');
    PERFORM pg_temp.eq('T8 another company', pg_temp.cap(b, ed, 3, 'PALM_CENSUS', ce || jsonb_build_object('row_id', pg_temp.id('r0'))), 'recorded');

    -- T9 inactive parents
    UPDATE public.agri_lots SET is_active = false WHERE id = pg_temp.id('l1')::uuid;
    PERFORM pg_temp.eq('T9 inactive lot, expense', pg_temp.cap(a, ed, 15, 'PALM_EXPENSE', ex || '{"amount":"8.00"}'), 'rejected|P0081');
    PERFORM pg_temp.eq('T9 inactive lot, count', pg_temp.cap(a, ed, 16, 'PALM_CENSUS', ce || jsonb_build_object('base_alive', 16, 'census_date', today)), 'rejected|P0081');
    UPDATE public.agri_lots SET is_active = true WHERE id = pg_temp.id('l1')::uuid;
    PERFORM pg_temp.eq('T9 gateway', (SELECT string_agg(model_name || allowed_ops::text || allowed_roles_insert, ' ' ORDER BY model_name) FROM public.crud_models WHERE model_name LIKE 'offline\_capture%'),
        'offline_capture{INSERT}ADMIN,OWNER,EDITOR offline_capture_ledger{}NONE');
END $$;
-- T10 rollback: records are refused, the online count works as before and nothing is lost
\ir 130_rollback.sql
DO $$
BEGIN
    BEGIN
        PERFORM pg_temp.cap(current_setting('t130.a'), 't130-editor@example.test', 3, 'PALM_EXPENSE', '{}');
        RAISE EXCEPTION 'FAIL T10: still active';
    EXCEPTION WHEN SQLSTATE 'P0084' THEN RAISE NOTICE 'OK T10 refused'; END;
    PERFORM public.sp_agri_record_row_census(current_setting('t130.a')::integer, pg_temp.id('r1')::uuid, 12, 'CENSO', NULL, NULL, 't130-owner@example.test');
    PERFORM pg_temp.eq('T10 online count', (SELECT alive_plants FROM public.agri_rows WHERE id = pg_temp.id('r1')::uuid), 12);
    PERFORM pg_temp.eq('T10 ledger kept', (SELECT count(*) > 0 FROM public.offline_capture_ledger WHERE user_email LIKE 't130-%'), true);
END $$;
\ir 130_offline_capture.sql
SELECT pg_temp.eq('T10 applied again', (public.sp_offline_capture(:palm, '00000000-0000-4000-8000-000000000010', 'PALM_CENSUS',
    jsonb_build_object('row_id', pg_temp.id('r1'), 'alive_plants', 18, 'base_alive', 20, 'reason', 'CENSO', 'census_date', public.fn_agri_today_cdmx() - 2, 'notes', null, 'planting_positions', null)::text,
    '', 't130-editor@example.test')->>'repeated'), 'true');
DO $$ BEGIN RAISE NOTICE '130 tests: ALL OK'; END $$;
ROLLBACK;
