-- 129_state_check.sql: READ ONLY. psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 129_state_check.sql
-- FINGERPRINTS must be identical before and after 129, unless somebody uses the system in between. Counts and md5 only: no person or text is printed.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT set_config('t129.expect', :'expect', false) AS expect;
\echo === FINGERPRINTS (must not change)
SELECT 'other crud_models' AS fingerprint, count(*) AS row_count, md5(string_agg(to_jsonb(c)::text, '#' ORDER BY c.model_name)) AS md5
  FROM public.crud_models c WHERE c.model_name <> 'agro_chat_messages'
UNION ALL SELECT 'user_companies', count(*), md5(string_agg(concat_ws('|', u.email, u.id_company, u.role, u.is_active), '#' ORDER BY u.email, u.id_company)) FROM public.user_companies u
UNION ALL SELECT 'fn_repro_member_role', 1, md5(pg_get_functiondef('public.fn_repro_member_role(integer,text)'::regprocedure));
DO $$
DECLARE
    e       text := current_setting('t129.expect');
    v_begin text := (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.sp_chat_message_begin(text,text,text,text,text)'));
    v_end   text := (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.sp_chat_message_finish(text,text,text,text,text)'));
    v_table regclass := to_regclass('public.agro_chat_messages');
    m       record;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back'; END IF;
    SELECT * INTO m FROM public.crud_models WHERE model_name = 'agro_chat_messages';
    IF e = 'before' THEN
        IF v_begin IS NOT NULL OR v_end IS NOT NULL OR v_table IS NOT NULL OR m.model_name IS NOT NULL THEN
            RAISE EXCEPTION 'STATE FAIL (before): an object of 129 already exists';
        END IF;
    ELSE
        IF v_begin IS NULL OR v_end IS NULL OR v_table IS NULL OR m.model_name IS NULL THEN RAISE EXCEPTION 'STATE FAIL (%): an object of 129 is missing', e; END IF;
        IF m.allowed_ops::text <> '{}' OR concat_ws(',', m.allowed_roles_select, m.allowed_roles_insert, m.allowed_roles_update, m.allowed_roles_delete) <> 'NONE,NONE,NONE,NONE' THEN
            RAISE EXCEPTION 'STATE FAIL (%): the table is reachable through the gateway', e;
        END IF;
        IF (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM pg_index i, unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
              JOIN pg_attribute a ON a.attnum = k.attnum WHERE a.attrelid = v_table AND i.indrelid = v_table AND i.indisprimary)
           IS DISTINCT FROM 'id_company,user_email,message_id' THEN
            RAISE EXCEPTION 'STATE FAIL (%): the primary key is not company, user, message', e;
        END IF;
        IF e = 'applied' AND (v_begin LIKE '%disabled by%' OR v_end LIKE '%disabled by%' OR v_begin NOT LIKE '%129:chat-ledger%') THEN RAISE EXCEPTION 'STATE FAIL (applied): the functions are disabled'; END IF;
        IF e = 'rolled_back' AND (v_begin NOT LIKE '%disabled by%' OR v_end NOT LIKE '%disabled by%') THEN RAISE EXCEPTION 'STATE FAIL (rolled_back): the functions are still active'; END IF;
    END IF;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
ROLLBACK;
