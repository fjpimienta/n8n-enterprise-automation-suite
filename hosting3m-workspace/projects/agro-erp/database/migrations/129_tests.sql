-- 129_tests.sql: LOCAL / throwaway database only. Everything is rolled back.
-- psql -X -v ON_ERROR_STOP=1 -v tenant=COMPANY -v other=OTHER_COMPANY -f 129_tests.sql
-- Users and messages are synthetic.
\set ON_ERROR_STOP on
BEGIN;
\set embedded true
\ir 129_chat_message_ledger.sql
\ir 129_chat_message_ledger.sql
SELECT set_config('t129.a', :'tenant', true) AS a, set_config('t129.b', :'other', true) AS b;
CREATE FUNCTION pg_temp.eq(p_label text, p_got anyelement, p_want anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_got, p_want; END IF;
    RAISE NOTICE 'OK %', p_label;
END $$;
DO $$
DECLARE
    a text := current_setting('t129.a'); b text := current_setting('t129.b');
    u1 text := 't129-one@example.test'; u2 text := 't129-two@example.test';
    m1 text := '00000000-0000-4000-8000-000000000001'; m2 text := '00000000-0000-4000-8000-000000000002'; m3 text := '00000000-0000-4000-8000-000000000003';
    v_local timestamp := now() AT TIME ZONE 'America/Mexico_City';
    v_since integer := floor(extract(epoch FROM v_local - date_trunc('day', v_local)))::integer;  -- seconds since midnight in Mexico City
    r jsonb;
BEGIN
    INSERT INTO public.users (email, names, password, role, is_active) VALUES (u1, 'T129', 'x', 'EDITOR', true), (u2, 'T129', 'x', 'EDITOR', true);
    INSERT INTO public.user_companies (email, id_company, role, is_active) VALUES
        (u1, a::integer, 'EDITOR', true), (u1, b::integer, 'EDITOR', true), (u2, a::integer, 'EDITOR', true), (u2, b::integer, 'EDITOR', false);

    -- T1 refused calls write nothing
    PERFORM pg_temp.eq('T1 bad id', public.sp_chat_message_begin(a, u1, 'x', 't', '')->>'code', 'MESSAGE_INVALID');
    PERFORM pg_temp.eq('T1 no id', public.sp_chat_message_begin(a, u1, NULL, 't', '')->>'code', 'MESSAGE_INVALID');
    PERFORM pg_temp.eq('T1 no company', public.sp_chat_message_begin('', u1, m1, 't', '')->>'code', 'MESSAGE_INVALID');
    PERFORM pg_temp.eq('T1 inactive membership', public.sp_chat_message_begin(b, u2, m1, 't', '')->>'code', 'TENANT_FORBIDDEN');
    PERFORM pg_temp.eq('T1 unknown user', public.sp_chat_message_begin(a, 't129-none@example.test', m1, 't', '')->>'code', 'TENANT_FORBIDDEN');
    PERFORM pg_temp.eq('T1 no user', public.sp_chat_message_begin(a, NULL, m1, 't', '')->>'code', 'TENANT_FORBIDDEN');
    PERFORM pg_temp.eq('T1 nothing written', (SELECT count(*) FROM public.agro_chat_messages WHERE user_email LIKE 't129-%'), 0::bigint);

    -- T2 one message runs once; its repeats get the state or the saved reply
    PERFORM pg_temp.eq('T2 first', public.sp_chat_message_begin(a, upper(u1), m1, 'peso', '')::text, '{"note": "", "action": "process"}');
    PERFORM pg_temp.eq('T2 repeat while running', public.sp_chat_message_begin(a, u1, upper(m1), 'peso', '')->>'code', 'MESSAGE_IN_PROGRESS');
    PERFORM pg_temp.eq('T2 finish', public.sp_chat_message_finish(a, u1, m1, 'DONE', 'Listo')->>'updated', '1');
    r := public.sp_chat_message_begin(a, u1, m1, 'peso', '');
    PERFORM pg_temp.eq('T2 repeat when done', concat_ws('|', r->>'action', r->>'message'), 'replay|Listo');
    PERFORM pg_temp.eq('T2 another text with the same id', public.sp_chat_message_begin(a, u1, m1, 'otro', '')->>'code', 'MESSAGE_UNCONFIRMED');
    PERFORM pg_temp.eq('T2 finish twice changes nothing', public.sp_chat_message_finish(a, u1, m1, 'FAILED', NULL)->>'updated', '0');
    PERFORM pg_temp.eq('T2 repeats counted', (SELECT repeats FROM public.agro_chat_messages WHERE message_id = m1::uuid AND id_company = a::integer AND user_email = u1), 3);

    -- T3 the same id of another user or company is another message, and its reply is never shown to them
    PERFORM pg_temp.eq('T3 another user', public.sp_chat_message_begin(a, u2, m1, 'peso', '')->>'action', 'process');
    PERFORM pg_temp.eq('T3 another company', public.sp_chat_message_begin(b, u1, m1, 'peso', '')->>'action', 'process');
    PERFORM pg_temp.eq('T3 finish only touches its row', public.sp_chat_message_finish(b, u1, m1, 'DONE', 'B')->>'updated', '1');
    PERFORM pg_temp.eq('T3 the other user is still running', (SELECT status FROM public.agro_chat_messages WHERE message_id = m1::uuid AND user_email = u2), 'IN_PROGRESS');

    -- T4 a run that failed or never finished is not repeated; a late finish still counts
    PERFORM public.sp_chat_message_begin(a, u1, m2, 't', '');
    PERFORM public.sp_chat_message_finish(a, u1, m2, 'FAILED', 'ignored');
    PERFORM pg_temp.eq('T4 failed', public.sp_chat_message_begin(a, u1, m2, 't', '')->>'code', 'MESSAGE_UNCONFIRMED');
    PERFORM pg_temp.eq('T4 no reply kept', (SELECT reply FROM public.agro_chat_messages WHERE message_id = m2::uuid), NULL::text);
    PERFORM public.sp_chat_message_begin(a, u1, m3, 't', '');
    UPDATE public.agro_chat_messages SET received_at = now() - interval '11 minutes' WHERE message_id = m3::uuid;
    PERFORM pg_temp.eq('T4 lost', public.sp_chat_message_begin(a, u1, m3, 't', '')->>'code', 'MESSAGE_UNCONFIRMED');
    PERFORM public.sp_chat_message_finish(a, u1, m3, 'DONE', 'Tarde');
    PERFORM pg_temp.eq('T4 late finish', public.sp_chat_message_begin(a, u1, m3, 't', '')->>'message', 'Tarde');

    -- T5 the day it was written, in Mexico City
    PERFORM pg_temp.eq('T5 earlier today', public.sp_chat_message_begin(a, u1, gen_random_uuid()::text, 't', v_since::text)->>'note', '');
    r := public.sp_chat_message_begin(a, u1, gen_random_uuid()::text, 't', (v_since + 60)::text);
    PERFORM pg_temp.eq('T5 yesterday at 23:59', (r->>'note') LIKE format('[ESCRITO SIN CONEXIÓN el %s a las 23:59. En este mensaje «hoy» es %s y «ayer» es %s.%%',
        v_local::date - 1, v_local::date - 1, v_local::date - 2), true);
    PERFORM pg_temp.eq('T5 31 days', public.sp_chat_message_begin(a, u1, gen_random_uuid()::text, 't', (31 * 86400)::text)->>'note' LIKE '[FECHA DUDOSA%', true);
    PERFORM pg_temp.eq('T5 negative', public.sp_chat_message_begin(a, u1, gen_random_uuid()::text, 't', '-5')->>'note' LIKE '[FECHA DUDOSA%', true);
    PERFORM pg_temp.eq('T5 text', public.sp_chat_message_begin(a, u1, gen_random_uuid()::text, 't', 'ayer')->>'note' LIKE '[FECHA DUDOSA%', true);
    PERFORM pg_temp.eq('T5 huge', public.sp_chat_message_begin(a, u1, gen_random_uuid()::text, 't', '999999999')->>'note' LIKE '[FECHA DUDOSA%', true);

    -- T6 old replies are cleared, only for the same company and user; the message is still recognized
    UPDATE public.agro_chat_messages SET received_at = now() - interval '31 days' WHERE message_id = m1::uuid;
    PERFORM public.sp_chat_message_begin(a, u1, gen_random_uuid()::text, 't', '');
    PERFORM pg_temp.eq('T6 cleared', (SELECT reply FROM public.agro_chat_messages WHERE message_id = m1::uuid AND id_company = a::integer AND user_email = u1), NULL::text);
    PERFORM pg_temp.eq('T6 other company kept', (SELECT reply FROM public.agro_chat_messages WHERE message_id = m1::uuid AND id_company = b::integer), 'B');
    PERFORM pg_temp.eq('T6 still recognized', public.sp_chat_message_begin(a, u1, m1, 'peso', '')->>'action', 'replay');
    PERFORM pg_temp.eq('T6 gateway closed', (SELECT allowed_ops::text || allowed_roles_select FROM public.crud_models WHERE model_name = 'agro_chat_messages'), '{}NONE');
END $$;
-- T7 rollback: the chat goes on without the ledger and the rows stay
\ir 129_rollback.sql
SELECT pg_temp.eq('T7 disabled', public.sp_chat_message_begin(:'tenant', 't129-one@example.test', '00000000-0000-4000-8000-000000000001', 'peso', '')->>'action', 'process');
SELECT pg_temp.eq('T7 rows kept', (SELECT count(*) > 0 FROM public.agro_chat_messages WHERE user_email LIKE 't129-%'), true);
\ir 129_chat_message_ledger.sql
SELECT pg_temp.eq('T7 applied again', public.sp_chat_message_begin(:'tenant', 't129-one@example.test', '00000000-0000-4000-8000-000000000001', 'peso', '')->>'action', 'replay');
DO $$ BEGIN RAISE NOTICE '129 tests: ALL OK'; END $$;
ROLLBACK;
