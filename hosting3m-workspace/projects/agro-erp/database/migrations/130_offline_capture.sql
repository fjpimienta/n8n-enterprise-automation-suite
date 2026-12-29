-- 130_offline_capture.sql
-- Records captured without a connection (palm counts and palm expenses) reach the database exactly once.
--
-- Why: the forms insert as soon as they arrive. When the answer is lost and the user saves again, the count or the expense is recorded twice; and a
-- count sent days later would silently replace a newer one.
--
-- What it adds:
--   1. offline_capture_ledger: one row per company, user and capture id, written in the SAME transaction as the record. It keeps an md5 of the
--      data and the ids of the result, never amounts or notes.
--   2. sp_offline_capture(...): the only entry for records saved on a device. It repeats no business rule: it calls sp_agri_record_expense and
--      sp_agri_record_row_census, which check role, company, parents, amounts and dates. Answers (jsonb, key "status"):
--        recorded   saved now, or already saved by an earlier attempt ("repeated": true)
--        confirm    nothing saved; the user has to accept "code": OLD_DATE | POSSIBLE_DUPLICATE | COUNT_CHANGED
--        rejected   nothing saved; "message" says why, and the user corrects or discards it
--   3. crud_models rows: 'offline_capture' (call_sp only) and 'offline_capture_ledger' (closed: a missing row would let an ADMIN auto-register it).
-- What it changes:
--   4. agri_row_census_history.census_date (new, nullable): the day of the count. Until now the history only kept the moment of recording.
--      sp_agri_record_row_census and fn_agri_row_census_history are the ones of 080 plus that column. Old rows stay NULL.
--
-- Company and user come from the gateway (x-tenant-id with a verified membership, and the token), never from the payload.
-- Rollback: 130_rollback.sql. State: 130_state_check.sql. Tests: 130_tests.sql. Runbook: 130_RUNBOOK.md.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 130_offline_capture.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 130_offline_capture.sql  (COMMIT)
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
    v_sp   text := (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.sp_agri_record_row_census(integer,uuid,integer,character varying,date,text,character varying,integer)'));
    v_hist text := (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.fn_agri_row_census_history()'));
BEGIN
    IF v_sp IS NULL OR v_hist IS NULL
       OR to_regprocedure('public.sp_agri_record_expense(integer,uuid,uuid,uuid,date,numeric,numeric,character varying,character varying,text,boolean,character varying,character varying)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: migrations 080 and 081 are not applied here. Nothing was changed.';
    END IF;
    -- Drift guard: the two functions replaced below must be the ones of 080 or of this file.
    IF v_sp NOT IN ('b07312e5b6047c0c673708861bc2d6d4', 'eac1dcc8b710762ffa21664640d97090') OR v_hist NOT IN ('51ac98a29463d3a26a7042f2b4c835fd', 'a25eca5c126648cb0306ef1227246922') THEN
        RAISE EXCEPTION 'ABORT: sp_agri_record_row_census or fn_agri_row_census_history differ from the repository. Nothing was changed.';
    END IF;
    IF to_regclass('public.offline_capture_ledger') IS NOT NULL
       AND coalesce(obj_description(to_regclass('public.offline_capture_ledger'), 'pg_class'), '') NOT LIKE '130:%' THEN
        RAISE EXCEPTION 'ABORT: another offline_capture_ledger already exists. Nothing was changed.';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'sp_offline_capture' AND prosrc NOT LIKE '%130:offline-capture%') THEN
        RAISE EXCEPTION 'ABORT: another sp_offline_capture already exists. Nothing was changed.';
    END IF;
END $$;

-- 1) Day of the count in the history ----------------------------------------------------------------------------------------------------------

ALTER TABLE public.agri_row_census_history ADD COLUMN IF NOT EXISTS census_date date;
COMMENT ON COLUMN public.agri_row_census_history.census_date IS
  '130: day the plants were counted (Mexico City). NULL in rows recorded before 130 and in ALTA rows; changed_at is when it was recorded.';

CREATE OR REPLACE FUNCTION public.fn_agri_row_census_history()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_reason text;
    -- 130:offline-capture: the day the plants were counted; changed_at keeps the moment it was recorded.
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
        (row_id, id_company, previous_positions, new_positions, previous_alive, new_alive, reason, changed_by, notes, census_date)
    VALUES
        (NEW.id, NEW.id_company,
         CASE WHEN TG_OP = 'UPDATE' THEN OLD.planting_positions END, NEW.planting_positions,
         CASE WHEN TG_OP = 'UPDATE' THEN OLD.alive_plants END, NEW.alive_plants,
         v_reason,
         public.fn_agri_setting('app.agri_census_user'),
         public.fn_agri_setting('app.agri_census_notes'),
         CASE WHEN TG_OP = 'UPDATE' THEN public.fn_agri_setting('app.agri_census_date')::date END);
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
    PERFORM set_config('app.agri_census_date', v_date::text, true);  -- 130:offline-capture
    -- When something changes, trg_agri_rows_census_history writes the history row (reason + actor above).
    UPDATE public.agri_rows
       SET planting_positions = v_positions,
           alive_plants = p_alive_plants,
           last_census_date = greatest(coalesce(last_census_date, v_date), v_date)
     WHERE id = p_row_id;
    PERFORM set_config('app.agri_census_reason', '', true);
    PERFORM set_config('app.agri_census_user', '', true);
    PERFORM set_config('app.agri_census_notes', '', true);
    PERFORM set_config('app.agri_census_date', '', true);

    -- A CENSO that confirms the same numbers still leaves a record (previous = new). Written here, only when
    -- nothing changed, so it never duplicates the trigger's row.
    IF NOT v_changed AND v_reason = 'CENSO' THEN
        INSERT INTO public.agri_row_census_history
            (row_id, id_company, previous_positions, new_positions, previous_alive, new_alive, reason, changed_by, notes, census_date)
        VALUES
            (p_row_id, p_tenant_id, v_positions, v_positions, p_alive_plants, p_alive_plants,
             'CENSO', NULLIF(v_actor, ''), NULLIF(p_notes, ''), v_date);
    END IF;

    RETURN jsonb_build_object('success', true, 'row_id', p_row_id, 'reason', v_reason, 'census_date', v_date,
                              'previous_alive', v_row.alive_plants, 'alive_plants', p_alive_plants,
                              'previous_positions', v_row.planting_positions, 'planting_positions', v_positions,
                              'changed', v_changed);
END;
$$;

-- 2) Ledger ------------------------------------------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.offline_capture_ledger (
    id_company   integer     NOT NULL REFERENCES public.companys (id_company),
    user_email   text        NOT NULL CHECK (user_email = lower(btrim(user_email)) AND user_email <> ''),
    capture_id   uuid        NOT NULL,
    kind         text        NOT NULL CHECK (kind IN ('PALM_EXPENSE', 'PALM_CENSUS')),
    payload_md5  text        NOT NULL,
    result       jsonb       NOT NULL,
    accepted     text        NOT NULL DEFAULT '',
    recorded_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (id_company, user_email, capture_id)
);
COMMENT ON TABLE public.offline_capture_ledger IS
  '130: records sent from a device, by company and user. Written only by sp_offline_capture, with the record. No amounts or notes. Closed in crud_models.';

-- 3) Entry point -------------------------------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sp_offline_capture(
    p_tenant_id integer, p_capture_id text, p_kind text, p_payload text, p_accept text, p_actor_email varchar
)
RETURNS jsonb
LANGUAGE plpgsql
AS $function$
DECLARE
    c_max_days  constant integer := 30;
    v_email     text := lower(btrim(coalesce(p_actor_email, '')));
    v_accept    text[] := string_to_array(replace(upper(coalesce(p_accept, '')), ' ', ''), ',');
    v_today     date := public.fn_agri_today_cdmx();
    v_id        uuid;
    v_md5       text;
    d           jsonb;
    v_date      date;
    v_seen      public.offline_capture_ledger;
    v_row       record;
    v_alive     integer;
    v_base      integer;
    v_res       jsonb;
BEGIN
    -- 130:offline-capture (marker used by the migration, its rollback and its state check)
    IF p_tenant_id IS NULL OR lower(btrim(coalesce(p_capture_id, ''))) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR p_kind IS NULL OR p_kind NOT IN ('PALM_EXPENSE', 'PALM_CENSUS') THEN
        RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'El registro llegó incompleto. Actualiza la app e inténtalo de nuevo.');
    END IF;
    IF public.fn_agri_actor_role(p_tenant_id, v_email) IS NULL THEN
        RETURN jsonb_build_object('status', 'rejected', 'code', 'FORBIDDEN', 'message', 'Tu usuario no tiene acceso activo a esta empresa.');
    END IF;
    v_id := btrim(p_capture_id)::uuid;

    -- One capture at a time per company: copies of the same record wait here and then find the ledger row, and two equal expenses see each other.
    PERFORM pg_advisory_xact_lock(130, p_tenant_id);

    BEGIN
        d := p_payload::jsonb;
        IF jsonb_typeof(d) IS DISTINCT FROM 'object' THEN RAISE invalid_text_representation; END IF;
        v_md5 := md5(p_kind || d::text);

        SELECT * INTO v_seen FROM public.offline_capture_ledger WHERE id_company = p_tenant_id AND user_email = v_email AND capture_id = v_id;
        IF FOUND THEN
            IF v_seen.payload_md5 <> v_md5 THEN
                RETURN jsonb_build_object('status', 'rejected', 'code', 'ID_REUSED', 'message', 'Este registro ya se había guardado con otros datos. Revísalo en el sistema y quítalo de Pendientes.');
            END IF;
            RETURN v_seen.result || jsonb_build_object('status', 'recorded', 'repeated', true);
        END IF;

        v_date := (d->>CASE p_kind WHEN 'PALM_EXPENSE' THEN 'expense_date' ELSE 'census_date' END)::date;
        IF v_date IS NULL THEN
            RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'Falta la fecha del registro.');
        END IF;
        IF v_date < v_today - c_max_days AND NOT 'OLD_DATE' = ANY (v_accept) THEN
            RETURN jsonb_build_object('status', 'confirm', 'code', 'OLD_DATE', 'message',
                format('La fecha del registro es %s, de hace más de %s días. Confirma que es correcta.', to_char(v_date, 'DD/MM/YYYY'), c_max_days));
        END IF;

        IF p_kind = 'PALM_EXPENSE' THEN
            -- Any user and any channel: the same expense may have been recorded from the chat or by somebody else.
            IF NOT 'POSSIBLE_DUPLICATE' = ANY (v_accept) AND EXISTS (
                SELECT 1 FROM public.agri_expenses e
                 WHERE e.id_company = p_tenant_id AND NOT e.is_void AND e.category_id = (d->>'category_id')::uuid
                   AND e.amount = (d->>'amount')::numeric AND e.expense_date = v_date
                   AND e.plantation_id IS NOT DISTINCT FROM (d->>'plantation_id')::uuid AND e.lot_id IS NOT DISTINCT FROM (d->>'lot_id')::uuid) THEN
                RETURN jsonb_build_object('status', 'confirm', 'code', 'POSSIBLE_DUPLICATE', 'message',
                    'Ya hay un gasto con la misma categoría, monto, fecha y lugar. Confirma solo si es otro gasto.');
            END IF;
            v_res := public.sp_agri_record_expense(p_tenant_id, (d->>'plantation_id')::uuid, (d->>'lot_id')::uuid, (d->>'category_id')::uuid, v_date,
                (d->>'amount')::numeric, (d->>'quantity')::numeric, (d->>'unit_code')::varchar, (d->>'supplier_name')::varchar, d->>'description',
                (d->>'is_invoiced')::boolean, (d->>'invoice_folio')::varchar, v_email::varchar);
            v_res := jsonb_build_object('expense_id', v_res->>'expense_id');
        ELSE
            v_alive := (d->>'alive_plants')::integer;
            v_base := (d->>'base_alive')::integer;  -- what the user saw on the device when counting
            SELECT r.alive_plants, r.last_census_date INTO v_row FROM public.agri_rows r
             WHERE r.id = (d->>'row_id')::uuid AND r.id_company = p_tenant_id FOR UPDATE;
            IF FOUND AND NOT 'COUNT_CHANGED' = ANY (v_accept) AND v_row.alive_plants IS DISTINCT FROM v_alive
               AND (v_row.last_census_date > v_date OR v_row.alive_plants <> v_base) THEN
                RETURN jsonb_build_object('status', 'confirm', 'code', 'COUNT_CHANGED', 'message',
                    format('La fila cambió desde que la contaste: ahora tiene %s plantas vivas (último conteo: %s). Tu conteo es de %s, del %s. Confirma solo si el tuyo debe quedar.',
                           v_row.alive_plants, coalesce(to_char(v_row.last_census_date, 'DD/MM/YYYY'), 'sin fecha'), v_alive, to_char(v_date, 'DD/MM/YYYY')));
            END IF;
            v_res := public.sp_agri_record_row_census(p_tenant_id, (d->>'row_id')::uuid, v_alive, (d->>'reason')::varchar, v_date, d->>'notes',
                v_email::varchar, (d->>'planting_positions')::integer);
            v_res := jsonb_build_object('row_id', v_res->>'row_id', 'changed', v_res->'changed');
        END IF;

        INSERT INTO public.offline_capture_ledger (id_company, user_email, capture_id, kind, payload_md5, result, accepted)
        VALUES (p_tenant_id, v_email, v_id, p_kind, v_md5, v_res, array_to_string(v_accept, ','));
    EXCEPTION
        -- Business rules (P00xx, message in Spanish) and unreadable values: nothing was saved, the user corrects or discards the record.
        -- Any other error goes up as a gateway error and the device keeps the record to try again.
        WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range OR string_data_right_truncation THEN
            RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'Uno de los datos del registro no es válido. Corrígelo e inténtalo de nuevo.');
        WHEN OTHERS THEN
            IF SQLSTATE NOT LIKE 'P00%' OR SQLSTATE < 'P0080' THEN RAISE; END IF;
            RETURN jsonb_build_object('status', 'rejected', 'code', SQLSTATE, 'message', SQLERRM);
    END;
    RETURN v_res || jsonb_build_object('status', 'recorded', 'repeated', false);
END;
$function$;
COMMENT ON FUNCTION public.sp_offline_capture(integer, text, text, text, text, varchar) IS
  '130: records a palm count or expense captured on a device, exactly once per company, user and capture id.';

-- 4) Gateway models ----------------------------------------------------------------------------------------------------------------------------

INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, default_filter, schema_json, allowed_ops, hooks,
                                allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant)
VALUES
  ('offline_capture', 'sp_offline_capture', 'capture_id', '["capture_id","kind","payload","accept","actor_email"]', NULL, '{}', '{INSERT}', '{"pre":[],"post":[]}',
   'NONE', 'ADMIN,OWNER,EDITOR', 'NONE', 'NONE', '[]', false, true),
  ('offline_capture_ledger', 'offline_capture_ledger', 'capture_id', '[]', NULL, '{}', '{}', '{"pre":[],"post":[]}', 'NONE', 'NONE', 'NONE', 'NONE', '[]', false, true)
ON CONFLICT (model_name) DO UPDATE SET
    table_name = EXCLUDED.table_name, primary_key = EXCLUDED.primary_key, allowed_fields = EXCLUDED.allowed_fields, allowed_ops = EXCLUDED.allowed_ops,
    allowed_roles_select = EXCLUDED.allowed_roles_select, allowed_roles_insert = EXCLUDED.allowed_roles_insert,
    allowed_roles_update = EXCLUDED.allowed_roles_update, allowed_roles_delete = EXCLUDED.allowed_roles_delete,
    is_global = EXCLUDED.is_global, sp_requires_tenant = EXCLUDED.sp_requires_tenant;

DO $$ BEGIN RAISE NOTICE '130: OK'; END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 130 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 130 rolled back ***'
\endif
\endif
