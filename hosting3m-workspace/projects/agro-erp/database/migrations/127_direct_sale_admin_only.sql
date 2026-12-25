-- 127_direct_sale_admin_only.sql
-- The direct sale of the herd list (gateway model 'salida_ganado' -> sp_procesar_salida_ganado) is accepted from an ADMIN of the active company only.
--
-- Why: the model was registered with allowed_roles_insert = 'ADMIN,EDITOR' (migration 003). A direct sale has no approval, price or guide, so an
-- EDITOR could sell without anybody authorizing it. The screen hides the button, but only the gateway can enforce the rule: v6/CRUD validates a
-- call_sp against allowed_roles_insert, with the role the user has in the company of the request (user_companies).
--
-- What changes: ONE value of ONE row: crud_models.allowed_roles_insert, 'ADMIN,EDITOR' -> 'ADMIN'. Data only: no table, function or view changes.
-- Not affected: the sale requested through the agents and approved in "Autorizaciones" (it does not use this model).
-- The gateway already checks the membership and passes the company as an argument; this file does not touch that.
--
-- DRIFT GUARD: any other current value, or a model that points to another function, aborts and changes nothing. Safe to run twice.
-- Rollback: 127_rollback.sql. State: 127_state_check.sql. Tests: 127_tests.sql. Runbook: 127_RUNBOOK.md.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 127_direct_sale_admin_only.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 127_direct_sale_admin_only.sql  (COMMIT)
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
    v_rows   integer;
    v_roles  text;
    v_before text;
    v_after  text;
BEGIN
    LOCK TABLE public.crud_models IN SHARE ROW EXCLUSIVE MODE;
    SELECT count(*), max(allowed_roles_insert::text) INTO v_rows, v_roles FROM public.crud_models WHERE table_name = 'sp_procesar_salida_ganado';
    IF v_rows <> 1 OR NOT EXISTS (SELECT 1 FROM public.crud_models WHERE model_name = 'salida_ganado' AND table_name = 'sp_procesar_salida_ganado') THEN
        RAISE EXCEPTION 'ABORT: expected exactly one model for sp_procesar_salida_ganado, named salida_ganado (found %). Nothing was changed.', v_rows;
    END IF;
    IF v_roles = 'ADMIN' THEN
        RAISE NOTICE '127: already applied, nothing to change';
        RETURN;
    END IF;
    IF replace(v_roles, ' ', '') IS DISTINCT FROM 'ADMIN,EDITOR' THEN
        RAISE EXCEPTION 'ABORT: allowed_roles_insert is "%", expected "ADMIN,EDITOR". Nothing was changed.', v_roles;
    END IF;
    SELECT md5(string_agg((CASE WHEN c.model_name = 'salida_ganado' THEN to_jsonb(c) - 'allowed_roles_insert' ELSE to_jsonb(c) END)::text, '#' ORDER BY c.model_name))
      INTO v_before FROM public.crud_models c;
    UPDATE public.crud_models SET allowed_roles_insert = 'ADMIN' WHERE model_name = 'salida_ganado' AND table_name = 'sp_procesar_salida_ganado';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    SELECT md5(string_agg((CASE WHEN c.model_name = 'salida_ganado' THEN to_jsonb(c) - 'allowed_roles_insert' ELSE to_jsonb(c) END)::text, '#' ORDER BY c.model_name))
      INTO v_after FROM public.crud_models c;
    IF v_rows <> 1 OR v_before IS DISTINCT FROM v_after THEN
        RAISE EXCEPTION 'ABORT: something else changed in crud_models (rows %). Nothing was saved.', v_rows;
    END IF;
    RAISE NOTICE '127: salida_ganado allowed_roles_insert "%" -> "ADMIN"', v_roles;
    RAISE NOTICE '127: OK';
END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 127 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 127 rolled back ***'
\endif
\endif
