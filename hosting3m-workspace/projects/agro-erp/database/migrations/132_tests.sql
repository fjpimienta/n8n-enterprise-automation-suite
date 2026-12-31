-- 132_tests.sql: LOCAL / throwaway database only. Everything is rolled back. Message ids are synthetic.
-- psql -X -v ON_ERROR_STOP=1 -f 132_tests.sql
\set ON_ERROR_STOP on
BEGIN;
\set embedded true
\ir 132_whatsapp_message_ledger.sql
\ir 132_whatsapp_message_ledger.sql
CREATE FUNCTION pg_temp.eq(p_label text, p_got anyelement, p_want anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_got, p_want; END IF;
    RAISE NOTICE 'OK %', p_label;
END $$;
DO $$
DECLARE
    v_now   text := floor(extract(epoch FROM now()))::bigint::text;
    v_local timestamp := now() AT TIME ZONE 'America/Mexico_City';
    -- noon of yesterday in Mexico City
    v_yday  timestamptz := (date_trunc('day', v_local) - interval '12 hours') AT TIME ZONE 'America/Mexico_City';
    v_note  text;
BEGIN
    PERFORM pg_temp.eq('T1 first', public.sp_whatsapp_message_begin('t132.A', v_now)::text, '{"note": "", "action": "process"}');
    PERFORM pg_temp.eq('T1 repeat', public.sp_whatsapp_message_begin(' t132.A ', v_now)->>'action', 'repeat');
    PERFORM pg_temp.eq('T1 the id is case sensitive', public.sp_whatsapp_message_begin('t132.a', v_now)->>'action', 'process');
    PERFORM pg_temp.eq('T1 repeats counted', (SELECT repeats FROM public.agro_whatsapp_messages WHERE message_md5 = md5('t132.A')), 1);
    PERFORM pg_temp.eq('T1 without an id nothing is written', (public.sp_whatsapp_message_begin('', v_now)->>'action') || (public.sp_whatsapp_message_begin(NULL, NULL)->>'action'), 'processprocess');
    PERFORM pg_temp.eq('T1 two rows', (SELECT count(*) FROM public.agro_whatsapp_messages WHERE message_md5 IN (md5('t132.A'), md5('t132.a'), md5(''))), 2::bigint);

    v_note := public.sp_whatsapp_message_begin('t132.B', floor(extract(epoch FROM v_yday))::bigint::text)->>'note';
    PERFORM pg_temp.eq('T2 yesterday', v_note LIKE format('[ESCRITO SIN CONEXIÓN el %s a las 12:00.%%«ayer» es %s.%%', v_local::date - 1, v_local::date - 2), true);
    PERFORM pg_temp.eq('T2 last second of yesterday', public.fn_whatsapp_date_note((date_trunc('day', v_local) - interval '1 second') AT TIME ZONE 'America/Mexico_City') LIKE '%a las 23:59.%', true);
    PERFORM pg_temp.eq('T2 first second of today', public.fn_whatsapp_date_note(date_trunc('day', v_local) AT TIME ZONE 'America/Mexico_City'), '');
    PERFORM pg_temp.eq('T2 over 30 days', public.fn_whatsapp_date_note(now() - interval '31 days') LIKE '[FECHA DUDOSA%', true);
    PERFORM pg_temp.eq('T2 clock ahead', public.fn_whatsapp_date_note(now() + interval '1 hour'), '');
    PERFORM pg_temp.eq('T2 unreadable time', public.sp_whatsapp_message_begin('t132.C', 'x')::text, '{"note": "", "action": "process"}');

    -- T3 the queries of the workflow: the pending question keeps its own day
    INSERT INTO pending_user_query (phone, query_text, created_at, sent_at) VALUES ('0000000132', 't', CURRENT_TIMESTAMP, to_timestamp(NULLIF('', '')::bigint));
    INSERT INTO pending_user_query (phone, query_text, created_at, sent_at) VALUES ('0000000132', 'peso', CURRENT_TIMESTAMP, v_yday)
    ON CONFLICT (phone) DO UPDATE SET query_text = EXCLUDED.query_text, created_at = CURRENT_TIMESTAMP, sent_at = EXCLUDED.sent_at;
    DELETE FROM pending_user_query WHERE phone = '0000000132' RETURNING public.fn_whatsapp_date_note(sent_at) INTO v_note;
    PERFORM pg_temp.eq('T3 pending question', v_note LIKE '[ESCRITO SIN CONEXIÓN el %', true);
END $$;
\ir 132_rollback.sql
DO $$
BEGIN
    PERFORM pg_temp.eq('T4 rollback: a repeat is processed again', public.sp_whatsapp_message_begin('t132.A', '')->>'action', 'process');
    PERFORM pg_temp.eq('T4 rollback: no note', public.fn_whatsapp_date_note(now() - interval '40 days'), '');
END $$;
\ir 132_whatsapp_message_ledger.sql
DO $$
BEGIN
    PERFORM pg_temp.eq('T4 applied again: it remembers', public.sp_whatsapp_message_begin('t132.A', '')->>'action', 'repeat');
    RAISE NOTICE '132 tests: ALL OK';
END $$;
ROLLBACK;
