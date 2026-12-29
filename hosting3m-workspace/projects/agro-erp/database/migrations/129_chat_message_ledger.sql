-- 129_chat_message_ledger.sql
-- The web chat recognizes a message it already received, and knows the day it was written.
--
-- Why: the assistant records routine events without asking, so a message received twice was recorded twice. That happens when the answer is lost and the
-- user sends again, and also below the app: a browser may repeat a POST whose connection was closed. A message written without a connection was also
-- recorded with the day it arrived.
--
-- What it adds (nothing existing is modified):
--   1. agro_chat_messages: one row per company, user and message id. It keeps an md5 of the text, never the text, and the reply so it can be shown again.
--   2. sp_chat_message_begin(...): called before the assistant. Answers "process" exactly once per message; any repeat gets the saved reply, "in progress" or
--      "unconfirmed" (the first run failed or never finished: it may have written something, so it is never run again by itself).
--   3. sp_chat_message_finish(...): called after the answer was sent.
--   4. crud_models row 'agro_chat_messages', closed (no operation, no role): a missing row would let an ADMIN auto-register the table in the gateway.
-- Every read and write is filtered by company AND user. Both come from the verified session, never from the request body.
-- Replies are cleared 30 days after the message (when the same user writes again); the row stays, so the message is still recognized. Nothing is deleted.
--
-- Rollback: 129_rollback.sql. State: 129_state_check.sql. Tests: 129_tests.sql. Runbook: 129_RUNBOOK.md.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 129_chat_message_ledger.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 129_chat_message_ledger.sql  (COMMIT)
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
    IF to_regprocedure('public.fn_repro_member_role(integer,text)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: migration 085 is not applied here. Nothing was changed.';
    END IF;
    IF to_regclass('public.agro_chat_messages') IS NOT NULL
       AND coalesce(obj_description(to_regclass('public.agro_chat_messages'), 'pg_class'), '') NOT LIKE '129:%' THEN
        RAISE EXCEPTION 'ABORT: another agro_chat_messages already exists. Nothing was changed.';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('sp_chat_message_begin', 'sp_chat_message_finish')
                  AND prosrc NOT LIKE '%129:chat-ledger%') THEN
        RAISE EXCEPTION 'ABORT: another sp_chat_message_* already exists. Nothing was changed.';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.agro_chat_messages (
    id_company  integer     NOT NULL REFERENCES public.companys (id_company),
    user_email  text        NOT NULL CHECK (user_email = lower(btrim(user_email)) AND user_email <> ''),
    message_id  uuid        NOT NULL,
    text_md5    text        NOT NULL,
    status      text        NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'DONE', 'FAILED')),
    reply       text,
    captured_at timestamptz,
    received_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    repeats     integer     NOT NULL DEFAULT 0,
    PRIMARY KEY (id_company, user_email, message_id)
);
COMMENT ON TABLE public.agro_chat_messages IS
  '129: messages of the web chat already received, by company and user. Written only by sp_chat_message_begin / _finish. No message text. Closed in crud_models.';

CREATE OR REPLACE FUNCTION public.sp_chat_message_begin(
    p_tenant_id text, p_user_email text, p_message_id text, p_text text, p_age_seconds text
)
RETURNS jsonb
LANGUAGE plpgsql
AS $function$
DECLARE
    c_running   constant interval := '10 minutes';  -- the assistant never takes this long: after it, the first run is given up as lost
    c_max_age   constant interval := '30 days';
    v_tenant    integer;
    v_email     text := lower(btrim(coalesce(p_user_email, '')));
    v_id        uuid;
    v_md5       text := md5(coalesce(p_text, ''));
    v_age       text := btrim(coalesce(p_age_seconds, ''));
    v_captured  timestamptz;
    v_local     timestamp;
    v_today     date := (now() AT TIME ZONE 'America/Mexico_City')::date;
    v_note      text := '';
    v_rows      integer;
    m           public.agro_chat_messages;
BEGIN
    -- 129:chat-ledger (marker used by the migration, its rollback and its state check)
    IF btrim(coalesce(p_tenant_id, '')) !~ '^[0-9]{1,9}$'
       OR lower(btrim(coalesce(p_message_id, ''))) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN jsonb_build_object('action', 'refuse', 'code', 'MESSAGE_INVALID', 'message', '⚠️ El mensaje llegó incompleto y no se procesó. Actualiza la página e inténtalo de nuevo.');
    END IF;
    v_tenant := btrim(p_tenant_id)::integer;
    v_id := btrim(p_message_id)::uuid;
    IF public.fn_repro_member_role(v_tenant, v_email) IS NULL THEN
        RETURN jsonb_build_object('action', 'refuse', 'code', 'TENANT_FORBIDDEN', 'message', '⚠️ No pude validar la empresa activa de tu sesión. El mensaje no se procesó.');
    END IF;

    -- The day the message was written. The device sends how long ago that was, so a wrong clock does not move the date.
    IF v_age ~ '^[0-9]{1,9}$' THEN
        v_captured := now() - make_interval(secs => v_age::integer);
        v_local := v_captured AT TIME ZONE 'America/Mexico_City';
        IF v_captured < now() - c_max_age THEN
            v_note := '[FECHA DUDOSA: este mensaje se escribió sin conexión hace más de 30 días. Pregunta al usuario qué día ocurrió y no registres nada hasta que lo diga.]';
        ELSIF v_local::date < v_today THEN
            v_note := format('[ESCRITO SIN CONEXIÓN el %s a las %s. En este mensaje «hoy» es %s y «ayer» es %s. Envía esa fecha a la herramienta aunque el usuario no la diga.]',
                             to_char(v_local, 'YYYY-MM-DD'), to_char(v_local, 'HH24:MI'), to_char(v_local, 'YYYY-MM-DD'), to_char(v_local - interval '1 day', 'YYYY-MM-DD'));
        END IF;
    ELSIF v_age <> '' THEN
        v_note := '[FECHA DUDOSA: no se sabe qué día se escribió este mensaje. Pregunta al usuario qué día ocurrió y no registres nada hasta que lo diga.]';
    END IF;

    -- Atomic: of several copies arriving together only one inserts; the others wait here and then find the row.
    INSERT INTO public.agro_chat_messages (id_company, user_email, message_id, text_md5, captured_at)
    VALUES (v_tenant, v_email, v_id, v_md5, v_captured)
    ON CONFLICT (id_company, user_email, message_id) DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 1 THEN
        UPDATE public.agro_chat_messages SET reply = NULL
         WHERE id_company = v_tenant AND user_email = v_email AND reply IS NOT NULL AND received_at < now() - interval '30 days';
        RETURN jsonb_build_object('action', 'process', 'note', v_note);
    END IF;

    UPDATE public.agro_chat_messages SET repeats = repeats + 1
     WHERE id_company = v_tenant AND user_email = v_email AND message_id = v_id
    RETURNING * INTO m;
    IF m.text_md5 <> v_md5 THEN
        RETURN jsonb_build_object('action', 'refuse', 'code', 'MESSAGE_UNCONFIRMED',
            'message', '⚠️ Ya había recibido otro texto con este mismo identificador, así que este no se procesó. Revisa si se registró antes de enviarlo como nuevo.');
    ELSIF m.status = 'DONE' THEN
        RETURN jsonb_build_object('action', 'replay', 'message',
            coalesce(m.reply, '✅ Este mensaje ya se había procesado. No se volvió a registrar.'));
    ELSIF m.status = 'IN_PROGRESS' AND m.received_at > now() - c_running THEN
        RETURN jsonb_build_object('action', 'wait', 'code', 'MESSAGE_IN_PROGRESS', 'message', '⏳ Sigo procesando este mensaje.');
    END IF;
    RETURN jsonb_build_object('action', 'refuse', 'code', 'MESSAGE_UNCONFIRMED',
        'message', '⚠️ Este mensaje ya se había recibido, pero no terminó de procesarse. No lo repetí, porque pudo haberse registrado.');
END;
$function$;
COMMENT ON FUNCTION public.sp_chat_message_begin(text, text, text, text, text) IS
  '129: first step of a web chat message that carries an id. Answers process only once per company, user and message.';

CREATE OR REPLACE FUNCTION public.sp_chat_message_finish(
    p_tenant_id text, p_user_email text, p_message_id text, p_outcome text, p_reply text
)
RETURNS jsonb
LANGUAGE plpgsql
AS $function$
DECLARE
    v_rows integer;
BEGIN
    -- 129:chat-ledger
    IF p_outcome IS NULL OR p_outcome NOT IN ('DONE', 'FAILED') THEN
        RAISE EXCEPTION 'sp_chat_message_finish: outcome must be DONE or FAILED';
    END IF;
    UPDATE public.agro_chat_messages
       SET status = p_outcome, finished_at = now(), reply = CASE WHEN p_outcome = 'DONE' THEN nullif(left(p_reply, 20000), '') END
     WHERE id_company = btrim(p_tenant_id)::integer AND user_email = lower(btrim(p_user_email)) AND message_id = btrim(p_message_id)::uuid
       AND status = 'IN_PROGRESS';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    RETURN jsonb_build_object('updated', v_rows);
END;
$function$;
COMMENT ON FUNCTION public.sp_chat_message_finish(text, text, text, text, text) IS
  '129: saves the result of a web chat message started with sp_chat_message_begin.';

INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, default_filter, schema_json, allowed_ops, hooks,
                                allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant)
VALUES ('agro_chat_messages', 'agro_chat_messages', 'message_id', '[]', NULL, '{}', '{}', '{"pre":[],"post":[]}', 'NONE', 'NONE', 'NONE', 'NONE', '[]', false, true)
ON CONFLICT (model_name) DO UPDATE SET
    allowed_fields = EXCLUDED.allowed_fields, allowed_ops = EXCLUDED.allowed_ops, allowed_roles_select = EXCLUDED.allowed_roles_select,
    allowed_roles_insert = EXCLUDED.allowed_roles_insert, allowed_roles_update = EXCLUDED.allowed_roles_update, allowed_roles_delete = EXCLUDED.allowed_roles_delete;

DO $$ BEGIN RAISE NOTICE '129: OK'; END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 129 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 129 rolled back ***'
\endif
\endif
