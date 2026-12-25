-- 123_tests.sql: LOCAL / throwaway database only. Everything is rolled back.
-- psql -X -v ON_ERROR_STOP=1 -v tenant=COMPANY -f 123_tests.sql               (tests the migration)
-- psql -X -v ON_ERROR_STOP=1 -v tenant=COMPANY -v baseline=true -f 123_tests.sql   (same tests WITHOUT the migration: they must FAIL)
-- 'tenant' needs one production unit (T5 is skipped without it). Animals get a well-formed but fake ear tag, 99123 + 5 digits:
-- 99 is not a state code, and the sale functions refuse a bovine whose tag is not 10 digits (027), which would hide what is tested here.
-- The clock is simulated: inside this transaction fn_livestock_chat_today() returns the day before CURRENT_DATE, which is what happens every day
-- from 18:00 to 24:00 in Mexico City. The function comes back with the ROLLBACK.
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
\ir 123_sale_validity_cdmx_day.sql
\ir 123_sale_validity_cdmx_day.sql
\endif
SELECT set_config('t123.tenant', :'tenant', true) AS tenant;

CREATE OR REPLACE FUNCTION public.fn_livestock_chat_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT CURRENT_DATE - 1 $$;

CREATE TEMP SEQUENCE t123_tag;

CREATE FUNCTION pg_temp.animal(p_label text, p_tb date, p_br date, p_unit uuid DEFAULT NULL) RETURNS uuid LANGUAGE sql AS $$
    INSERT INTO public.cattle_livestock (tenant_id, rfid_siniiga, business_model, category, current_status, species, tb_test_date, br_test_date, production_unit_id, numero_fuego)
    VALUES (current_setting('t123.tenant')::integer, '99123' || lpad(nextval('pg_temp.t123_tag')::text, 5, '0'), 'CRIA', 'VACA', 'ACTIVO', 'BOVINO', p_tb, p_br, p_unit, 'T123-' || p_label) RETURNING id;
$$;

CREATE FUNCTION pg_temp.sell(p_path text, p_id uuid, p_event date DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    t   integer := current_setting('t123.tenant')::integer;
    tag varchar;
    r   jsonb;
BEGIN
    IF p_path = 'sal4' THEN
        -- A 4-argument call is ambiguous while the 5-parameter overload exists, so that one is renamed during the call.
        SELECT rfid_siniiga INTO tag FROM public.cattle_livestock WHERE id = p_id;
        ALTER FUNCTION public.sp_procesar_salida_ganado(varchar, integer, varchar, varchar, uuid) RENAME TO t123_sal5;
        EXECUTE 'SELECT public.sp_procesar_salida_ganado(NULL::varchar, $1, $2, NULL::varchar)' INTO r USING t, tag;
        ALTER FUNCTION public.t123_sal5(varchar, integer, varchar, varchar, uuid) RENAME TO sp_procesar_salida_ganado;
        RETURN r;
    END IF;
    RETURN CASE p_path
        WHEN 'sal5'  THEN public.sp_procesar_salida_ganado(NULL::varchar, t, NULL::varchar, NULL::varchar, p_id)
        WHEN 'venta' THEN public.sp_procesar_venta_autorizada(p_id, t, false, NULL, NULL, p_event)
    END;
END $$;

DO $$
DECLARE
    t       integer := current_setting('t123.tenant')::integer;
    d       date    := public.fn_livestock_chat_today();   -- "today" in Mexico City; CURRENT_DATE is already d + 1
    v_unit  uuid;
    v_path  text;
    v_id    uuid;
    r       jsonb;
    v_ok    boolean;
BEGIN
    IF CURRENT_DATE <> d + 1 THEN RAISE EXCEPTION 'SETUP: the simulated evening is wrong'; END IF;

    FOREACH v_path IN ARRAY ARRAY['sal4', 'sal5', 'venta'] LOOP
        v_id := pg_temp.animal(v_path || '-60', d - 60, d - 60);
        r := pg_temp.sell(v_path, v_id);
        IF (r ->> 'success')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T1 % day 60 in the evening must be accepted: %', v_path, r; END IF;

        v_id := pg_temp.animal(v_path || '-61T', d - 61, d - 1);
        r := pg_temp.sell(v_path, v_id);
        IF (r ->> 'success')::boolean IS NOT FALSE OR r ->> 'motivo' NOT LIKE '%TB%' OR r ->> 'motivo' LIKE '%Brucelosis%' THEN
            RAISE EXCEPTION 'FAIL T2 % TB on day 61 must be refused: %', v_path, r; END IF;

        v_id := pg_temp.animal(v_path || '-61B', d - 1, d - 61);
        r := pg_temp.sell(v_path, v_id);
        IF (r ->> 'success')::boolean IS NOT FALSE OR r ->> 'motivo' NOT LIKE '%Brucelosis%' OR r ->> 'motivo' LIKE '%TB%' THEN
            RAISE EXCEPTION 'FAIL T3 % Brucellosis on day 61 must be refused: %', v_path, r; END IF;

        v_id := pg_temp.animal(v_path || '-NUL', NULL, NULL);
        r := pg_temp.sell(v_path, v_id);
        IF (r ->> 'success')::boolean IS NOT FALSE OR r ->> 'motivo' NOT LIKE '%TB%' OR r ->> 'motivo' NOT LIKE '%Brucelosis%' THEN
            RAISE EXCEPTION 'FAIL T4 % without tests must be refused: %', v_path, r; END IF;
        RAISE NOTICE 'OK T1-T4 %', v_path;
    END LOOP;

    -- T5 herd-free certificate: valid through its last day in Mexico City, refused the day after
    SELECT id INTO v_unit FROM public.production_units WHERE id_company = t LIMIT 1;
    IF v_unit IS NULL THEN
        RAISE NOTICE 'SKIP T5 (company % has no production unit)', t;
    ELSE
        UPDATE public.herd_free_certificates SET is_active = false WHERE production_unit_id = v_unit;
        INSERT INTO public.herd_free_certificates (id_company, production_unit_id, disease, folio, issued_at, valid_until)
        VALUES (t, v_unit, 'TB', 'T123', d - 100, d), (t, v_unit, 'BR', 'T123', d - 100, d);
        FOREACH v_path IN ARRAY ARRAY['sal4', 'sal5', 'venta'] LOOP
            r := pg_temp.sell(v_path, pg_temp.animal(v_path || '-CERT', NULL, NULL, v_unit));
            IF (r ->> 'success')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T5 % certificate on its last day must be valid: %', v_path, r; END IF;
        END LOOP;
        UPDATE public.herd_free_certificates SET valid_until = d - 1 WHERE production_unit_id = v_unit AND folio = 'T123';
        FOREACH v_path IN ARRAY ARRAY['sal4', 'sal5', 'venta'] LOOP
            r := pg_temp.sell(v_path, pg_temp.animal(v_path || '-CEXP', NULL, NULL, v_unit));
            IF (r ->> 'success')::boolean IS NOT FALSE OR r ->> 'motivo' NOT LIKE '%TB%' OR r ->> 'motivo' NOT LIKE '%Brucelosis%' THEN
                RAISE EXCEPTION 'FAIL T5 % expired certificate was accepted: %', v_path, r; END IF;
        END LOOP;
        RAISE NOTICE 'OK T5 herd-free certificate';
    END IF;

    -- T6 movement date of an approved sale: today is accepted, tomorrow is refused
    r := pg_temp.sell('venta', pg_temp.animal('EV0', d, d), d);
    IF (r ->> 'success')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL T6 today as movement date: %', r; END IF;
    v_ok := false;
    v_id := pg_temp.animal('EV1', d, d);
    BEGIN PERFORM pg_temp.sell('venta', v_id, d + 1); EXCEPTION WHEN SQLSTATE 'P0017' THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'FAIL T6 tomorrow was accepted as movement date'; END IF;
    RAISE NOTICE 'OK T6 movement date';

    -- T7 tenant isolation is unchanged
    v_ok := false;
    BEGIN PERFORM public.sp_procesar_venta_autorizada(v_id, t + 100000, false, NULL, NULL, NULL); EXCEPTION WHEN SQLSTATE 'P0002' THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'FAIL T7 another company could sell the animal (approval)'; END IF;
    v_ok := false;
    BEGIN PERFORM public.sp_procesar_salida_ganado(NULL::varchar, t + 100000, NULL::varchar, NULL::varchar, v_id); EXCEPTION WHEN SQLSTATE 'P0002' THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'FAIL T7 another company could sell the animal (direct)'; END IF;
    RAISE NOTICE 'OK T7 tenant isolation';
    RAISE NOTICE '123 tests: ALL OK';
END $$;
ROLLBACK;
