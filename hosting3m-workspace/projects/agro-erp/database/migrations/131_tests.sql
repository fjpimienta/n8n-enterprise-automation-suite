-- 131_tests.sql: LOCAL / throwaway database only. Everything is rolled back.
-- psql -X -v ON_ERROR_STOP=1 -v ranch=LIVESTOCK_COMPANY -v other=ANOTHER_COMPANY -f 131_tests.sql
-- Users, animals and amounts are synthetic. Inside this transaction `other` is treated as a palm company.
\set ON_ERROR_STOP on
BEGIN;
\set embedded true
\ir 131_offline_livestock.sql
\ir 131_offline_livestock.sql
SELECT set_config('t131.a', :'ranch', true) AS a, set_config('t131.b', :'other', true) AS b;
CREATE TEMP TABLE t_id (k text PRIMARY KEY, v uuid) ON COMMIT DROP;
CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM t_id WHERE k = p $$;
CREATE FUNCTION pg_temp.eq(p_label text, p_got anyelement, p_want anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_got, p_want; END IF;
    RAISE NOTICE 'OK %', p_label;
END $$;
CREATE FUNCTION pg_temp.cap(p_company text, p_user text, p_n integer, p_kind text, p_data jsonb, p_accept text DEFAULT '') RETURNS text LANGUAGE sql AS $$
    SELECT concat_ws('|', r->>'status', r->>'code', CASE WHEN (r->>'repeated')::boolean THEN 'repeated' END)
      FROM public.sp_offline_capture(p_company::integer, '00000000-0000-4000-8131-' || lpad(p_n::text, 12, '0'), p_kind, p_data::text, p_accept, p_user) r
$$;
CREATE FUNCTION pg_temp.kg(p text) RETURNS numeric LANGUAGE sql AS $$ SELECT current_weight_kg::numeric FROM public.cattle_livestock WHERE id = pg_temp.id(p) $$;
CREATE FUNCTION pg_temp.animal(p_key text, p_tenant integer, p_n integer, p_cat text, p_status text) RETURNS void LANGUAGE sql AS $$
    WITH x AS (INSERT INTO public.cattle_livestock (tenant_id, rfid_siniiga, business_model, category, current_status, species)
        VALUES (p_tenant, '99131' || lpad(p_n::text, 5, '0'), 'CRIA', p_cat, p_status, 'BOVINO') RETURNING id)
    INSERT INTO t_id SELECT p_key, id FROM x;
$$;
DO $$
DECLARE
    a text := current_setting('t131.a'); b text := current_setting('t131.b');
    ed text := 't131-editor@example.test'; cu text := 't131-customer@example.test'; ad text := 't131-admin@example.test';
    today date := public.fn_agri_today_cdmx();
    we jsonb; he jsonb; ex jsonb; bi jsonb;
BEGIN
    UPDATE public.companys SET industry = 'Agricultura', business_type = NULL WHERE id_company = b::integer;
    INSERT INTO public.users (email, names, password, role, is_active) VALUES (ed, 'T131', 'x', 'EDITOR', true), (cu, 'T131', 'x', 'CUSTOMER', true), (ad, 'T131', 'x', 'ADMIN', true);
    INSERT INTO public.user_companies (email, id_company, role, is_active) VALUES
        (ed, a::integer, 'EDITOR', true), (ed, b::integer, 'EDITOR', true), (cu, a::integer, 'CUSTOMER', true), (ad, a::integer, 'ADMIN', true);
    PERFORM pg_temp.animal('cow', a::integer, 1, 'VACA', 'PREÑADA'), pg_temp.animal('cow2', a::integer, 2, 'VACA', 'ACTIVO'), pg_temp.animal('sold', a::integer, 3, 'VACA', 'VENDIDO'),
            pg_temp.animal('foreign', b::integer, 4, 'VACA', 'ACTIVO');
    we := jsonb_build_object('livestock_id', pg_temp.id('cow'), 'weight_kg', '410.5', 'event_date', today);
    he := jsonb_build_object('livestock_id', pg_temp.id('cow'), 'event_type', 'VACUNACION', 'event_date', today, 'description', 'T131 it''s, "quoted"');
    ex := jsonb_build_object('livestock_id', pg_temp.id('cow'), 'health_event_id', null, 'event_date', today, 'category', 'MEDICINA', 'amount', '131.10', 'quantity', null, 'unit_measure', 'KG', 'description', 'T131');
    bi := jsonb_build_object('livestock_id', pg_temp.id('cow'), 'calf_sex', 'HEMBRA', 'event_date', today - 1, 'birth_weight_kg', '32', 'notes', 'T131');

    -- T1 refused calls write nothing
    PERFORM pg_temp.eq('T1 unknown kind', pg_temp.cap(a, ed, 1, 'LIVESTOCK_SALE', we), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 role, weight', pg_temp.cap(a, cu, 1, 'LIVESTOCK_WEIGHT', we), 'rejected|FORBIDDEN');
    PERFORM pg_temp.eq('T1 role, health', pg_temp.cap(a, cu, 1, 'LIVESTOCK_HEALTH', he), 'rejected|FORBIDDEN');
    PERFORM pg_temp.eq('T1 role, expense', pg_temp.cap(a, cu, 1, 'LIVESTOCK_EXPENSE', ex), 'rejected|FORBIDDEN');
    PERFORM pg_temp.eq('T1 role, birth', pg_temp.cap(a, cu, 1, 'LIVESTOCK_BIRTH', bi), 'rejected|FORBIDDEN');
    PERFORM pg_temp.eq('T1 palm company', pg_temp.cap(b, ed, 1, 'LIVESTOCK_WEIGHT', we || jsonb_build_object('livestock_id', pg_temp.id('foreign'))), 'rejected|P0094');
    PERFORM pg_temp.eq('T1 animal of another company', pg_temp.cap(a, ed, 1, 'LIVESTOCK_WEIGHT', we || jsonb_build_object('livestock_id', pg_temp.id('foreign'))), 'rejected|NOT_FOUND');
    PERFORM pg_temp.eq('T1 birth of another company', pg_temp.cap(a, ed, 1, 'LIVESTOCK_BIRTH', bi || jsonb_build_object('livestock_id', pg_temp.id('foreign'))), 'rejected|NOT_FOUND');
    PERFORM pg_temp.eq('T1 expense of another company', pg_temp.cap(a, ed, 1, 'LIVESTOCK_EXPENSE', ex || jsonb_build_object('livestock_id', pg_temp.id('foreign'))), 'rejected|NOT_FOUND');
    PERFORM pg_temp.eq('T1 no animal', pg_temp.cap(a, ed, 1, 'LIVESTOCK_WEIGHT', we - 'livestock_id'), 'rejected|NOT_FOUND');
    PERFORM pg_temp.eq('T1 bad animal', pg_temp.cap(a, ed, 1, 'LIVESTOCK_WEIGHT', we || '{"livestock_id":"x"}'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 tomorrow', pg_temp.cap(a, ed, 1, 'LIVESTOCK_WEIGHT', we || jsonb_build_object('event_date', today + 1)), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 no weight', pg_temp.cap(a, ed, 1, 'LIVESTOCK_WEIGHT', we - 'weight_kg'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 NaN weight', pg_temp.cap(a, ed, 1, 'LIVESTOCK_WEIGHT', we || '{"weight_kg":"NaN"}'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 huge weight', pg_temp.cap(a, ed, 1, 'LIVESTOCK_WEIGHT', we || '{"weight_kg":"999999999999"}'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 a birth is not a health event', pg_temp.cap(a, ed, 1, 'LIVESTOCK_HEALTH', he || '{"event_type":"PARTO"}'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 palpation without result', pg_temp.cap(a, ed, 1, 'LIVESTOCK_HEALTH', he || '{"event_type":"PALPACION"}'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 amount', pg_temp.cap(a, ed, 1, 'LIVESTOCK_EXPENSE', ex || '{"amount":"0"}'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 category', pg_temp.cap(a, ed, 1, 'LIVESTOCK_EXPENSE', ex || '{"category":" "}'), 'rejected|INVALID');
    PERFORM pg_temp.eq('T1 nothing written', (SELECT count(*) FROM public.offline_capture_ledger WHERE user_email LIKE 't131-%')
        + (SELECT count(*) FROM public.cattle_weight_logs WHERE livestock_id IN (SELECT v FROM t_id)) + (SELECT count(*) FROM public.cattle_health_logs WHERE livestock_id IN (SELECT v FROM t_id))
        + (SELECT count(*) FROM public.cattle_expenses WHERE livestock_id IN (SELECT v FROM t_id)), 0::bigint);

    -- T2 a weigh-in is recorded once; an earlier day never replaces a newer weight
    PERFORM pg_temp.eq('T2 first', pg_temp.cap(a, ed, 2, 'LIVESTOCK_WEIGHT', we || jsonb_build_object('tenant_id', b)), 'recorded');
    PERFORM pg_temp.eq('T2 repeat', pg_temp.cap(a, ed, 2, 'LIVESTOCK_WEIGHT', we || jsonb_build_object('tenant_id', b)), 'recorded|repeated');
    PERFORM pg_temp.eq('T2 same id, other data', pg_temp.cap(a, ed, 2, 'LIVESTOCK_WEIGHT', we), 'rejected|ID_REUSED');
    PERFORM pg_temp.eq('T2 one row, own day', (SELECT string_agg(concat_ws('|', weight_kg, log_date::date, source_device), ',') FROM public.cattle_weight_logs WHERE livestock_id = pg_temp.id('cow')),
        '410.50|' || today || '|CAPTURA_MANUAL');
    PERFORM pg_temp.eq('T2 current weight', pg_temp.kg('cow'), 410.5);
    PERFORM pg_temp.eq('T2 earlier day', pg_temp.cap(a, ed, 3, 'LIVESTOCK_WEIGHT', we || jsonb_build_object('weight_kg', '390', 'event_date', today - 5)), 'recorded');
    PERFORM pg_temp.eq('T2 the newer weight stays', pg_temp.kg('cow'), 410.5);
    PERFORM pg_temp.eq('T2 same day, another weight', pg_temp.cap(a, ed, 4, 'LIVESTOCK_WEIGHT', we || '{"weight_kg":"412"}'), 'recorded');
    PERFORM pg_temp.eq('T2 last one of the day wins', pg_temp.kg('cow'), 412::numeric);
    PERFORM pg_temp.eq('T2 equal asks', pg_temp.cap(a, ad, 5, 'LIVESTOCK_WEIGHT', we || '{"weight_kg":"412.00"}'), 'confirm|POSSIBLE_DUPLICATE');
    PERFORM pg_temp.eq('T2 accepted', pg_temp.cap(a, ad, 5, 'LIVESTOCK_WEIGHT', we || '{"weight_kg":"412.00"}', 'POSSIBLE_DUPLICATE'), 'recorded');
    PERFORM pg_temp.eq('T2 31 days', pg_temp.cap(a, ed, 6, 'LIVESTOCK_WEIGHT', we || jsonb_build_object('event_date', today - 31)), 'confirm|OLD_DATE');
    PERFORM pg_temp.eq('T2 sold animal asks', pg_temp.cap(a, ed, 7, 'LIVESTOCK_WEIGHT', we || jsonb_build_object('livestock_id', pg_temp.id('sold'))), 'confirm|ANIMAL_LEFT');
    PERFORM pg_temp.eq('T2 sold animal accepted', pg_temp.cap(a, ed, 7, 'LIVESTOCK_WEIGHT', we || jsonb_build_object('livestock_id', pg_temp.id('sold')), 'ANIMAL_LEFT'), 'recorded');
    PERFORM pg_temp.eq('T2 the status stays', (SELECT current_status::text FROM public.cattle_livestock WHERE id = pg_temp.id('sold')), 'VENDIDO');
    -- The rule also covers the other channels: the agent stores the UTC instant, the panel the day at 00:00.
    INSERT INTO public.cattle_weight_logs (livestock_id, weight_kg, log_date, source_device) VALUES (pg_temp.id('cow2'), 300, now() AT TIME ZONE 'UTC', 'AI_Agent');
    INSERT INTO public.cattle_weight_logs (livestock_id, weight_kg, log_date, source_device) VALUES (pg_temp.id('cow2'), 280, today - 1, 'CAPTURA_MANUAL');
    PERFORM pg_temp.eq('T2 agent today, panel yesterday', pg_temp.kg('cow2'), 300::numeric);
    INSERT INTO public.cattle_weight_logs (livestock_id, weight_kg, log_date, source_device) VALUES (pg_temp.id('cow2'), 305, today, 'CAPTURA_MANUAL');
    PERFORM pg_temp.eq('T2 agent today, panel later today', pg_temp.kg('cow2'), 305::numeric);
    -- A weigh-in dated after today (typing error in the online form) does not freeze the current weight.
    INSERT INTO public.cattle_weight_logs (livestock_id, weight_kg, log_date, source_device) VALUES (pg_temp.id('cow2'), 999, today + 365, 'CAPTURA_MANUAL');
    PERFORM pg_temp.eq('T2 today after a future one', pg_temp.cap(a, ed, 8, 'LIVESTOCK_WEIGHT', we || jsonb_build_object('livestock_id', pg_temp.id('cow2'), 'weight_kg', '306')), 'recorded');
    PERFORM pg_temp.eq('T2 a future one does not freeze the weight', pg_temp.kg('cow2'), 306::numeric);
    INSERT INTO public.cattle_weight_logs (livestock_id, weight_kg, log_date, source_device) VALUES (pg_temp.id('cow2'), 281, today - 1, 'CAPTURA_MANUAL');
    PERFORM pg_temp.eq('T2 yesterday is still an earlier day', pg_temp.kg('cow2'), 306::numeric);

    -- T3 health events
    PERFORM pg_temp.eq('T3 vaccine', pg_temp.cap(a, ed, 10, 'LIVESTOCK_HEALTH', he), 'recorded');
    PERFORM pg_temp.eq('T3 repeat', pg_temp.cap(a, ed, 10, 'LIVESTOCK_HEALTH', he), 'recorded|repeated');
    PERFORM pg_temp.eq('T3 equal asks', pg_temp.cap(a, ed, 11, 'LIVESTOCK_HEALTH', he), 'confirm|POSSIBLE_DUPLICATE');
    PERFORM pg_temp.eq('T3 another vaccine', pg_temp.cap(a, ed, 11, 'LIVESTOCK_HEALTH', he || '{"description":"T131 b"}'), 'recorded');
    PERFORM pg_temp.eq('T3 palpation', pg_temp.cap(a, ed, 12, 'LIVESTOCK_HEALTH', he || '{"event_type":"PALPACION","resultado":"PREÑADA","dias_gestacion":120,"condicion_utero":"UNE","ovario_afectado":"OI"}'), 'recorded');
    PERFORM pg_temp.eq('T3 palpation data', (SELECT medicines_json FROM public.cattle_health_logs WHERE livestock_id = pg_temp.id('cow') AND event_type = 'PALPACION'),
        '{"resultado":"PREÑADA","dias_gestacion":120,"condicion_utero":"UNE","ovario_afectado":"OI"}'::jsonb);
    PERFORM pg_temp.eq('T3 second palpation of the day asks', pg_temp.cap(a, ed, 13, 'LIVESTOCK_HEALTH', he || '{"event_type":"PALPACION","resultado":"VACIA","dias_gestacion":0}'), 'confirm|POSSIBLE_DUPLICATE');
    PERFORM pg_temp.eq('T3 sold animal asks', pg_temp.cap(a, ed, 14, 'LIVESTOCK_HEALTH', he || jsonb_build_object('livestock_id', pg_temp.id('sold'))), 'confirm|ANIMAL_LEFT');

    -- T4 expenses
    PERFORM pg_temp.eq('T4 first', pg_temp.cap(a, ed, 20, 'LIVESTOCK_EXPENSE', ex), 'recorded');
    PERFORM pg_temp.eq('T4 repeat', pg_temp.cap(a, ed, 20, 'LIVESTOCK_EXPENSE', ex), 'recorded|repeated');
    PERFORM pg_temp.eq('T4 equal asks', pg_temp.cap(a, ad, 21, 'LIVESTOCK_EXPENSE', ex || '{"category":"medicina"}'), 'confirm|POSSIBLE_DUPLICATE');
    PERFORM pg_temp.eq('T4 general', pg_temp.cap(a, ed, 22, 'LIVESTOCK_EXPENSE', ex || '{"livestock_id":null}'), 'recorded');
    PERFORM pg_temp.eq('T4 saved', (SELECT string_agg(concat_ws('|', tenant_id, amount, expense_date, category), ',') FROM public.cattle_expenses WHERE livestock_id = pg_temp.id('cow')), concat_ws('|', a, '131.10', today, 'MEDICINA'));
    PERFORM pg_temp.eq('T4 event of another animal', pg_temp.cap(a, ed, 23, 'LIVESTOCK_EXPENSE', ex || jsonb_build_object('amount', '9', 'livestock_id', pg_temp.id('cow2'),
        'health_event_id', (SELECT id FROM public.cattle_health_logs WHERE livestock_id = pg_temp.id('cow') LIMIT 1))), 'rejected|NOT_FOUND');
    PERFORM pg_temp.eq('T4 event without its animal', pg_temp.cap(a, ed, 23, 'LIVESTOCK_EXPENSE', ex || jsonb_build_object('amount', '9', 'livestock_id', null,
        'health_event_id', (SELECT id FROM public.cattle_health_logs WHERE livestock_id = pg_temp.id('cow') LIMIT 1))), 'rejected|NOT_FOUND');
    PERFORM pg_temp.eq('T4 event of the animal', pg_temp.cap(a, ed, 23, 'LIVESTOCK_EXPENSE', ex || jsonb_build_object('amount', '9',
        'health_event_id', (SELECT id FROM public.cattle_health_logs WHERE livestock_id = pg_temp.id('cow') LIMIT 1))), 'recorded');
    PERFORM pg_temp.eq('T4 no amount in the ledger', (SELECT string_agg(k, ',') FROM public.offline_capture_ledger l, jsonb_object_keys(l.result) k WHERE l.capture_id::text LIKE '%-000000000020' AND l.user_email = ed), 'expense_id');

    -- T5 births
    PERFORM pg_temp.eq('T5 no sex', pg_temp.cap(a, ed, 30, 'LIVESTOCK_BIRTH', bi - 'calf_sex'), 'rejected|BAD_SEX');
    PERFORM pg_temp.eq('T5 first', pg_temp.cap(a, ed, 30, 'LIVESTOCK_BIRTH', bi), 'recorded');
    PERFORM pg_temp.eq('T5 repeat', pg_temp.cap(a, ed, 30, 'LIVESTOCK_BIRTH', bi), 'recorded|repeated');
    PERFORM pg_temp.eq('T5 another calf asks', pg_temp.cap(a, ed, 31, 'LIVESTOCK_BIRTH', bi || '{"calf_sex":"MACHO"}'), 'confirm|POSSIBLE_DUPLICATE');
    PERFORM pg_temp.eq('T5 one calf', (SELECT count(*) FROM public.cattle_livestock WHERE mother_id = pg_temp.id('cow')), 1::bigint);
    PERFORM pg_temp.eq('T5 twin accepted', pg_temp.cap(a, ed, 31, 'LIVESTOCK_BIRTH', bi || '{"calf_sex":"MACHO"}', 'POSSIBLE_DUPLICATE'), 'recorded');
    PERFORM pg_temp.eq('T5 two calves', (SELECT count(*) FROM public.cattle_livestock WHERE mother_id = pg_temp.id('cow')), 2::bigint);
    -- Equal twin a moment later: 087 skips it, so the server has to ask. Nothing is written until the user confirms.
    PERFORM pg_temp.eq('T5 equal twin asks', pg_temp.cap(a, ed, 32, 'LIVESTOCK_BIRTH', bi), 'confirm|POSSIBLE_DUPLICATE');
    PERFORM pg_temp.eq('T5 equal twin, nothing written yet', (SELECT count(*) FROM public.cattle_livestock WHERE mother_id = pg_temp.id('cow'))
        + (SELECT count(*) FROM public.offline_capture_ledger WHERE user_email = ed AND capture_id::text LIKE '%-000000000032'), 2::bigint);
    PERFORM pg_temp.eq('T5 equal twin accepted', pg_temp.cap(a, ed, 32, 'LIVESTOCK_BIRTH', bi, 'POSSIBLE_DUPLICATE'), 'recorded');
    PERFORM pg_temp.eq('T5 equal twin repeated', pg_temp.cap(a, ed, 32, 'LIVESTOCK_BIRTH', bi, 'POSSIBLE_DUPLICATE'), 'recorded|repeated');
    PERFORM pg_temp.eq('T5 three calves', (SELECT count(*) FROM public.cattle_livestock WHERE mother_id = pg_temp.id('cow')), 3::bigint);
    PERFORM pg_temp.eq('T5 calf and dam', (SELECT concat_ws('|', count(*) FILTER (WHERE c.tenant_id = a::integer), min(c.birth_date), (SELECT current_status FROM public.cattle_livestock WHERE id = pg_temp.id('cow')))
        FROM public.cattle_livestock c WHERE c.mother_id = pg_temp.id('cow')), concat_ws('|', 3, today - 1, 'VACÍA'));
    PERFORM pg_temp.eq('T5 other company untouched', (SELECT count(*) FROM public.cattle_weight_logs WHERE livestock_id = pg_temp.id('foreign')), 0::bigint);
END $$;
\ir 131_rollback.sql
DO $$
BEGIN
    PERFORM pg_temp.eq('T6 livestock refused after the rollback', pg_temp.cap(current_setting('t131.a'), 't131-editor@example.test', 40, 'LIVESTOCK_WEIGHT',
        jsonb_build_object('livestock_id', pg_temp.id('cow'), 'weight_kg', '1', 'event_date', public.fn_agri_today_cdmx())), 'rejected|INVALID');
    INSERT INTO public.cattle_weight_logs (livestock_id, weight_kg, log_date) VALUES (pg_temp.id('cow2'), 250, public.fn_agri_today_cdmx() - 9);
    PERFORM pg_temp.eq('T6 the old trigger is back', pg_temp.kg('cow2'), 250::numeric);
END $$;
\ir 131_offline_livestock.sql
DO $$
BEGIN
    INSERT INTO public.cattle_weight_logs (livestock_id, weight_kg, log_date) VALUES (pg_temp.id('cow2'), 251, public.fn_agri_today_cdmx() - 9);
    PERFORM pg_temp.eq('T6 applied again', pg_temp.kg('cow2'), 250::numeric);
    RAISE NOTICE '131 tests: ALL OK';
END $$;
ROLLBACK;
