-- 128_panel_birth.sql
-- "Parto Registrado" of the health form creates the calf.
--
-- Why: the form saved a PARTO row in cattle_health_logs and nothing else: no calf, no birth event, and the dam stayed PREÑADA. The agents already
-- register births with sp_repro_register_birth (087), which creates the calf, links it to its dam and moves the dam to VACÍA. The panel cannot call
-- it as it is: the gateway passes the company as a number and that procedure takes text.
--
-- What it adds (nothing existing is modified):
--   1. sp_register_birth_panel(...): checks the role of the caller in that company (ADMIN or EDITOR), takes the species from the dam and delegates to
--      sp_repro_register_birth, which validates membership, dam, date, weight and possible duplicates. It writes nothing by itself.
--   2. crud_models row 'register_birth_panel' (call_sp, ADMIN and EDITOR). The gateway passes the checked company first and the e-mail of the token.
-- Every read and write is filtered by the company. It also needs the matching entry of the gateway node "Build Query" (Part 2 of the runbook).
-- The old model 'nacimiento' is not used on purpose: it skips the membership, dam and duplicate checks.
--
-- Rollback: 128_rollback.sql. State: 128_state_check.sql. Tests: 128_tests.sql. Runbook: 128_RUNBOOK.md.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 128_panel_birth.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 128_panel_birth.sql  (COMMIT)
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
    v_oid oid := to_regprocedure('public.sp_register_birth_panel(integer,text,text,text,text,text,text,text)');
BEGIN
    IF to_regprocedure('public.sp_repro_register_birth(text,text,text,text,text,text,text,text,text,text,text,text,text)') IS NULL
       OR to_regprocedure('public.fn_repro_member_role(integer,text)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: migrations 085 / 087 are not applied here. Nothing was changed.';
    END IF;
    IF (SELECT prosrc FROM pg_proc WHERE oid = 'public.sp_repro_register_birth(text,text,text,text,text,text,text,text,text,text,text,text,text)'::regprocedure)
       NOT LIKE '%fn_repro_birth_check_line%' THEN
        RAISE EXCEPTION 'ABORT: sp_repro_register_birth is disabled or is not the one of migration 087. Nothing was changed.';
    END IF;
    IF v_oid IS NOT NULL AND (SELECT prosrc FROM pg_proc WHERE oid = v_oid) NOT LIKE '%128:panel-birth%' THEN
        RAISE EXCEPTION 'ABORT: another sp_register_birth_panel already exists. Nothing was changed.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.crud_models WHERE (model_name = 'register_birth_panel') <> (table_name = 'sp_register_birth_panel')) THEN
        RAISE EXCEPTION 'ABORT: the model name or the procedure is already registered with another pair. Nothing was changed.';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sp_register_birth_panel(
    p_tenant_id integer, p_dam_id text, p_calf_sex text, p_birth_date text, p_birth_weight_kg text, p_notes text, p_force text, p_actor_email text
)
RETURNS jsonb
LANGUAGE plpgsql
AS $function$
DECLARE
    v_role    text;
    v_species text;
BEGIN
    -- 128:panel-birth (marker used by the migration, its rollback and its state check)
    v_role := public.fn_repro_member_role(p_tenant_id, p_actor_email);
    IF v_role IS NULL OR v_role NOT IN ('ADMIN', 'EDITOR') THEN
        RETURN jsonb_build_object('status', 'forbidden', 'written', 0, 'message', 'Tu rol no permite registrar partos en esta empresa.');
    END IF;
    IF public.fn_repro_txt(p_dam_id) IS NULL THEN
        RETURN jsonb_build_object('status', 'invalid', 'code', 'DAM_MISSING', 'written', 0, 'message', 'Falta identificar a la madre.');
    END IF;
    SELECT upper(l.species) INTO v_species FROM public.cattle_livestock l
     WHERE l.id::text = lower(public.fn_repro_txt(p_dam_id)) AND l.tenant_id = p_tenant_id;
    RETURN public.sp_repro_register_birth(
        p_tenant_id => p_tenant_id::text, p_user_email => p_actor_email, p_calf_sex => p_calf_sex, p_dam_id => p_dam_id,
        p_birth_date => p_birth_date, p_birth_weight_kg => p_birth_weight_kg, p_species => v_species, p_notes => p_notes, p_force => p_force);
END;
$function$;
COMMENT ON FUNCTION public.sp_register_birth_panel(integer, text, text, text, text, text, text, text) IS
  '128: birth from the health form of the web panel. Role gate, then sp_repro_register_birth (087). Gateway model register_birth_panel.';

INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, default_filter, schema_json, allowed_ops, hooks,
                                allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant)
VALUES ('register_birth_panel', 'sp_register_birth_panel', 'dam_id',
        '["dam_id","calf_sex","birth_date","birth_weight_kg","notes","force","actor_email"]', NULL, '{}', '{INSERT}', '{"pre":[],"post":[]}',
        'NONE', 'ADMIN,EDITOR', 'NONE', 'NONE', '[]', false, true)
ON CONFLICT (model_name) DO UPDATE SET
    primary_key = EXCLUDED.primary_key, allowed_fields = EXCLUDED.allowed_fields, default_filter = EXCLUDED.default_filter,
    schema_json = EXCLUDED.schema_json, allowed_ops = EXCLUDED.allowed_ops, hooks = EXCLUDED.hooks,
    allowed_roles_select = EXCLUDED.allowed_roles_select, allowed_roles_insert = EXCLUDED.allowed_roles_insert,
    allowed_roles_update = EXCLUDED.allowed_roles_update, allowed_roles_delete = EXCLUDED.allowed_roles_delete,
    joins = EXCLUDED.joins, is_global = EXCLUDED.is_global, sp_requires_tenant = EXCLUDED.sp_requires_tenant;

DO $$ BEGIN RAISE NOTICE '128: OK'; END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 128 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 128 rolled back ***'
\endif
\endif
