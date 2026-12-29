-- 129_rollback.sql: the web chat stops recognizing repeated messages. Nothing is deleted: the table keeps its rows and the gateway model stays closed.
-- Restore the workflow first. If the new workflow is still published, begin answers "process", so the chat keeps working as it did before 129.
-- ⚠️ With the new screen still published, "Reintentar" could record twice: turn the screen off first (order in 129_RUNBOOK.md).
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 129_rollback.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 129_rollback.sql  (COMMIT)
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
    IF to_regprocedure('public.sp_chat_message_begin(text,text,text,text,text)') IS NULL
       OR to_regprocedure('public.sp_chat_message_finish(text,text,text,text,text)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: 129 was never applied here.';
    END IF;
END $$;
CREATE OR REPLACE FUNCTION public.sp_chat_message_begin(
    p_tenant_id text, p_user_email text, p_message_id text, p_text text, p_age_seconds text
)
RETURNS jsonb
LANGUAGE sql
AS $function$
    -- 129:chat-ledger disabled by 129_rollback.sql
    SELECT jsonb_build_object('action', 'process', 'note', '')
$function$;
CREATE OR REPLACE FUNCTION public.sp_chat_message_finish(
    p_tenant_id text, p_user_email text, p_message_id text, p_outcome text, p_reply text
)
RETURNS jsonb
LANGUAGE sql
AS $function$
    -- 129:chat-ledger disabled by 129_rollback.sql
    SELECT jsonb_build_object('updated', 0)
$function$;
DO $$ BEGIN RAISE NOTICE '129 rollback: OK'; END $$;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 129 ROLLBACK COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 129 rollback rolled back ***'
\endif
\endif
