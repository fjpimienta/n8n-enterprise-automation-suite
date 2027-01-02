-- 132_state_check.sql: READ ONLY. psql -X -v ON_ERROR_STOP=1 -v expect=before|applied|rolled_back -f 132_state_check.sql
-- FINGERPRINTS must be identical before and after 132, unless somebody uses WhatsApp in between. Counts and md5 only: no phone or text is printed.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT set_config('t132.expect', :'expect', false) AS expect;
\echo === FINGERPRINTS (must not change)
SELECT 'other crud_models' AS fingerprint, count(*) AS row_count, md5(string_agg(to_jsonb(c)::text, '#' ORDER BY c.model_name)) AS md5
  FROM public.crud_models c WHERE c.model_name <> 'agro_whatsapp_messages'
UNION ALL SELECT 'pending_user_query', count(*), md5(string_agg((to_jsonb(p) - 'sent_at')::text, '#' ORDER BY p.phone)) FROM public.pending_user_query p
UNION ALL SELECT 'user_tenant_selection', count(*), md5(string_agg(to_jsonb(s)::text, '#' ORDER BY s.phone)) FROM public.user_tenant_selection s;
DO $$
DECLARE
    e        text := current_setting('t132.expect');
    v_begin  text := (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.sp_whatsapp_message_begin(text,text)'));
    v_note   text := (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.fn_whatsapp_date_note(timestamptz)'));
    v_table  boolean := to_regclass('public.agro_whatsapp_messages') IS NOT NULL;
    v_column boolean := EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.pending_user_query'::regclass AND attname = 'sent_at' AND NOT attisdropped);
    m        record;
BEGIN
    IF e NOT IN ('before', 'applied', 'rolled_back') THEN RAISE EXCEPTION 'expect must be before, applied or rolled_back'; END IF;
    SELECT * INTO m FROM public.crud_models WHERE model_name = 'agro_whatsapp_messages';
    IF e = 'before' THEN
        IF v_begin IS NOT NULL OR v_note IS NOT NULL OR v_table OR v_column OR m.model_name IS NOT NULL THEN
            RAISE EXCEPTION 'STATE FAIL (before): an object of 132 already exists';
        END IF;
    ELSE
        IF v_begin IS NULL OR v_note IS NULL OR NOT v_table OR NOT v_column OR m.model_name IS NULL THEN RAISE EXCEPTION 'STATE FAIL (%): an object of 132 is missing', e; END IF;
        IF m.allowed_ops::text <> '{}' OR concat_ws(',', m.allowed_roles_select, m.allowed_roles_insert, m.allowed_roles_update, m.allowed_roles_delete) <> 'NONE,NONE,NONE,NONE' THEN
            RAISE EXCEPTION 'STATE FAIL (%): the table is reachable through the gateway', e;
        END IF;
        IF (e = 'applied') = (v_begin LIKE '%disabled by%') OR (e = 'applied') = (v_note LIKE '%disabled by%') THEN
            RAISE EXCEPTION 'STATE FAIL (%): the functions are not in that state', e;
        END IF;
    END IF;
    RAISE NOTICE 'STATE OK: %', e;
END $$;
ROLLBACK;
