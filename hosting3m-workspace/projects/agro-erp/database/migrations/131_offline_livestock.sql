-- 131_offline_livestock.sql
-- Livestock weights, health events, expenses and births captured without a connection reach the database exactly once; a weigh-in of an earlier
-- day no longer replaces a newer weight.
--
-- What it changes:
--   1. sp_offline_capture (130): same signature, answers and palm behaviour, plus four kinds: LIVESTOCK_WEIGHT, LIVESTOCK_HEALTH, LIVESTOCK_EXPENSE
--      and LIVESTOCK_BIRTH. The gateway does not change. Each kind accepts the roles its online form accepts today (allowed_roles_insert of its
--      gateway model); a birth goes through sp_register_birth_panel (128). New question: ANIMAL_LEFT (the animal is no longer in the herd).
--   2. The kind check of offline_capture_ledger accepts the new kinds.
--   3. update_current_weight(), the trigger of cattle_weight_logs: one condition is added at its start and the rest stays as it is in the database.
--      A weigh-in is recorded always, but it changes current_weight_kg only when the animal has no weigh-in of a later day (Mexico City). A weigh-in dated
--      after today is a typing error and never blocks the others. It applies to every channel: panel, chat, WhatsApp, births and sales. No stored
--      weight is recalculated.
--   4. offline_livestock_backup_131: the code of both functions before this migration, for the rollback.
-- The code of update_current_weight() is not in the repository: the migration aborts unless it looks like the documented one.
--
-- Company and user come from the gateway, never from the payload; every read and write is filtered by the company.
-- Rollback: 131_rollback.sql. State: 131_state_check.sql. Tests: 131_tests.sql. Runbook: 131_RUNBOOK.md.
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 131_offline_livestock.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 131_offline_livestock.sql  (COMMIT)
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
    v_sp     text := (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.sp_offline_capture(integer,text,text,text,text,character varying)'));
    v_weight oid := to_regprocedure('public.update_current_weight()');
    v_src    text := (SELECT regexp_replace(prosrc, '--[^\n]*', '', 'g') FROM pg_proc WHERE oid = to_regprocedure('public.update_current_weight()'));
BEGIN
    IF v_sp IS NULL OR to_regprocedure('public.sp_register_birth_panel(integer,text,text,text,text,text,text,text)') IS NULL
       OR to_regprocedure('public.fn_event_ts_cdmx(timestamp without time zone,timestamp without time zone)') IS NULL
       OR to_regprocedure('public.fn_reject_palm_company(integer)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: migrations 067, 082, 128 and 130 are not all applied here. Nothing was changed.';
    END IF;
    -- Drift guards
    IF md5(v_sp) <> '863700cd94bc013db9bbbbac52abb865' AND v_sp NOT LIKE '%131:offline-livestock%' THEN
        RAISE EXCEPTION 'ABORT: sp_offline_capture is not the one of migration 130. Nothing was changed.';
    END IF;
    IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.cattle_weight_logs'::regclass AND t.tgfoid = v_weight AND NOT t.tgisinternal
           AND t.tgenabled = 'O' AND (t.tgtype & 1) = 1 AND (t.tgtype & 2) = 0 AND (t.tgtype & 4) = 4) <> 1 THEN
        RAISE EXCEPTION 'ABORT: cattle_weight_logs has no single AFTER INSERT row trigger with update_current_weight(). Nothing was changed.';
    END IF;
    IF v_src NOT LIKE '%131:offline-livestock%' AND (SELECT prosrc FROM pg_proc WHERE oid = v_weight) NOT LIKE '%131:offline-livestock%'
       AND (regexp_count(v_src, '\mbegin\M', 1, 'i') <> 1 OR regexp_count(v_src, '\mupdate\M', 1, 'i') <> 1
            OR v_src !~* 'update\s+(public\.)?cattle_livestock\M' OR v_src !~* 'current_weight_kg\s*=\s*new\.weight_kg'
            OR v_src !~* 'id\s*=\s*new\.livestock_id' OR v_src ~* '\m(insert|delete|execute|perform|if|raise)\M') THEN
        RAISE EXCEPTION 'ABORT: update_current_weight() is not the documented one. Send its code (query in 131_RUNBOOK.md, step 1). Nothing was changed.';
    END IF;
    IF (SELECT count(*) FROM public.crud_models WHERE model_name IN ('cattle_weight_logs', 'cattle_health_logs', 'cattle_expenses', 'register_birth_panel')) <> 4 THEN
        RAISE EXCEPTION 'ABORT: a livestock model is missing in crud_models. Nothing was changed.';
    END IF;
END $$;

-- 1) Code before this migration (first run only) ------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.offline_livestock_backup_131 (
    object_name text PRIMARY KEY,
    definition  text        NOT NULL,
    saved_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.offline_livestock_backup_131 IS '131: code replaced by the migration, read by 131_rollback.sql. Closed in crud_models.';
INSERT INTO public.offline_livestock_backup_131 (object_name, definition)
SELECT p.proname, pg_get_functiondef(p.oid) FROM pg_proc p
 WHERE p.oid IN ('public.update_current_weight()'::regprocedure, 'public.sp_offline_capture(integer,text,text,text,text,character varying)'::regprocedure)
   AND p.prosrc NOT LIKE '%131:offline-livestock%'
ON CONFLICT (object_name) DO NOTHING;
INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, default_filter, schema_json, allowed_ops, hooks,
                                allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete, joins, is_global, sp_requires_tenant)
VALUES ('offline_livestock_backup_131', 'offline_livestock_backup_131', 'object_name', '[]', NULL, '{}', '{}', '{"pre":[],"post":[]}',
        'NONE', 'NONE', 'NONE', 'NONE', '[]', false, true)
ON CONFLICT (model_name) DO NOTHING;

-- 2) A weigh-in of an earlier day does not replace the current weight ------------------------------------------------------------------------------

DO $$
DECLARE
    v_oid oid := 'public.update_current_weight()'::regprocedure;
    v_src text := (SELECT prosrc FROM pg_proc WHERE oid = v_oid);
    v_new text;
BEGIN
    IF v_src LIKE '%131:offline-livestock%' THEN RETURN; END IF;
    v_new := regexp_replace(v_src, '\mbegin\M', $guard$BEGIN
    -- 131:offline-livestock: a weigh-in of an earlier day is kept in the history and does not replace a newer weight. One dated after today does not count.
    IF EXISTS (SELECT 1 FROM public.cattle_weight_logs w
                WHERE w.livestock_id = NEW.livestock_id AND w.id <> NEW.id
                  AND public.fn_event_ts_cdmx(w.log_date, w.created_at)::date > public.fn_event_ts_cdmx(NEW.log_date, NEW.created_at)::date
                  AND public.fn_event_ts_cdmx(w.log_date, w.created_at)::date <= public.fn_agri_today_cdmx()) THEN
        RETURN NULL;
    END IF;$guard$, 'i');
    EXECUTE replace(pg_get_functiondef(v_oid), v_src, v_new);
    IF (SELECT prosrc FROM pg_proc WHERE oid = v_oid) IS DISTINCT FROM v_new THEN
        RAISE EXCEPTION 'ABORT: update_current_weight() was not updated. Nothing was changed.';
    END IF;
END $$;

-- 3) Ledger and entry point --------------------------------------------------------------------------------------------------------------------

ALTER TABLE public.offline_capture_ledger DROP CONSTRAINT offline_capture_ledger_kind_check;
ALTER TABLE public.offline_capture_ledger ADD CONSTRAINT offline_capture_ledger_kind_check
  CHECK (kind IN ('PALM_EXPENSE', 'PALM_CENSUS', 'LIVESTOCK_WEIGHT', 'LIVESTOCK_HEALTH', 'LIVESTOCK_EXPENSE', 'LIVESTOCK_BIRTH'));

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
    v_role      text;
    v_animal    record;
    v_type      text;
    v_text      text;
    v_number    numeric;
BEGIN
    -- 130:offline-capture 131:offline-livestock (markers used by the migrations, their rollbacks and their state checks)
    IF p_tenant_id IS NULL OR lower(btrim(coalesce(p_capture_id, ''))) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR p_kind IS NULL OR p_kind NOT IN ('PALM_EXPENSE', 'PALM_CENSUS', 'LIVESTOCK_WEIGHT', 'LIVESTOCK_HEALTH', 'LIVESTOCK_EXPENSE', 'LIVESTOCK_BIRTH') THEN
        RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'El registro llegó incompleto. Actualiza la app e inténtalo de nuevo.');
    END IF;
    v_role := public.fn_agri_actor_role(p_tenant_id, v_email);
    IF v_role IS NULL THEN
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

        v_date := (d->>CASE p_kind WHEN 'PALM_EXPENSE' THEN 'expense_date' WHEN 'PALM_CENSUS' THEN 'census_date' ELSE 'event_date' END)::date;
        IF v_date IS NULL THEN
            RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'Falta la fecha del registro.');
        END IF;
        IF v_date < v_today - c_max_days AND NOT 'OLD_DATE' = ANY (v_accept) THEN
            RETURN jsonb_build_object('status', 'confirm', 'code', 'OLD_DATE', 'message',
                format('La fecha del registro es %s, de hace más de %s días. Confirma que es correcta.', to_char(v_date, 'DD/MM/YYYY'), c_max_days));
        END IF;

        IF p_kind LIKE 'LIVESTOCK%' THEN
            PERFORM public.fn_reject_palm_company(p_tenant_id);
            -- Same roles as the online form: the ones its gateway model accepts for insert.
            IF NOT EXISTS (SELECT 1 FROM public.crud_models m
                            WHERE m.model_name = CASE p_kind WHEN 'LIVESTOCK_WEIGHT' THEN 'cattle_weight_logs' WHEN 'LIVESTOCK_HEALTH' THEN 'cattle_health_logs'
                                                             WHEN 'LIVESTOCK_EXPENSE' THEN 'cattle_expenses' ELSE 'register_birth_panel' END
                              AND v_role = ANY (string_to_array(replace(upper(m.allowed_roles_insert), ' ', ''), ','))) THEN
                RETURN jsonb_build_object('status', 'rejected', 'code', 'FORBIDDEN', 'message', 'Tu rol en la empresa no permite este registro.');
            END IF;
            IF v_date > v_today THEN
                RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'La fecha del registro no puede ser futura.');
            END IF;
            -- The animal belongs to the company of the session. Only an expense may have none.
            IF d->>'livestock_id' IS NOT NULL OR p_kind <> 'LIVESTOCK_EXPENSE' THEN
                SELECT l.id, upper(btrim(l.current_status::text)) AS status INTO v_animal FROM public.cattle_livestock l
                 WHERE l.id = (d->>'livestock_id')::uuid AND l.tenant_id = p_tenant_id FOR UPDATE;
                IF NOT FOUND THEN
                    RETURN jsonb_build_object('status', 'rejected', 'code', 'NOT_FOUND', 'message', 'El animal no existe en la empresa activa.');
                END IF;
                IF p_kind IN ('LIVESTOCK_WEIGHT', 'LIVESTOCK_HEALTH') AND NOT 'ANIMAL_LEFT' = ANY (v_accept)
                   AND v_animal.status IN ('VENDIDO', 'BAJA_MORTANDAD', 'FINALIZADO', 'BAJA_DEPURACION_DATOS') THEN
                    RETURN jsonb_build_object('status', 'confirm', 'code', 'ANIMAL_LEFT', 'message',
                        'El animal ya salió del hato (' || lower(replace(v_animal.status, '_', ' ')) || '). Confirma solo si el registro es de antes de su salida.');
                END IF;
            END IF;
        END IF;

        IF p_kind = 'LIVESTOCK_WEIGHT' THEN
            v_number := round((d->>'weight_kg')::numeric, 2);
            IF v_number IS NULL OR v_number = 'NaN' OR v_number < 1 THEN
                RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'El peso debe ser de 1 kg o más.');
            END IF;
            IF NOT 'POSSIBLE_DUPLICATE' = ANY (v_accept) AND EXISTS (
                SELECT 1 FROM public.cattle_weight_logs w WHERE w.livestock_id = v_animal.id AND w.weight_kg = v_number
                   AND public.fn_event_ts_cdmx(w.log_date, w.created_at)::date = v_date) THEN
                RETURN jsonb_build_object('status', 'confirm', 'code', 'POSSIBLE_DUPLICATE', 'message',
                    'Este animal ya tiene un pesaje con el mismo peso y la misma fecha. Confirma solo si es otro pesaje.');
            END IF;
            INSERT INTO public.cattle_weight_logs (livestock_id, weight_kg, log_date, source_device)
            VALUES (v_animal.id, v_number, v_date, 'CAPTURA_MANUAL') RETURNING jsonb_build_object('weight_log_id', id) INTO v_res;
        ELSIF p_kind = 'LIVESTOCK_HEALTH' THEN
            v_type := upper(btrim(coalesce(d->>'event_type', '')));
            v_text := btrim(coalesce(d->>'description', ''));
            -- A birth creates a calf: it has its own kind.
            IF v_type NOT IN ('VACUNACION', 'PALPACION', 'MONTA') THEN
                RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'El tipo de evento no es válido.');
            END IF;
            IF v_type = 'PALPACION' AND (coalesce(d->>'resultado', '') NOT IN ('VACIA', 'PREÑADA') OR coalesce((d->>'dias_gestacion')::integer, 0) NOT BETWEEN 0 AND 400) THEN
                RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'Revisa el resultado y los días de gestación de la palpación.');
            END IF;
            IF NOT 'POSSIBLE_DUPLICATE' = ANY (v_accept) AND EXISTS (
                SELECT 1 FROM public.cattle_health_logs h WHERE h.livestock_id = v_animal.id AND upper(h.event_type) = v_type
                   AND public.fn_event_ts_cdmx(h.event_date, h.created_at)::date = v_date
                   AND (v_type = 'PALPACION' OR lower(btrim(coalesce(h.description, ''))) = lower(v_text))) THEN
                RETURN jsonb_build_object('status', 'confirm', 'code', 'POSSIBLE_DUPLICATE', 'message',
                    'Este animal ya tiene un registro igual de sanidad con la misma fecha. Confirma solo si es otro.');
            END IF;
            INSERT INTO public.cattle_health_logs (livestock_id, event_type, event_date, description, medicines_json)
            VALUES (v_animal.id, v_type, v_date, v_text, CASE WHEN v_type = 'PALPACION' THEN jsonb_build_object('resultado', d->>'resultado',
                'dias_gestacion', CASE WHEN d->>'resultado' = 'PREÑADA' THEN coalesce((d->>'dias_gestacion')::integer, 0) ELSE 0 END,
                'condicion_utero', d->>'condicion_utero', 'ovario_afectado', d->>'ovario_afectado') ELSE '{}'::jsonb END)
            RETURNING jsonb_build_object('health_log_id', id) INTO v_res;
        ELSIF p_kind = 'LIVESTOCK_EXPENSE' THEN
            v_type := btrim(coalesce(d->>'category', ''));
            v_number := round((d->>'amount')::numeric, 2);
            IF v_type = '' OR v_number IS NULL OR v_number = 'NaN' OR v_number <= 0 THEN
                RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'El gasto necesita categoría y un monto mayor a cero.');
            END IF;
            IF d->>'health_event_id' IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM public.cattle_health_logs h JOIN public.cattle_livestock l ON l.id = h.livestock_id AND l.tenant_id = p_tenant_id
                 WHERE h.id = (d->>'health_event_id')::uuid AND h.livestock_id = (d->>'livestock_id')::uuid) THEN
                RETURN jsonb_build_object('status', 'rejected', 'code', 'NOT_FOUND', 'message', 'El evento de sanidad no corresponde al animal del gasto.');
            END IF;
            -- Any user and any channel, as in palm.
            IF NOT 'POSSIBLE_DUPLICATE' = ANY (v_accept) AND EXISTS (
                SELECT 1 FROM public.cattle_expenses e
                 WHERE e.tenant_id = p_tenant_id AND upper(btrim(e.category)) = upper(v_type) AND e.amount = v_number AND e.expense_date = v_date
                   AND e.livestock_id IS NOT DISTINCT FROM (d->>'livestock_id')::uuid) THEN
                RETURN jsonb_build_object('status', 'confirm', 'code', 'POSSIBLE_DUPLICATE', 'message',
                    'Ya hay un gasto con la misma categoría, monto, fecha y animal. Confirma solo si es otro gasto.');
            END IF;
            INSERT INTO public.cattle_expenses (tenant_id, livestock_id, health_event_id, expense_date, category, amount, quantity, unit_measure, description)
            VALUES (p_tenant_id, (d->>'livestock_id')::uuid, (d->>'health_event_id')::uuid, v_date, v_type, v_number, (d->>'quantity')::numeric,
                    d->>'unit_measure', d->>'description') RETURNING jsonb_build_object('expense_id', id) INTO v_res;
        ELSIF p_kind = 'LIVESTOCK_BIRTH' THEN
            -- 128 checks role, dam, date and weight, and creates the calf.
            v_res := public.sp_register_birth_panel(p_tenant_id, v_animal.id::text, d->>'calf_sex', v_date::text, d->>'birth_weight_kg', d->>'notes',
                CASE WHEN 'POSSIBLE_DUPLICATE' = ANY (v_accept) THEN 'true' ELSE '' END, v_email);
            IF v_res->>'status' = 'possible_duplicate' THEN
                RETURN jsonb_build_object('status', 'confirm', 'code', 'POSSIBLE_DUPLICATE', 'message',
                    'Esta madre ya tiene otro parto registrado en fechas cercanas. Confirma solo si es otra cría.');
            ELSIF v_res->>'status' = 'duplicate_skipped' THEN
                -- 087 skips an equal birth of the last 5 minutes. A repeated send never gets here (the ledger answers it): it may be a twin, so nothing is
                -- taken as saved and the user decides.
                RETURN jsonb_build_object('status', 'confirm', 'code', 'POSSIBLE_DUPLICATE', 'message',
                    'Hace unos minutos se registró un parto igual de esta madre (mismo sexo, fecha y peso). Confirma solo si es otra cría, por ejemplo un gemelo.');
            ELSIF v_res->>'status' IS DISTINCT FROM 'recorded' THEN
                RETURN jsonb_build_object('status', 'rejected', 'code', coalesce(v_res->>'code', 'INVALID'), 'message',
                    coalesce(v_res->>'message', 'El parto no se registró. Revisa los datos.'));
            END IF;
            v_res := jsonb_build_object('calf_id', v_res->>'calf_id');
        ELSIF p_kind = 'PALM_EXPENSE' THEN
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
        WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range OR string_data_right_truncation OR check_violation THEN
            RETURN jsonb_build_object('status', 'rejected', 'code', 'INVALID', 'message', 'Uno de los datos del registro no es válido. Corrígelo e inténtalo de nuevo.');
        WHEN OTHERS THEN
            IF SQLSTATE NOT LIKE 'P00%' OR SQLSTATE < 'P0080' THEN RAISE; END IF;
            RETURN jsonb_build_object('status', 'rejected', 'code', SQLSTATE, 'message', SQLERRM);
    END;
    RETURN v_res || jsonb_build_object('status', 'recorded', 'repeated', false);
END;
$function$;
COMMENT ON FUNCTION public.sp_offline_capture(integer, text, text, text, text, varchar) IS
  '131: records a palm or livestock record captured on a device, exactly once per company, user and capture id.';

DO $$ BEGIN RAISE NOTICE '131: OK'; END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 131 COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 131 rolled back ***'
\endif
\endif
