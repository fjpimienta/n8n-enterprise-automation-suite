-- 128_tests.sql: LOCAL / throwaway database only. Everything is rolled back.
-- psql -X -v ON_ERROR_STOP=1 -v tenant=COMPANY -v other=OTHER_COMPANY -f 128_tests.sql
-- Both companies must be active and not palm. Users, animals and births are synthetic.
\set ON_ERROR_STOP on
BEGIN;
\set embedded true
\ir 128_panel_birth.sql
\ir 128_panel_birth.sql
SELECT set_config('t128.a', :'tenant', true) AS a, set_config('t128.b', :'other', true) AS b;
CREATE FUNCTION pg_temp.eq(p_label text, p_got anyelement, p_want anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_got, p_want; END IF;
    RAISE NOTICE 'OK %', p_label;
END $$;
CREATE FUNCTION pg_temp.animal(p_tenant integer, p_n integer, p_cat text, p_status text, p_species text DEFAULT 'BOVINO') RETURNS uuid LANGUAGE sql AS $$
    INSERT INTO public.cattle_livestock (tenant_id, rfid_siniiga, business_model, category, current_status, species)
    VALUES (p_tenant, '99128' || lpad(p_n::text, 5, '0'), 'CRIA', p_cat, p_status, p_species) RETURNING id;
$$;
DO $$
DECLARE
    a integer := current_setting('t128.a')::integer;
    b integer := current_setting('t128.b')::integer;
    d text := public.fn_repro_today()::text;
    v_cow uuid; v_ewe uuid; v_bull uuid; v_sold uuid; v_foreign uuid; r jsonb; c record;
    ed text := 't128-editor@example.test';
BEGIN
    INSERT INTO public.users (email, names, password, role, is_active) VALUES
        (ed, 'T128', 'x', 'EDITOR', true), ('t128-admin@example.test', 'T128', 'x', 'ADMIN', true), ('t128-viewer@example.test', 'T128', 'x', 'CUSTOMER', true);
    INSERT INTO public.user_companies (email, id_company, role, is_active) VALUES
        (ed, a, 'EDITOR', true), ('t128-admin@example.test', a, 'ADMIN', true), ('t128-viewer@example.test', a, 'CUSTOMER', true);
    v_cow := pg_temp.animal(a, 1, 'VACA', 'PREÑADA');  v_ewe := pg_temp.animal(a, 2, 'BORREGA', 'ACTIVO', 'BORREGO');
    v_bull := pg_temp.animal(a, 3, 'TORO', 'ACTIVO');  v_sold := pg_temp.animal(a, 4, 'VACA', 'VENDIDO');
    v_foreign := pg_temp.animal(b, 5, 'VACA', 'PREÑADA');

    -- T1 refused calls write nothing
    PERFORM pg_temp.eq('T1 CUSTOMER', public.sp_register_birth_panel(a, v_cow::text, 'HEMBRA', d, NULL, NULL, NULL, 't128-viewer@example.test')->>'status', 'forbidden');
    PERFORM pg_temp.eq('T1 not a member', public.sp_register_birth_panel(b, v_foreign::text, 'HEMBRA', d, NULL, NULL, NULL, ed)->>'status', 'forbidden');
    PERFORM pg_temp.eq('T1 no e-mail', public.sp_register_birth_panel(a, v_cow::text, 'HEMBRA', d, NULL, NULL, NULL, NULL)->>'status', 'forbidden');
    PERFORM pg_temp.eq('T1 dam of another company', public.sp_register_birth_panel(a, v_foreign::text, 'HEMBRA', d, NULL, NULL, NULL, ed)->>'status', 'not_found');
    PERFORM pg_temp.eq('T1 no dam', public.sp_register_birth_panel(a, ' ', 'HEMBRA', d, NULL, NULL, NULL, ed)->>'code', 'DAM_MISSING');
    PERFORM pg_temp.eq('T1 bad dam id', public.sp_register_birth_panel(a, 'x', 'HEMBRA', d, NULL, NULL, NULL, ed)->>'code', 'DAM_ID_BAD');
    PERFORM pg_temp.eq('T1 no sex', public.sp_register_birth_panel(a, v_cow::text, NULL, d, NULL, NULL, NULL, ed)->>'code', 'BAD_SEX');
    PERFORM pg_temp.eq('T1 bull', public.sp_register_birth_panel(a, v_bull::text, 'MACHO', d, NULL, NULL, NULL, ed)->>'code', 'DAM_NOT_FEMALE');
    PERFORM pg_temp.eq('T1 sold dam', public.sp_register_birth_panel(a, v_sold::text, 'MACHO', d, NULL, NULL, NULL, ed)->>'code', 'DAM_NOT_ACTIVE');
    PERFORM pg_temp.eq('T1 tomorrow', public.sp_register_birth_panel(a, v_cow::text, 'MACHO', (public.fn_repro_today() + 1)::text, NULL, NULL, NULL, ed)->>'code', 'BAD_DATE');
    PERFORM pg_temp.eq('T1 weight', public.sp_register_birth_panel(a, v_cow::text, 'MACHO', d, '999', NULL, NULL, ed)->>'code', 'BAD_WEIGHT');
    PERFORM pg_temp.eq('T1 nothing written', (SELECT count(*) FROM public.cattle_livestock WHERE mother_id IN (v_cow, v_ewe, v_bull, v_sold, v_foreign)), 0::bigint);

    -- T2 the calf is created in the company of the dam, linked to her, and she is no longer pregnant
    r := public.sp_register_birth_panel(a, v_cow::text, 'HEMBRA', d, '32.5', 'T128', '', ed);
    PERFORM pg_temp.eq('T2 status', r->>'status', 'recorded');
    SELECT * INTO c FROM public.cattle_livestock WHERE id = (r->>'calf_id')::uuid;
    PERFORM pg_temp.eq('T2 calf', concat_ws('|', c.tenant_id, c.mother_id, c.category, c.current_status, c.birth_date), concat_ws('|', a, v_cow, 'BECERRA', 'ACTIVO', d));
    PERFORM pg_temp.eq('T2 dam', (SELECT current_status::text FROM public.cattle_livestock WHERE id = v_cow), 'VACÍA');
    PERFORM pg_temp.eq('T2 event', (SELECT concat_ws('|', id_company, dam_id, reported_by_email) FROM public.birth_events WHERE id = (r->>'birth_event_id')::uuid), concat_ws('|', a, v_cow, ed));
    PERFORM pg_temp.eq('T2 weight', (SELECT weight_kg::text FROM public.cattle_weight_logs WHERE livestock_id = c.id)::numeric, 32.5);

    -- T3 repeating it creates nothing; a different birth needs the confirmation (twins)
    PERFORM pg_temp.eq('T3 same birth again', public.sp_register_birth_panel(a, v_cow::text, 'HEMBRA', d, '32.5', 'T128', '', ed)->>'status', 'duplicate_skipped');
    PERFORM pg_temp.eq('T3 another calf', public.sp_register_birth_panel(a, v_cow::text, 'MACHO', d, NULL, NULL, '', ed)->>'status', 'possible_duplicate');
    PERFORM pg_temp.eq('T3 one calf so far', (SELECT count(*) FROM public.cattle_livestock WHERE mother_id = v_cow), 1::bigint);
    PERFORM pg_temp.eq('T3 confirmed twin', public.sp_register_birth_panel(a, v_cow::text, 'MACHO', d, NULL, NULL, 'true', 't128-admin@example.test')->>'status', 'recorded');
    PERFORM pg_temp.eq('T3 two calves', (SELECT count(*) FROM public.cattle_livestock WHERE mother_id = v_cow), 2::bigint);

    -- T4 the species comes from the dam
    r := public.sp_register_birth_panel(a, v_ewe::text, 'MACHO', d, NULL, NULL, NULL, ed);
    PERFORM pg_temp.eq('T4 sheep', concat_ws('|', r->>'status', r->>'category'), 'recorded|BORREGO');
END $$;
\ir 128_rollback.sql
DO $$
BEGIN
    PERFORM pg_temp.eq('T5 after the rollback', public.sp_register_birth_panel(1, NULL, NULL, NULL, NULL, NULL, NULL, NULL)->>'status', 'disabled');
    PERFORM pg_temp.eq('T5 the model is closed', (SELECT allowed_ops::text || allowed_roles_insert FROM public.crud_models WHERE model_name = 'register_birth_panel'), '{}NONE');
    RAISE NOTICE '128 tests: ALL OK';
END $$;
ROLLBACK;
