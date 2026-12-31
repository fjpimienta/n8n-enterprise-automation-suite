-- 132_whatsapp_message_ledger.sql
-- WhatsApp processes each message once, and with the day WhatsApp gives it.
--
-- Why: Meta may deliver the same message more than once and the assistant records routine events without asking, so a repeated delivery is recorded twice.
-- A message delivered to the workflow on a later day was also recorded with that later day.
-- sent_at is the `timestamp` of the webhook. It may be when Meta received the message and not when it was written: for a message written without signal the
-- writing time may never reach the server (phone test in 132_RUNBOOK.md, part 3). Until it is tested, nothing here promises the day of writing.
--
-- What it adds (no stored row changes):
--   1. agro_whatsapp_messages: the md5 of each message id and two times. No phone, text, user or company: the id of WhatsApp contains the phone number, so it is not kept.
--   2. sp_whatsapp_message_begin(id, sent_at): first step of the workflow. "process" once per message, "repeat" after that.
--   3. fn_whatsapp_date_note(sent_at): text for the assistant when that time is of an earlier day; same opening as the chat note (129), which is the one
--      the MCP tools name. Empty for a message of today.
--   4. pending_user_query.sent_at (new column, NULL in old rows): a question that waited for the user to choose a company keeps its own day.
--   5. crud_models row 'agro_whatsapp_messages', closed.
-- The step runs before the company is known, on purpose: a repeated message must not switch the selected company either. It reads and writes no company data;
-- the company is resolved after it exactly as today.
--
-- Rollback: 132_rollback.sql. State: 132_state_check.sql. Tests: 132_tests.sql. Runbook: 132_RUNBOOK.md.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 132_whatsapp_message_ledger.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 132_whatsapp_message_ledger.sql  (COMMIT)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
    IF to_regclass('public.pending_user_query') IS NULL THEN
        RAISE EXCEPTION 'ABORT: pending_user_query does not exist here. Nothing was changed.';
    END IF;
    IF to_regclass('public.agro_whatsapp_messages') IS NOT NULL
       AND coalesce(obj_description(to_regclass('public.agro_whatsapp_messages'), 'pg_class'), '') NOT LIKE '132:%' THEN
        RAISE EXCEPTION 'ABORT: another agro_whatsapp_messages already exists. Nothing was changed.';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('sp_whatsapp_message_begin', 'fn_whatsapp_date_note')
                  AND prosrc NOT LIKE '%132:whatsapp-ledger%') THEN
        RAISE EXCEPTION 'ABORT: another function with these names already exists. Nothing was changed.';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.agro_whatsapp_messages (
    message_md5 text        PRIMARY KEY,
    sent_at     timestamptz,
    received_at timestamptz NOT NULL DEFAULT now(),
    repeats     integer     NOT NULL DEFAULT 0
);
COMMENT ON TABLE public.agro_whatsapp_messages IS
  '132: WhatsApp messages already received, by the md5 of their id. No phone, text, user or company. Written only by sp_whatsapp_message_begin. Closed in crud_models.';
ALTER TABLE public.pending_user_query ADD COLUMN IF NOT EXISTS sent_at timestamptz;
COMMENT ON COLUMN public.pending_user_query.sent_at IS '132: WhatsApp time of the pending question. NULL in rows saved before 132.';

CREATE OR REPLACE FUNCTION public.fn_whatsapp_date_note(p_sent_at timestamptz)
RETURNS text
LANGUAGE sql
STABLE
AS $function$
    -- 132:whatsapp-ledger
    SELECT CASE
        WHEN p_sent_at IS NULL THEN ''
        WHEN p_sent_at < now() - interval '30 days' THEN
            '[FECHA DUDOSA: este mensaje es de hace más de 30 días. Pregunta al usuario qué día ocurrió y no registres nada hasta que lo diga.]'
        WHEN d.local::date < (now() AT TIME ZONE 'America/Mexico_City')::date THEN
            format('[ESCRITO SIN CONEXIÓN el %s a las %s. En este mensaje «hoy» es %s y «ayer» es %s. Envía esa fecha a la herramienta aunque el usuario no la diga.]',
                   to_char(d.local, 'YYYY-MM-DD'), to_char(d.local, 'HH24:MI'), to_char(d.local, 'YYYY-MM-DD'), to_char(d.local - interval '1 day', 'YYYY-MM-DD'))
        ELSE '' END
      FROM (SELECT p_sent_at AT TIME ZONE 'America/Mexico_City' AS local) d
$function$;
COMMENT ON FUNCTION public.fn_whatsapp_date_note(timestamptz) IS '132: text for the assistant when the WhatsApp time of a message is of an earlier day (Mexico City).';

CREATE OR REPLACE FUNCTION public.sp_whatsapp_message_begin(p_message_id text, p_sent_at text)
RETURNS jsonb
LANGUAGE plpgsql
AS $function$
DECLARE
    v_id   text := btrim(coalesce(p_message_id, ''));
    v_sent timestamptz := CASE WHEN btrim(coalesce(p_sent_at, '')) ~ '^[0-9]{10}$' THEN to_timestamp(btrim(p_sent_at)::bigint) END;  -- unix seconds
    v_rows integer;
BEGIN
    -- 132:whatsapp-ledger (marker used by the migration, its rollback and its state check)
    -- A delivery without an id cannot be recognized: it follows the path of today.
    IF v_id = '' THEN RETURN jsonb_build_object('action', 'process', 'note', ''); END IF;
    -- Atomic: of several copies arriving together only one inserts.
    INSERT INTO public.agro_whatsapp_messages (message_md5, sent_at) VALUES (md5(v_id), v_sent) ON CONFLICT (message_md5) DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 1 THEN RETURN jsonb_build_object('action', 'process', 'note', public.fn_whatsapp_date_note(v_sent)); END IF;
    UPDATE public.agro_whatsapp_messages SET repeats = repeats + 1 WHERE message_md5 = md5(v_id);
    RETURN jsonb_build_object('action', 'repeat', 'note', '');
END;
$function$;
COMMENT ON FUNCTION public.sp_whatsapp_message_begin(text, text) IS '132: first step of a WhatsApp message. Answers process only once per message id.';

INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, default_filter, schema_json, allowed_ops, hooks,
                                allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant)
VALUES ('agro_whatsapp_messages', 'agro_whatsapp_messages', 'message_md5', '[]', NULL, '{}', '{}', '{"pre":[],"post":[]}', 'NONE', 'NONE', 'NONE', 'NONE', '[]', false, true)
ON CONFLICT (model_name) DO UPDATE SET
    allowed_fields = EXCLUDED.allowed_fields, allowed_ops = EXCLUDED.allowed_ops, allowed_roles_select = EXCLUDED.allowed_roles_select,
    allowed_roles_insert = EXCLUDED.allowed_roles_insert, allowed_roles_update = EXCLUDED.allowed_roles_update, allowed_roles_delete = EXCLUDED.allowed_roles_delete;

DO $$ BEGIN RAISE NOTICE '132: OK'; END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 132 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 132 rolled back ***'
\endif
\endif
