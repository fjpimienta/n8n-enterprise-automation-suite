-- 130_rollback.sql: records saved on a device are refused (they stay on the device) and the count goes back to the code of 080. Nothing is deleted:
-- the ledger, its rows and the census_date column stay. Turn the screen off first (order in 130_RUNBOOK.md).
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 130_rollback.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 130_rollback.sql  (COMMIT)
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
    IF to_regprocedure('public.sp_offline_capture(integer,text,text,text,text,character varying)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: 130 was never applied here.';
    END IF;
    IF (SELECT md5(prosrc) FROM pg_proc WHERE proname = 'sp_agri_record_row_census' AND pronamespace = 'public'::regnamespace) NOT IN ('b07312e5b6047c0c673708861bc2d6d4', 'eac1dcc8b710762ffa21664640d97090')
       OR (SELECT md5(prosrc) FROM pg_proc WHERE proname = 'fn_agri_row_census_history' AND pronamespace = 'public'::regnamespace) NOT IN ('51ac98a29463d3a26a7042f2b4c835fd', 'a25eca5c126648cb0306ef1227246922') THEN
        RAISE EXCEPTION 'ABORT: the count functions changed after 130. Nothing was changed.';
    END IF;
END $$;
CREATE OR REPLACE FUNCTION public.sp_offline_capture(
    p_tenant_id integer, p_capture_id text, p_kind text, p_payload text, p_accept text, p_actor_email varchar
)
RETURNS jsonb
LANGUAGE plpgsql
AS $function$
BEGIN
    -- 130:offline-capture disabled by 130_rollback.sql
    RAISE EXCEPTION 'El envío de registros pendientes está detenido por ahora. Tus registros siguen guardados en este dispositivo.' USING ERRCODE = 'P0084';
END;
$function$;
UPDATE public.crud_models SET allowed_ops = '{}', allowed_roles_insert = 'NONE' WHERE model_name = 'offline_capture';

CREATE OR REPLACE FUNCTION public.fn_agri_row_census_history()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_reason text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_reason := 'ALTA';
    ELSIF NEW.planting_positions IS DISTINCT FROM OLD.planting_positions
          OR NEW.alive_plants IS DISTINCT FROM OLD.alive_plants THEN
        v_reason := coalesce(public.fn_agri_setting('app.agri_census_reason'), 'CORRECCION_CAPTURA');
    ELSE
        RETURN NULL;
    END IF;

    INSERT INTO public.agri_row_census_history
        (row_id, id_company, previous_positions, new_positions, previous_alive, new_alive, reason, changed_by, notes)
    VALUES
        (NEW.id, NEW.id_company,
         CASE WHEN TG_OP = 'UPDATE' THEN OLD.planting_positions END, NEW.planting_positions,
         CASE WHEN TG_OP = 'UPDATE' THEN OLD.alive_plants END, NEW.alive_plants,
         v_reason,
         public.fn_agri_setting('app.agri_census_user'),
         public.fn_agri_setting('app.agri_census_notes'));
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sp_agri_record_row_census(
    p_tenant_id           integer,
    p_row_id              uuid,
    p_alive_plants        integer,
    p_reason              varchar,
    p_census_date         date,
    p_notes               text,
    p_actor_email         varchar,
    p_planting_positions  integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
    c_max_positions  constant integer := 10000;
    v_role           text := public.fn_agri_actor_role(p_tenant_id, p_actor_email);
    v_actor          text := lower(btrim(coalesce(p_actor_email, '')));
    v_reason         text := upper(btrim(coalesce(p_reason, 'CENSO')));
    v_date           date := coalesce(p_census_date, public.fn_agri_today_cdmx());
    v_row            record;
    v_positions      integer;
    v_changed        boolean;
BEGIN
    -- Field operation: the foreman (EDITOR) must be able to record counts (event authorization matrix).
    IF v_role IS NULL OR v_role NOT IN ('ADMIN', 'OWNER', 'EDITOR') THEN
        RAISE EXCEPTION 'Tu rol en la empresa no permite registrar conteos.' USING ERRCODE = 'P0084';
    END IF;
    IF v_reason NOT IN ('CENSO', 'RESIEMBRA', 'PERDIDA', 'CORRECCION_CAPTURA') THEN
        RAISE EXCEPTION 'Motivo no válido: usa CENSO, RESIEMBRA, PERDIDA o CORRECCION_CAPTURA.' USING ERRCODE = 'P0087';
    END IF;
    IF v_date > public.fn_agri_today_cdmx() THEN
        RAISE EXCEPTION 'La fecha del conteo no puede ser futura.' USING ERRCODE = 'P0083';
    END IF;

    SELECT r.id, r.planting_positions, r.alive_plants, r.last_census_date, r.is_active,
           l.is_active AS lot_active, p.is_active AS plantation_active
      INTO v_row
      FROM public.agri_rows r
      JOIN public.agri_lots l ON l.id = r.lot_id AND l.id_company = r.id_company
      JOIN public.agri_plantations p ON p.id = l.plantation_id AND p.id_company = l.id_company
     WHERE r.id = p_row_id AND r.id_company = p_tenant_id
       FOR UPDATE OF r;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'La fila no existe o no pertenece a la empresa activa.' USING ERRCODE = 'P0080';
    END IF;
    IF NOT (v_row.is_active AND v_row.lot_active AND v_row.plantation_active) THEN
        RAISE EXCEPTION 'La fila, su lote o su plantación están inactivos.' USING ERRCODE = 'P0081';
    END IF;

    -- Planting positions: optional; only ADMIN / OWNER may change them (EDITOR changes alive_plants only).
    v_positions := coalesce(p_planting_positions, v_row.planting_positions);
    IF v_positions < 0 OR v_positions > c_max_positions THEN
        RAISE EXCEPTION 'Los puntos de plantación deben estar entre 0 y %.', c_max_positions USING ERRCODE = 'P0087';
    END IF;
    IF v_positions <> v_row.planting_positions AND v_role NOT IN ('ADMIN', 'OWNER') THEN
        RAISE EXCEPTION 'Solo un administrador de la empresa puede cambiar los puntos de plantación de una fila.'
            USING ERRCODE = 'P0084';
    END IF;
    -- Validated against the FINAL values.
    IF p_alive_plants IS NULL OR p_alive_plants < 0 OR p_alive_plants > v_positions THEN
        RAISE EXCEPTION 'El conteo (%) debe estar entre 0 y los % puntos de plantación de la fila.',
            coalesce(p_alive_plants::text, 'vacío'), v_positions USING ERRCODE = 'P0087';
    END IF;

    v_changed := p_alive_plants <> v_row.alive_plants OR v_positions <> v_row.planting_positions;

    PERFORM set_config('app.agri_census_reason', v_reason, true);
    PERFORM set_config('app.agri_census_user', v_actor, true);
    PERFORM set_config('app.agri_census_notes', coalesce(p_notes, ''), true);
    -- When something changes, trg_agri_rows_census_history writes the history row (reason + actor above).
    UPDATE public.agri_rows
       SET planting_positions = v_positions,
           alive_plants = p_alive_plants,
           last_census_date = greatest(coalesce(last_census_date, v_date), v_date)
     WHERE id = p_row_id;
    PERFORM set_config('app.agri_census_reason', '', true);
    PERFORM set_config('app.agri_census_user', '', true);
    PERFORM set_config('app.agri_census_notes', '', true);

    -- A CENSO that confirms the same numbers still leaves a record (previous = new). Written here, only when
    -- nothing changed, so it never duplicates the trigger's row.
    IF NOT v_changed AND v_reason = 'CENSO' THEN
        INSERT INTO public.agri_row_census_history
            (row_id, id_company, previous_positions, new_positions, previous_alive, new_alive, reason, changed_by, notes)
        VALUES
            (p_row_id, p_tenant_id, v_positions, v_positions, p_alive_plants, p_alive_plants,
             'CENSO', NULLIF(v_actor, ''), NULLIF(p_notes, ''));
    END IF;

    RETURN jsonb_build_object('success', true, 'row_id', p_row_id, 'reason', v_reason, 'census_date', v_date,
                              'previous_alive', v_row.alive_plants, 'alive_plants', p_alive_plants,
                              'previous_positions', v_row.planting_positions, 'planting_positions', v_positions,
                              'changed', v_changed);
END;
$$;

DO $$ BEGIN RAISE NOTICE '130 rollback: OK'; END $$;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 130 ROLLBACK COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 130 rollback rolled back ***'
\endif
\endif
