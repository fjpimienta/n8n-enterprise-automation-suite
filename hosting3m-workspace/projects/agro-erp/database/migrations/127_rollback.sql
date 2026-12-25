-- 127_rollback.sql: an EDITOR can sell directly again (allowed_roles_insert of salida_ganado back to 'ADMIN,EDITOR'). Deletes nothing.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 127_rollback.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 127_rollback.sql  (COMMIT)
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
    v_roles text;
BEGIN
    SELECT allowed_roles_insert INTO v_roles FROM public.crud_models WHERE model_name = 'salida_ganado' AND table_name = 'sp_procesar_salida_ganado' FOR UPDATE;
    IF v_roles IS NULL THEN RAISE EXCEPTION 'ABORT: model salida_ganado not found.'; END IF;
    IF replace(v_roles, ' ', '') = 'ADMIN,EDITOR' THEN
        RAISE NOTICE '127 rollback: already rolled back, nothing to change';
        RETURN;
    END IF;
    IF v_roles <> 'ADMIN' THEN RAISE EXCEPTION 'ABORT: allowed_roles_insert is "%", expected "ADMIN". Nothing was changed.', v_roles; END IF;
    UPDATE public.crud_models SET allowed_roles_insert = 'ADMIN,EDITOR' WHERE model_name = 'salida_ganado' AND table_name = 'sp_procesar_salida_ganado';
    RAISE NOTICE '127 rollback: OK';
END $$;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 127 ROLLBACK COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 127 rollback rolled back ***'
\endif
\endif
