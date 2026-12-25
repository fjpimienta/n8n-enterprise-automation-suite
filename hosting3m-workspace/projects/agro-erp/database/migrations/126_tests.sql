-- 126_tests.sql: LOCAL / throwaway database only. Everything is rolled back.
-- psql -X -v ON_ERROR_STOP=1 -v tenant=COMPANY -f 126_tests.sql                    (tests the migration)
-- psql -X -v ON_ERROR_STOP=1 -v tenant=COMPANY -v baseline=true -f 126_tests.sql   (same tests WITHOUT the migration: they must FAIL)
-- COMPANY must be active, not a palm company, and have an active member. The clock is simulated: inside this transaction
-- fn_livestock_chat_today() returns the day the test sets. The function comes back with the ROLLBACK. Animals and births are synthetic.
\set ON_ERROR_STOP on
\if :{?baseline}
\else
\set baseline false
\endif
BEGIN;
\set embedded true
\if :baseline
\echo 'BASELINE: running without the migration'
\else
\ir 126_repro_cdmx_day.sql
\ir 126_repro_cdmx_day.sql
\endif
SELECT set_config('t126.tenant', :'tenant', true) AS tenant;

CREATE OR REPLACE FUNCTION public.fn_livestock_chat_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT current_setting('t126.today')::date $$;

CREATE FUNCTION pg_temp.eq(p_label text, p_got anyelement, p_want anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_got, p_want; END IF;
    RAISE NOTICE 'OK %', p_label;
END $$;

CREATE FUNCTION pg_temp.animal(p_n integer, p_birth date, p_fire text) RETURNS uuid LANGUAGE sql AS $$
    INSERT INTO public.cattle_livestock (tenant_id, rfid_siniiga, business_model, category, current_status, species, birth_date, numero_fuego)
    VALUES (current_setting('t126.tenant')::integer, '99126' || lpad(p_n::text, 5, '0'), 'CRIA', 'VACA', 'ACTIVO', 'BOVINO', p_birth, p_fire) RETURNING id;
$$;

CREATE FUNCTION pg_temp.age(p_id uuid) RETURNS text LANGUAGE sql AS $$
    SELECT concat_ws(',', age_source, coalesce(age_months::text, '-'), coalesce(age_months_min::text, '-'), coalesce(date_quality, '-'))
      FROM public.vw_animal_effective_birth WHERE livestock_id = p_id;
$$;

DO $$
DECLARE
    t       integer := current_setting('t126.tenant')::integer;
    d       date    := DATE '2027-06-30';   -- the last evening of a month: in UTC it is already July 1
    v_email text;
    v_a     uuid;
    v_b     uuid;
    v_r     jsonb;
BEGIN
    SELECT u.email INTO v_email FROM public.user_companies uc JOIN public.users u ON lower(u.email) = lower(uc.email)
     WHERE uc.id_company = t AND uc.is_active LIMIT 1;
    IF v_email IS NULL THEN RAISE EXCEPTION 'SETUP: company % has no active member', t; END IF;
    PERFORM set_config('t126.today', d::text, true);

    -- T1 registered birth date: calendar months up to the Mexico City month
    v_a := pg_temp.animal(1, DATE '2026-06-15', NULL);
    PERFORM pg_temp.eq('T1 twelve months on June 30', pg_temp.age(v_a), 'REGISTRADA,12,12,-');
    PERFORM set_config('t126.today', (d + 1)::text, true);
    PERFORM pg_temp.eq('T1 thirteen months on July 1', pg_temp.age(v_a), 'REGISTRADA,13,13,-');
    PERFORM set_config('t126.today', d::text, true);
    v_b := pg_temp.animal(2, d, NULL);
    PERFORM pg_temp.eq('T1 born today', pg_temp.age(v_b), 'REGISTRADA,0,0,-');
    v_b := pg_temp.animal(3, d + 1, NULL);
    PERFORM pg_temp.eq('T1 born tomorrow is a future date', split_part(pg_temp.age(v_b), ',', 4), 'FUTURE_REGISTERED_DATE');

    -- T2 fire number: this month is valid, next month and next year are not
    v_a := pg_temp.animal(4, NULL, '27-126-6');
    PERFORM pg_temp.eq('T2 fire number of this month', pg_temp.age(v_a), 'ESTIMADA_NUMERO_FUEGO,0,0,-');
    v_a := pg_temp.animal(5, NULL, '27-126-7');
    PERFORM pg_temp.eq('T2 fire number of next month', pg_temp.age(v_a), 'DESCONOCIDA,-,-,-');
    v_a := pg_temp.animal(6, NULL, '2399');
    PERFORM pg_temp.eq('T2 year-only number', pg_temp.age(v_a), 'ESTIMADA_NUMERO_FUEGO,-,42,-');
    PERFORM set_config('t126.today', '2023-12-31', true);
    PERFORM pg_temp.eq('T2 year-only number of this year', (public.fn_estimate_birth_from_fire_number('2399')).birth_year, 2023);
    PERFORM pg_temp.eq('T2 year-only number of next year', (public.fn_estimate_birth_from_fire_number('2499')).birth_year, NULL::integer);
    PERFORM set_config('t126.today', d::text, true);

    -- T3 birth reports without dates end today and start 30 days or 12 months back
    INSERT INTO public.birth_events (id_company, calf_sex, birth_date, notes)
    SELECT t, 'MACHO', x, 'T126' FROM unnest(ARRAY[d + 1, d, d - 30, d - 31, DATE '2026-07-01', DATE '2026-06-30']) x;
    v_r := public.sp_repro_list_births(t::text, v_email);
    PERFORM pg_temp.eq('T3 list: range', concat_ws(' ', v_r->>'date_from', v_r->>'date_to'), concat_ws(' ', d - 30, d));
    PERFORM pg_temp.eq('T3 list: births', (SELECT string_agg(b->>'birth_date', ',') FROM jsonb_array_elements(v_r->'births') b WHERE b->>'notes' = 'T126'), concat_ws(',', d, d - 30));
    v_r := public.sp_repro_births_summary(t::text, v_email, 'day');
    PERFORM pg_temp.eq('T3 summary by day: range', concat_ws(' ', v_r->>'date_from', v_r->>'date_to'), concat_ws(' ', d - 30, d));
    v_r := public.sp_repro_births_summary(t::text, v_email);
    PERFORM pg_temp.eq('T3 summary by month: range', concat_ws(' ', v_r->>'date_from', v_r->>'date_to'), concat_ws(' ', '2026-07-01', d));
    v_r := public.sp_repro_list_births(t::text, v_email, '2026-06-30', '2026-07-01');
    PERFORM pg_temp.eq('T3 stated dates are kept', concat_ws(' ', v_r->>'date_from', v_r->>'date_to'), '2026-06-30 2026-07-01');

    -- T4 access is unchanged: a user who is not a member gets an error, never rows
    BEGIN
        PERFORM public.sp_repro_list_births(t::text, 't126-stranger@example.test');
        RAISE EXCEPTION 'FAIL T4: a stranger could read the births' USING ERRCODE = 'P0126';
    EXCEPTION WHEN raise_exception THEN
        RAISE NOTICE 'OK T4 a stranger is rejected';
    END;
    PERFORM pg_temp.eq('T4 the view keeps the company', (SELECT string_agg(DISTINCT v.tenant_id::text, ',') FROM public.vw_animal_effective_birth v JOIN public.cattle_livestock l ON l.id = v.livestock_id AND l.rfid_siniiga LIKE '99126_____' ), t::text);
    RAISE NOTICE '126 tests: ALL OK';
END $$;
ROLLBACK;
