-- 128_rollback.sql: closes the panel birth. Nothing is deleted: the model stays registered with no operation and no role (the 073 pattern; a missing
-- row would reopen the auto-registration path of the gateway) and the function answers 'disabled'. Calves and births already registered are kept.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 128_rollback.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 128_rollback.sql  (COMMIT)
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
DECLARE
    v_rows integer;
BEGIN
    IF to_regprocedure('public.sp_register_birth_panel(integer,text,text,text,text,text,text,text)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: 128 was never applied here.';
    END IF;
    UPDATE public.crud_models SET allowed_ops = '{}', allowed_roles_insert = 'NONE'
     WHERE model_name = 'register_birth_panel' AND table_name = 'sp_register_birth_panel';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN RAISE EXCEPTION 'ABORT: expected 1 model row, found %.', v_rows; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.sp_register_birth_panel(
    p_tenant_id integer, p_dam_id text, p_calf_sex text, p_birth_date text, p_birth_weight_kg text, p_notes text, p_force text, p_actor_email text
)
RETURNS jsonb
LANGUAGE sql
AS $function$
    -- 128:panel-birth disabled by 128_rollback.sql
    SELECT jsonb_build_object('status', 'disabled', 'written', 0, 'message', 'El registro de partos desde esta pantalla está desactivado. Usa el asistente.')
$function$;
DO $$ BEGIN RAISE NOTICE '128 rollback: OK'; END $$;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 128 ROLLBACK COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 128 rollback rolled back ***'
\endif
\endif
