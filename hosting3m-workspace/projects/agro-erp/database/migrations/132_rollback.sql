-- 132_rollback.sql: WhatsApp stops recognizing repeated messages and stops telling the day. Nothing is deleted: the table, its rows and the column stay.
-- Restore the workflow first. If the new workflow is still published it keeps working as before 132.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 132_rollback.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 132_rollback.sql  (COMMIT)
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
    IF to_regprocedure('public.sp_whatsapp_message_begin(text,text)') IS NULL OR to_regprocedure('public.fn_whatsapp_date_note(timestamptz)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: 132 was never applied here.';
    END IF;
END $$;
CREATE OR REPLACE FUNCTION public.fn_whatsapp_date_note(p_sent_at timestamptz) RETURNS text LANGUAGE sql STABLE AS $function$
    -- 132:whatsapp-ledger disabled by 132_rollback.sql
    SELECT ''::text
$function$;
CREATE OR REPLACE FUNCTION public.sp_whatsapp_message_begin(p_message_id text, p_sent_at text) RETURNS jsonb LANGUAGE plpgsql AS $function$
BEGIN
    -- 132:whatsapp-ledger disabled by 132_rollback.sql
    RETURN jsonb_build_object('action', 'process', 'note', '');
END;
$function$;
DO $$ BEGIN RAISE NOTICE '132 rollback: OK'; END $$;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 132 ROLLBACK COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 132 rollback reverted ***'
\endif
\endif
