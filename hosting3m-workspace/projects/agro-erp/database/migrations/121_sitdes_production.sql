-- 121_sitdes_production.sql
-- SITDES (gravel and sand crushing) module, stage 3: production catalogs, daily capture facts, KPI views,
-- Meta-CRUD (v6) registration and the monthly import function.
--
-- Business rules (approved by the project owner, 2026-12-05):
--   * The security boundary is id_company. Every table carries id_company, and every reference between SITDES
--     tables is a COMPOSITE foreign key (child_id, id_company) -> parent (id, id_company): a row can never point
--     at a row of another company, whatever the gateway sends (fail-closed at the database level).
--   * A "frente" (front) is a business unit that groups plants (sitdes_plants.id_front). Plants and fronts are
--     dynamic catalogs written through v6/CRUD.
--   * Volumes are m3 only. Product output is NOT measured: it is the fed volume times the share of each product
--     (sitdes_plant_product_mix, effective-dated per plant, prefilled into each daily report and adjustable by
--     the plant manager in sitdes_report_product_mix). density_t_m3 is an optional column for the future.
--   * Fed volume = trips x truck capacity. The capacity is copied into each trip row when it is captured
--     (from sitdes_truck_capacities, effective-dated), so a later capacity change never rewrites history.
--   * Operated hours are ALWAYS computed: scheduled - plant stops - no-feed stops (never captured).
--       availability = (operated + no-feed) / scheduled
--       utilization  = operated / (operated + no-feed)                  (standard formula, approved 2026-12-05)
--       performance  = (fed m3 / operated h) / BDP of the plant
--       OEE          = availability x utilization x performance
--   * A daily report is DRAFT or CLOSED. While CLOSED, neither the report nor its child rows can change.
--     The status changes only through the model sitdes_daily_report_status (ADMIN, OWNER): closing by the
--     plant manager (EDITOR) needs a procedure that knows the actor's role, which comes with the capture app.
--   * Nothing is ever deleted: v6 "delete" is a soft delete (is_active = false). DELETE and TRUNCATE on the
--     fact tables raise.
--   * Timestamps are naive UTC (suite convention). report_date is the business date (America/Mexico_City).
--   * created_by / updated_by: the generic v6 insert does not send the actor, so they stay NULL for gateway
--     writes until the capture procedures exist; the import fills them with 'import:<batch>'.
--
-- Roles (membership role of the active company; owner decision 2026-12-05):
--   ADMIN = suite owner, OWNER = dirección, EDITOR = jefe de planta.
--   * Operational catalogs (trucks, equipment, downtime causes) and daily capture: ADMIN, OWNER, EDITOR.
--   * Parameters that direction controls (fronts, plants and BDP, products, shifts, product mix, truck
--     capacities, monthly and daily targets) and report status: ADMIN, OWNER.
--   * Downtime categories (they drive the availability formula): ADMIN, OWNER.
--   * KPI views: read by ADMIN, OWNER, EDITOR (which figures are sensitive for the plant manager is still an
--     open question for the client; tighten allowed_roles_select when answered).
--
-- Gateway notes (v6/CRUD):
--   * No model has `id` in allowed_fields (pattern of 080/081): an insert can never overwrite another row.
--   * Every model has id_company in allowed_fields, so the gateway injects the tenant on insert and scopes
--     update/getone/getall by it.
--   * Every table and view exposes created_at (default getall ordering).
--   * No new procedure: nothing to add to spConfigByModel, so the v6/CRUD workflow is NOT changed by 121.
--     fn_sitdes_import_month is run by psql only (it is not registered as a model).
--
-- Error codes (messages in Spanish, shown as-is by the UI):
--   P1210  immutable column changed (id_company, created_at, created_by, code of a catalog)
--   P1211  the daily report is CLOSED (report or child row change) / invalid status change
--   P1212  no truck capacity effective on the report date
--   P1213  product mix of the report does not add up to 100 % when closing
--   P1214  physical DELETE or TRUNCATE on a SITDES table (use is_active = false)
--   P1215  import refused (company not SITDES-ready, unknown code, would overwrite a captured report, bad payload)
--   P1216  downtime times inconsistent with the duration
--
-- Rollback: 121_rollback.sql (no DROP / DELETE: disables the SITDES models; tables and data stay).
-- State:    121_state_check.sql -v expect=before|applied|rolled_back (read-only).
--
-- Usage (dry run is the default when apply is not given):
--   psql -X -v ON_ERROR_STOP=1 -f 121_sitdes_production.sql                 -> dry run (runs everything, ROLLBACK)
--   psql -X -v ON_ERROR_STOP=1 -v apply=true -f 121_sitdes_production.sql   -> commit
-- 121_tests.sql includes this file with `embedded` set: it then neither opens nor ends the transaction.

\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
SET client_min_messages = warning;
\if :{?embedded}
\else
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
\endif

-- 0) Preconditions and backup ---------------------------------------------------------------------------

DO $$
BEGIN
    IF to_regclass('public.companys') IS NULL OR to_regclass('public.crud_models') IS NULL
       OR to_regclass('public.user_companies') IS NULL THEN
        RAISE EXCEPTION 'ABORT: companys / user_companies / crud_models not found: wrong database.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.crud_models
                WHERE (model_name LIKE 'sitdes\_%' OR table_name LIKE 'sitdes\_%' OR table_name LIKE 'vw\_sitdes\_%')
                  AND coalesce(hooks->>'registered_by', '') <> '121_sitdes_production.sql') THEN
        RAISE EXCEPTION 'ABORT: crud_models already has sitdes models that 121 did not register (auto-registered?). Review them first.';
    END IF;
END $$;

-- Backup of any crud_models row this migration may overwrite (first run only).
CREATE TABLE IF NOT EXISTS public.crud_models_backup_20261205_121 AS
SELECT m.*, now() AS backed_up_at
  FROM public.crud_models m
 WHERE m.model_name LIKE 'sitdes\_%';

-- 1) Shared trigger functions ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_sitdes_row_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'No se borran registros de %: desactívelo (is_active = false).', TG_TABLE_NAME
              USING ERRCODE = 'P1214';
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF NEW.id_company IS DISTINCT FROM OLD.id_company OR NEW.created_at IS DISTINCT FROM OLD.created_at
           OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.id IS DISTINCT FROM OLD.id THEN
            RAISE EXCEPTION 'No se puede cambiar la empresa, el id ni los datos de creación del registro.'
                  USING ERRCODE = 'P1210';
        END IF;
        NEW.updated_at := (now() AT TIME ZONE 'UTC');
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.fn_sitdes_code_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.code IS DISTINCT FROM OLD.code THEN
        RAISE EXCEPTION 'La clave de un catálogo no se cambia: cree uno nuevo y desactive el anterior.'
              USING ERRCODE = 'P1210';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.fn_sitdes_no_truncate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'TRUNCATE no está permitido en %.', TG_TABLE_NAME USING ERRCODE = 'P1214';
END $$;

-- 2) Catalogs -------------------------------------------------------------------------------------------
-- Common columns: id, id_company, is_active, created_at, created_by, updated_at, updated_by.

CREATE TABLE IF NOT EXISTS public.sitdes_fronts (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    code          varchar(20)   NOT NULL,
    name          varchar(120)  NOT NULL,
    manager_name  varchar(120),
    notes         text,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_fronts_id_company_key UNIQUE (id, id_company),
    CONSTRAINT sitdes_fronts_code_check CHECK (code ~ '^[A-Z0-9_]+$'),
    CONSTRAINT sitdes_fronts_name_check CHECK (btrim(name) <> '')
);
COMMENT ON TABLE public.sitdes_fronts IS 'SITDES fronts (frentes): business units that group plants.';

CREATE TABLE IF NOT EXISTS public.sitdes_plants (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_front      uuid          NOT NULL,
    code          varchar(20)   NOT NULL,
    name          varchar(120)  NOT NULL,
    location      varchar(200),
    bdp_m3h       numeric(8,2),
    is_operating  boolean       NOT NULL DEFAULT true,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_plants_id_company_key UNIQUE (id, id_company),
    CONSTRAINT sitdes_plants_front_fk FOREIGN KEY (id_front, id_company) REFERENCES public.sitdes_fronts (id, id_company),
    CONSTRAINT sitdes_plants_code_check CHECK (code ~ '^[A-Z0-9_]+$'),
    CONSTRAINT sitdes_plants_name_check CHECK (btrim(name) <> ''),
    CONSTRAINT sitdes_plants_bdp_check CHECK (bdp_m3h IS NULL OR bdp_m3h > 0)
);
COMMENT ON TABLE public.sitdes_plants IS 'SITDES crushing plants. bdp_m3h = best demonstrated production (m3/h), used by the OEE.';

CREATE TABLE IF NOT EXISTS public.sitdes_products (
    id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company       integer       NOT NULL REFERENCES public.companys(id_company),
    code             varchar(30)   NOT NULL,
    name             varchar(120)  NOT NULL,
    is_final_product boolean       NOT NULL DEFAULT true,
    density_t_m3     numeric(6,3),
    sort_order       integer       NOT NULL DEFAULT 100,
    is_active        boolean       NOT NULL DEFAULT true,
    created_at       timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by       varchar(255),
    updated_at       timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by       varchar(255),
    CONSTRAINT sitdes_products_id_company_key UNIQUE (id, id_company),
    CONSTRAINT sitdes_products_code_check CHECK (code ~ '^[A-Z0-9_]+$'),
    CONSTRAINT sitdes_products_name_check CHECK (btrim(name) <> ''),
    CONSTRAINT sitdes_products_density_check CHECK (density_t_m3 IS NULL OR density_t_m3 > 0)
);
COMMENT ON TABLE public.sitdes_products IS 'SITDES products. Volumes are m3 only; density_t_m3 is optional and unused by the KPIs.';

CREATE TABLE IF NOT EXISTS public.sitdes_plant_product_mix (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_plant      uuid          NOT NULL,
    id_product    uuid          NOT NULL,
    percentage    numeric(5,2)  NOT NULL,
    valid_from    date          NOT NULL,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_plant_product_mix_plant_fk FOREIGN KEY (id_plant, id_company) REFERENCES public.sitdes_plants (id, id_company),
    CONSTRAINT sitdes_plant_product_mix_product_fk FOREIGN KEY (id_product, id_company) REFERENCES public.sitdes_products (id, id_company),
    CONSTRAINT sitdes_plant_product_mix_pct_check CHECK (percentage >= 0 AND percentage <= 100)
);
COMMENT ON TABLE public.sitdes_plant_product_mix IS 'Share (%) of the fed volume that a plant produces of each product, effective from valid_from. Prefills each daily report.';

CREATE TABLE IF NOT EXISTS public.sitdes_trucks (
    id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company      integer       NOT NULL REFERENCES public.companys(id_company),
    code            varchar(30)   NOT NULL,
    name            varchar(120)  NOT NULL,
    brand           varchar(60),
    truck_type      varchar(60),
    ownership       varchar(10),
    box_length_m    numeric(6,3),
    box_width_m     numeric(6,3),
    box_height_m    numeric(6,3),
    jack_volume_m3  numeric(6,3),
    sort_order      integer       NOT NULL DEFAULT 100,
    is_active       boolean       NOT NULL DEFAULT true,
    created_at      timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by      varchar(255),
    updated_at      timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by      varchar(255),
    CONSTRAINT sitdes_trucks_id_company_key UNIQUE (id, id_company),
    CONSTRAINT sitdes_trucks_code_check CHECK (code ~ '^[A-Z0-9_]+$'),
    CONSTRAINT sitdes_trucks_name_check CHECK (btrim(name) <> ''),
    CONSTRAINT sitdes_trucks_ownership_check CHECK (ownership IS NULL OR ownership IN ('OWN', 'RENTED'))
);
COMMENT ON TABLE public.sitdes_trucks IS 'Haul trucks that feed the hopper. Capacity is effective-dated in sitdes_truck_capacities.';

CREATE TABLE IF NOT EXISTS public.sitdes_truck_capacities (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_truck      uuid          NOT NULL,
    capacity_m3   numeric(6,2)  NOT NULL,
    valid_from    date          NOT NULL,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_truck_capacities_truck_fk FOREIGN KEY (id_truck, id_company) REFERENCES public.sitdes_trucks (id, id_company),
    CONSTRAINT sitdes_truck_capacities_check CHECK (capacity_m3 > 0 AND capacity_m3 <= 60)
);

CREATE TABLE IF NOT EXISTS public.sitdes_equipment (
    id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company      integer       NOT NULL REFERENCES public.companys(id_company),
    id_plant        uuid          NOT NULL,
    code            varchar(30)   NOT NULL,
    name            varchar(120)  NOT NULL,
    equipment_type  varchar(60),
    sort_order      integer       NOT NULL DEFAULT 100,
    is_active       boolean       NOT NULL DEFAULT true,
    created_at      timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by      varchar(255),
    updated_at      timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by      varchar(255),
    CONSTRAINT sitdes_equipment_id_company_key UNIQUE (id, id_company),
    CONSTRAINT sitdes_equipment_plant_fk FOREIGN KEY (id_plant, id_company) REFERENCES public.sitdes_plants (id, id_company),
    CONSTRAINT sitdes_equipment_code_check CHECK (code ~ '^[A-Z0-9_]+$'),
    CONSTRAINT sitdes_equipment_name_check CHECK (btrim(name) <> '')
);

CREATE TABLE IF NOT EXISTS public.sitdes_downtime_categories (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    code          varchar(30)   NOT NULL,
    name          varchar(120)  NOT NULL,
    stop_group    varchar(10)   NOT NULL,
    is_scheduled  boolean       NOT NULL DEFAULT false,
    sort_order    integer       NOT NULL DEFAULT 100,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_downtime_categories_id_company_key UNIQUE (id, id_company),
    CONSTRAINT sitdes_downtime_categories_code_check CHECK (code ~ '^[A-Z0-9_]+$'),
    CONSTRAINT sitdes_downtime_categories_name_check CHECK (btrim(name) <> ''),
    CONSTRAINT sitdes_downtime_categories_group_check CHECK (stop_group IN ('PLANT_STOP', 'NO_FEED'))
);
COMMENT ON COLUMN public.sitdes_downtime_categories.stop_group IS
  'PLANT_STOP = the plant could not run (reduces availability); NO_FEED = the plant was available but had no feed (reduces utilization).';

CREATE TABLE IF NOT EXISTS public.sitdes_downtime_causes (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_category   uuid          NOT NULL,
    name          varchar(160)  NOT NULL,
    sort_order    integer       NOT NULL DEFAULT 100,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_downtime_causes_id_company_key UNIQUE (id, id_company),
    CONSTRAINT sitdes_downtime_causes_id_category_key UNIQUE (id, id_category, id_company),
    CONSTRAINT sitdes_downtime_causes_category_fk FOREIGN KEY (id_category, id_company) REFERENCES public.sitdes_downtime_categories (id, id_company),
    CONSTRAINT sitdes_downtime_causes_name_check CHECK (btrim(name) <> '')
);

CREATE TABLE IF NOT EXISTS public.sitdes_shifts (
    id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company     integer       NOT NULL REFERENCES public.companys(id_company),
    id_plant       uuid          NOT NULL,
    code           varchar(20)   NOT NULL,
    name           varchar(80)   NOT NULL,
    start_time     time,
    end_time       time,
    nominal_hours  numeric(4,2),
    is_active      boolean       NOT NULL DEFAULT true,
    created_at     timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by     varchar(255),
    updated_at     timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by     varchar(255),
    CONSTRAINT sitdes_shifts_id_company_key UNIQUE (id, id_company),
    CONSTRAINT sitdes_shifts_id_plant_key UNIQUE (id, id_plant, id_company),
    CONSTRAINT sitdes_shifts_plant_fk FOREIGN KEY (id_plant, id_company) REFERENCES public.sitdes_plants (id, id_company),
    CONSTRAINT sitdes_shifts_code_check CHECK (code ~ '^[A-Z0-9_]+$'),
    CONSTRAINT sitdes_shifts_name_check CHECK (btrim(name) <> ''),
    CONSTRAINT sitdes_shifts_hours_check CHECK (nominal_hours IS NULL OR (nominal_hours > 0 AND nominal_hours <= 24))
);

CREATE TABLE IF NOT EXISTS public.sitdes_monthly_targets (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_plant      uuid          NOT NULL,
    period_year   integer       NOT NULL,
    period_month  integer       NOT NULL,
    working_days  integer       NOT NULL,
    target_m3     numeric(12,2) NOT NULL,
    target_trips  integer,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_monthly_targets_plant_fk FOREIGN KEY (id_plant, id_company) REFERENCES public.sitdes_plants (id, id_company),
    CONSTRAINT sitdes_monthly_targets_period_check CHECK (period_year BETWEEN 2020 AND 2100 AND period_month BETWEEN 1 AND 12),
    CONSTRAINT sitdes_monthly_targets_values_check CHECK (working_days BETWEEN 0 AND 31 AND target_m3 >= 0
                                                          AND (target_trips IS NULL OR target_trips >= 0))
);

CREATE TABLE IF NOT EXISTS public.sitdes_daily_targets (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_plant      uuid          NOT NULL,
    target_date   date          NOT NULL,
    target_m3     numeric(10,2) NOT NULL,
    target_trips  integer,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_daily_targets_plant_fk FOREIGN KEY (id_plant, id_company) REFERENCES public.sitdes_plants (id, id_company),
    CONSTRAINT sitdes_daily_targets_values_check CHECK (target_m3 >= 0 AND (target_trips IS NULL OR target_trips >= 0))
);

-- 3) Facts (daily capture) ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.sitdes_daily_reports (
    id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company       integer       NOT NULL REFERENCES public.companys(id_company),
    id_plant         uuid          NOT NULL,
    id_shift         uuid          NOT NULL,
    report_date      date          NOT NULL,
    scheduled_hours  numeric(4,2)  NOT NULL DEFAULT 0,
    status           varchar(10)   NOT NULL DEFAULT 'DRAFT',
    closed_at        timestamp,
    closed_by        varchar(255),
    notes            text,
    source           varchar(10)   NOT NULL DEFAULT 'CAPTURE',
    import_key       varchar(120),
    is_active        boolean       NOT NULL DEFAULT true,
    created_at       timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by       varchar(255),
    updated_at       timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by       varchar(255),
    CONSTRAINT sitdes_daily_reports_id_company_key UNIQUE (id, id_company),
    CONSTRAINT sitdes_daily_reports_plant_fk FOREIGN KEY (id_plant, id_company) REFERENCES public.sitdes_plants (id, id_company),
    CONSTRAINT sitdes_daily_reports_shift_fk FOREIGN KEY (id_shift, id_plant, id_company) REFERENCES public.sitdes_shifts (id, id_plant, id_company),
    CONSTRAINT sitdes_daily_reports_hours_check CHECK (scheduled_hours >= 0 AND scheduled_hours <= 24),
    CONSTRAINT sitdes_daily_reports_status_check CHECK (status IN ('DRAFT', 'CLOSED')),
    CONSTRAINT sitdes_daily_reports_source_check CHECK (source IN ('CAPTURE', 'IMPORT')),
    CONSTRAINT sitdes_daily_reports_import_check CHECK ((source = 'IMPORT') = (import_key IS NOT NULL))
);
COMMENT ON TABLE public.sitdes_daily_reports IS
  'One report per company, plant, date and shift. Trips, product mix, downtime, energy and reconciliation hang from it. source = IMPORT marks rows loaded from spreadsheets.';

CREATE TABLE IF NOT EXISTS public.sitdes_hopper_trips (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_report     uuid          NOT NULL,
    id_truck      uuid          NOT NULL,
    trips         integer       NOT NULL,
    capacity_m3   numeric(6,2)  NOT NULL,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_hopper_trips_report_fk FOREIGN KEY (id_report, id_company) REFERENCES public.sitdes_daily_reports (id, id_company),
    CONSTRAINT sitdes_hopper_trips_truck_fk FOREIGN KEY (id_truck, id_company) REFERENCES public.sitdes_trucks (id, id_company),
    CONSTRAINT sitdes_hopper_trips_values_check CHECK (trips >= 0 AND trips <= 500 AND capacity_m3 > 0)
);
COMMENT ON COLUMN public.sitdes_hopper_trips.capacity_m3 IS
  'Copied from sitdes_truck_capacities on the report date when left empty; never recomputed afterwards.';

CREATE TABLE IF NOT EXISTS public.sitdes_report_product_mix (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_report     uuid          NOT NULL,
    id_product    uuid          NOT NULL,
    percentage    numeric(5,2)  NOT NULL,
    measured_m3   numeric(10,2),
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_report_product_mix_report_fk FOREIGN KEY (id_report, id_company) REFERENCES public.sitdes_daily_reports (id, id_company),
    CONSTRAINT sitdes_report_product_mix_product_fk FOREIGN KEY (id_product, id_company) REFERENCES public.sitdes_products (id, id_company),
    CONSTRAINT sitdes_report_product_mix_values_check CHECK (percentage >= 0 AND percentage <= 100
                                                             AND (measured_m3 IS NULL OR measured_m3 >= 0))
);

CREATE TABLE IF NOT EXISTS public.sitdes_downtime_events (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_report     uuid          NOT NULL,
    id_category   uuid          NOT NULL,
    id_cause      uuid,
    id_equipment  uuid,
    start_time    time,
    end_time      time,
    duration_h    numeric(5,2)  NOT NULL,
    description   text,
    import_key    varchar(160),
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_downtime_events_report_fk FOREIGN KEY (id_report, id_company) REFERENCES public.sitdes_daily_reports (id, id_company),
    CONSTRAINT sitdes_downtime_events_category_fk FOREIGN KEY (id_category, id_company) REFERENCES public.sitdes_downtime_categories (id, id_company),
    CONSTRAINT sitdes_downtime_events_cause_fk FOREIGN KEY (id_cause, id_category, id_company) REFERENCES public.sitdes_downtime_causes (id, id_category, id_company),
    CONSTRAINT sitdes_downtime_events_equipment_fk FOREIGN KEY (id_equipment, id_company) REFERENCES public.sitdes_equipment (id, id_company),
    CONSTRAINT sitdes_downtime_events_duration_check CHECK (duration_h > 0 AND duration_h <= 24),
    CONSTRAINT sitdes_downtime_events_times_check CHECK ((start_time IS NULL) = (end_time IS NULL))
);
COMMENT ON TABLE public.sitdes_downtime_events IS
  'One row per downtime event. With start_time/end_time it counts for MTBF/MTTR; imported June 2026 rows carry only the duration.';

CREATE TABLE IF NOT EXISTS public.sitdes_energy_readings (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_report     uuid          NOT NULL,
    kwh_start     numeric(12,2) NOT NULL,
    kwh_end       numeric(12,2) NOT NULL,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_energy_readings_report_fk FOREIGN KEY (id_report, id_company) REFERENCES public.sitdes_daily_reports (id, id_company),
    CONSTRAINT sitdes_energy_readings_values_check CHECK (kwh_start >= 0 AND kwh_end >= kwh_start)
);

CREATE TABLE IF NOT EXISTS public.sitdes_trip_reconciliations (
    id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    id_company    integer       NOT NULL REFERENCES public.companys(id_company),
    id_report     uuid          NOT NULL,
    source_name   varchar(80)   NOT NULL,
    trips         integer       NOT NULL,
    notes         text,
    is_active     boolean       NOT NULL DEFAULT true,
    created_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    created_by    varchar(255),
    updated_at    timestamp     NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    updated_by    varchar(255),
    CONSTRAINT sitdes_trip_reconciliations_report_fk FOREIGN KEY (id_report, id_company) REFERENCES public.sitdes_daily_reports (id, id_company),
    CONSTRAINT sitdes_trip_reconciliations_values_check CHECK (trips >= 0 AND btrim(source_name) <> '')
);
COMMENT ON TABLE public.sitdes_trip_reconciliations IS 'Trips counted by another source (checker) for the same report, to reconcile against sitdes_hopper_trips.';

-- 4) Indexes (unique among active rows) ------------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_fronts_code ON public.sitdes_fronts (id_company, code) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_plants_code ON public.sitdes_plants (id_company, code) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_products_code ON public.sitdes_products (id_company, code) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_plant_product_mix ON public.sitdes_plant_product_mix (id_company, id_plant, id_product, valid_from) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_trucks_code ON public.sitdes_trucks (id_company, code) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_truck_capacities ON public.sitdes_truck_capacities (id_company, id_truck, valid_from) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_equipment_code ON public.sitdes_equipment (id_company, id_plant, code) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_downtime_categories_code ON public.sitdes_downtime_categories (id_company, code) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_downtime_causes_name ON public.sitdes_downtime_causes (id_company, id_category, upper(btrim(name))) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_shifts_code ON public.sitdes_shifts (id_company, id_plant, code) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_monthly_targets ON public.sitdes_monthly_targets (id_company, id_plant, period_year, period_month) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_daily_targets ON public.sitdes_daily_targets (id_company, id_plant, target_date) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_daily_reports_day ON public.sitdes_daily_reports (id_company, id_plant, report_date, id_shift) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_daily_reports_import ON public.sitdes_daily_reports (id_company, import_key) WHERE import_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_hopper_trips ON public.sitdes_hopper_trips (id_company, id_report, id_truck) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_report_product_mix ON public.sitdes_report_product_mix (id_company, id_report, id_product) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_downtime_events_import ON public.sitdes_downtime_events (id_company, import_key) WHERE import_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sitdes_energy_readings ON public.sitdes_energy_readings (id_company, id_report) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_sitdes_daily_reports_company_date ON public.sitdes_daily_reports (id_company, report_date);
CREATE INDEX IF NOT EXISTS idx_sitdes_hopper_trips_report ON public.sitdes_hopper_trips (id_report);
CREATE INDEX IF NOT EXISTS idx_sitdes_report_product_mix_report ON public.sitdes_report_product_mix (id_report);
CREATE INDEX IF NOT EXISTS idx_sitdes_downtime_events_report ON public.sitdes_downtime_events (id_report);
CREATE INDEX IF NOT EXISTS idx_sitdes_energy_readings_report ON public.sitdes_energy_readings (id_report);
CREATE INDEX IF NOT EXISTS idx_sitdes_trip_reconciliations_report ON public.sitdes_trip_reconciliations (id_report);

-- 5) Triggers -------------------------------------------------------------------------------------------

-- Row guard (immutable tenant / creation data, updated_at, no DELETE) on every SITDES table; TRUNCATE guard
-- on every table; code guard on catalogs with a code.
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['sitdes_fronts', 'sitdes_plants', 'sitdes_products', 'sitdes_plant_product_mix',
                             'sitdes_trucks', 'sitdes_truck_capacities', 'sitdes_equipment',
                             'sitdes_downtime_categories', 'sitdes_downtime_causes', 'sitdes_shifts',
                             'sitdes_monthly_targets', 'sitdes_daily_targets', 'sitdes_daily_reports',
                             'sitdes_hopper_trips', 'sitdes_report_product_mix', 'sitdes_downtime_events',
                             'sitdes_energy_readings', 'sitdes_trip_reconciliations']
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_row_guard ON public.%1$I', t);
        EXECUTE format('CREATE TRIGGER trg_%1$s_row_guard BEFORE UPDATE OR DELETE ON public.%1$I
                        FOR EACH ROW EXECUTE FUNCTION public.fn_sitdes_row_guard()', t);
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_no_truncate ON public.%1$I', t);
        EXECUTE format('CREATE TRIGGER trg_%1$s_no_truncate BEFORE TRUNCATE ON public.%1$I
                        FOR EACH STATEMENT EXECUTE FUNCTION public.fn_sitdes_no_truncate()', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['sitdes_fronts', 'sitdes_plants', 'sitdes_products', 'sitdes_trucks', 'sitdes_equipment',
                             'sitdes_downtime_categories', 'sitdes_shifts']
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_code_guard ON public.%1$I', t);
        EXECUTE format('CREATE TRIGGER trg_%1$s_code_guard BEFORE UPDATE OF code ON public.%1$I
                        FOR EACH ROW EXECUTE FUNCTION public.fn_sitdes_code_guard()', t);
    END LOOP;
END $$;
-- (DROP TRIGGER IF EXISTS above only replaces 121's own triggers on re-run; it never drops data.)

-- Daily report: closed reports are frozen; closing validates the product mix.
CREATE OR REPLACE FUNCTION public.fn_sitdes_daily_report_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_rows integer;
    v_sum  numeric;
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.status = 'CLOSED' AND NEW.status = 'CLOSED' THEN
        RAISE EXCEPTION 'El reporte del % está cerrado: Dirección debe reabrirlo para editarlo.', OLD.report_date
              USING ERRCODE = 'P1211';
    END IF;
    IF TG_OP = 'INSERT' AND NEW.status = 'CLOSED' THEN
        RAISE EXCEPTION 'Un reporte se crea en borrador y se cierra después.' USING ERRCODE = 'P1211';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status = 'DRAFT' AND NEW.status = 'CLOSED' THEN
        SELECT count(*), coalesce(sum(percentage), 0) INTO v_rows, v_sum
          FROM public.sitdes_report_product_mix
         WHERE id_report = NEW.id AND id_company = NEW.id_company AND is_active;
        IF v_rows > 0 AND v_sum <> 100 THEN
            RAISE EXCEPTION 'No se puede cerrar: la mezcla de productos suma % %%; debe sumar 100 %%.', v_sum
                  USING ERRCODE = 'P1213';
        END IF;
        NEW.closed_at := (now() AT TIME ZONE 'UTC');
    ELSIF TG_OP = 'UPDATE' AND OLD.status = 'CLOSED' AND NEW.status = 'DRAFT' THEN
        NEW.closed_at := NULL;
        NEW.closed_by := NULL;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sitdes_daily_reports_guard ON public.sitdes_daily_reports;
CREATE TRIGGER trg_sitdes_daily_reports_guard BEFORE INSERT OR UPDATE ON public.sitdes_daily_reports
    FOR EACH ROW EXECUTE FUNCTION public.fn_sitdes_daily_report_guard();

-- New report: prefill the product mix effective on the report date for its plant.
CREATE OR REPLACE FUNCTION public.fn_sitdes_daily_report_prefill_mix()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO public.sitdes_report_product_mix (id_company, id_report, id_product, percentage, created_by)
    SELECT DISTINCT ON (m.id_product) NEW.id_company, NEW.id, m.id_product, m.percentage, NEW.created_by
      FROM public.sitdes_plant_product_mix m
      JOIN public.sitdes_products p ON p.id = m.id_product AND p.id_company = m.id_company AND p.is_active
     WHERE m.id_company = NEW.id_company AND m.id_plant = NEW.id_plant AND m.is_active
       AND m.valid_from <= NEW.report_date
     ORDER BY m.id_product, m.valid_from DESC;
    RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_sitdes_daily_reports_prefill_mix ON public.sitdes_daily_reports;
CREATE TRIGGER trg_sitdes_daily_reports_prefill_mix AFTER INSERT ON public.sitdes_daily_reports
    FOR EACH ROW EXECUTE FUNCTION public.fn_sitdes_daily_report_prefill_mix();

-- Child rows of a report: frozen while the report is CLOSED (old and new parent).
CREATE OR REPLACE FUNCTION public.fn_sitdes_report_child_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') AND EXISTS (
           SELECT 1 FROM public.sitdes_daily_reports r
            WHERE r.id = OLD.id_report AND r.id_company = OLD.id_company AND r.status = 'CLOSED') THEN
        RAISE EXCEPTION 'El reporte está cerrado: Dirección debe reabrirlo para editarlo.' USING ERRCODE = 'P1211';
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') AND EXISTS (
           SELECT 1 FROM public.sitdes_daily_reports r
            WHERE r.id = NEW.id_report AND r.id_company = NEW.id_company AND r.status = 'CLOSED') THEN
        RAISE EXCEPTION 'El reporte está cerrado: Dirección debe reabrirlo para editarlo.' USING ERRCODE = 'P1211';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END $$;

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['sitdes_hopper_trips', 'sitdes_report_product_mix', 'sitdes_downtime_events',
                             'sitdes_energy_readings', 'sitdes_trip_reconciliations']
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_report_open ON public.%1$I', t);
        EXECUTE format('CREATE TRIGGER trg_%1$s_report_open BEFORE INSERT OR UPDATE OR DELETE ON public.%1$I
                        FOR EACH ROW EXECUTE FUNCTION public.fn_sitdes_report_child_guard()', t);
    END LOOP;
END $$;

-- Trips: copy the truck capacity effective on the report date when it is not given.
CREATE OR REPLACE FUNCTION public.fn_sitdes_hopper_trips_capacity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.capacity_m3 IS NULL OR (TG_OP = 'UPDATE' AND NEW.id_truck IS DISTINCT FROM OLD.id_truck
                                   AND NEW.capacity_m3 IS NOT DISTINCT FROM OLD.capacity_m3) THEN
        SELECT c.capacity_m3 INTO NEW.capacity_m3
          FROM public.sitdes_truck_capacities c
          JOIN public.sitdes_daily_reports r ON r.id = NEW.id_report AND r.id_company = NEW.id_company
         WHERE c.id_company = NEW.id_company AND c.id_truck = NEW.id_truck AND c.is_active
           AND c.valid_from <= r.report_date
         ORDER BY c.valid_from DESC
         LIMIT 1;
        IF NEW.capacity_m3 IS NULL THEN
            RAISE EXCEPTION 'El camión no tiene capacidad vigente en la fecha del reporte.' USING ERRCODE = 'P1212';
        END IF;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sitdes_hopper_trips_capacity ON public.sitdes_hopper_trips;
CREATE TRIGGER trg_sitdes_hopper_trips_capacity BEFORE INSERT OR UPDATE ON public.sitdes_hopper_trips
    FOR EACH ROW EXECUTE FUNCTION public.fn_sitdes_hopper_trips_capacity();

-- Downtime: with start and end times the duration is computed (an event may cross midnight).
CREATE OR REPLACE FUNCTION public.fn_sitdes_downtime_duration()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_h numeric;
BEGIN
    IF NEW.start_time IS NOT NULL AND NEW.end_time IS NOT NULL THEN
        v_h := round((extract(epoch FROM (NEW.end_time - NEW.start_time)) / 3600.0)::numeric, 2);
        IF v_h <= 0 THEN
            v_h := v_h + 24;
        END IF;
        IF NEW.duration_h IS NOT NULL AND abs(NEW.duration_h - v_h) > 0.01 THEN
            RAISE EXCEPTION 'La duración (% h) no coincide con las horas de inicio y fin (% h).', NEW.duration_h, v_h
                  USING ERRCODE = 'P1216';
        END IF;
        NEW.duration_h := v_h;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sitdes_downtime_events_duration ON public.sitdes_downtime_events;
CREATE TRIGGER trg_sitdes_downtime_events_duration BEFORE INSERT OR UPDATE ON public.sitdes_downtime_events
    FOR EACH ROW EXECUTE FUNCTION public.fn_sitdes_downtime_duration();

-- 6) Per-company catalog seed (generic content only; plant-specific data comes from the import) -----------

CREATE OR REPLACE FUNCTION public.fn_sitdes_seed_catalogs(p_id_company integer, p_actor text DEFAULT 'seed:121')
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
    v_products   integer;
    v_categories integer;
    v_causes     integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.companys WHERE id_company = p_id_company AND is_active IS NOT FALSE) THEN
        RAISE EXCEPTION 'La empresa % no existe o está inactiva.', p_id_company USING ERRCODE = 'P1215';
    END IF;

    INSERT INTO public.sitdes_products (id_company, code, name, is_final_product, sort_order, created_by)
    SELECT p_id_company, v.code, v.name, true, v.ord, p_actor
      FROM (VALUES ('GRAVA_3_4', 'Grava 3/4', 10), ('POLVO', 'Polvo (arena triturada)', 20),
                   ('DESPOLVE', 'Despolve', 30), ('GRAVA_1_1_2', 'Grava 1 1/2', 40),
                   ('GRAVON', 'Gravón', 50), ('REVESTIMIENTO', 'Revestimiento', 60)) v(code, name, ord)
     WHERE NOT EXISTS (SELECT 1 FROM public.sitdes_products p
                        WHERE p.id_company = p_id_company AND p.code = v.code AND p.is_active);
    GET DIAGNOSTICS v_products = ROW_COUNT;

    INSERT INTO public.sitdes_downtime_categories (id_company, code, name, stop_group, is_scheduled, sort_order, created_by)
    SELECT p_id_company, v.code, v.name, v.grp, v.sched, v.ord, p_actor
      FROM (VALUES ('INSPECTION',      'Inspección / lubricación',    'PLANT_STOP', false, 10),
                   ('MECHANICAL',      'Falla mecánica',              'PLANT_STOP', false, 20),
                   ('SCREENS',         'Mallas',                      'PLANT_STOP', false, 30),
                   ('ELECTRICAL',      'Falla eléctrica',             'PLANT_STOP', false, 40),
                   ('CONVEYORS',       'Bandas transportadoras',      'PLANT_STOP', false, 50),
                   ('PRODUCTION',      'Por producción',              'PLANT_STOP', false, 60),
                   ('SCHEDULED_MAINT', 'Mantenimiento programado',    'PLANT_STOP', true,  70),
                   ('WASHING',         'Sistema de lavado',           'PLANT_STOP', false, 80),
                   ('HAUL_TRUCKS',     'Camiones de acarreo',         'NO_FEED',    false, 110),
                   ('LOADING_EQUIP',   'Equipo de carga en cantera',  'NO_FEED',    false, 120),
                   ('NO_RAW_MATERIAL', 'Falta de materia prima',      'NO_FEED',    false, 130),
                   ('RAIN',            'Lluvia',                      'NO_FEED',    false, 140),
                   ('CFE',             'CFE (suministro eléctrico)',  'NO_FEED',    false, 150),
                   ('BLASTING',        'Voladura',                    'NO_FEED',    false, 160),
                   ('PRIMARY_JAM',     'Atasco en primario',          'NO_FEED',    false, 170),
                   ('DIESEL',          'Diésel',                      'NO_FEED',    false, 180),
                   ('STAFF_MEETING',   'Reunión de personal',         'NO_FEED',    false, 190),
                   ('ACCESS_CLOSED',   'Cierre de acceso',            'NO_FEED',    false, 200),
                   ('REHANDLING',      'Remanejo de producto',        'NO_FEED',    false, 210)) v(code, name, grp, sched, ord)
     WHERE NOT EXISTS (SELECT 1 FROM public.sitdes_downtime_categories c
                        WHERE c.id_company = p_id_company AND c.code = v.code AND c.is_active);
    GET DIAGNOSTICS v_categories = ROW_COUNT;

    INSERT INTO public.sitdes_downtime_causes (id_company, id_category, name, sort_order, created_by)
    SELECT p_id_company, c.id, v.name, v.ord, p_actor
      FROM (VALUES
            ('MECHANICAL', 'Tensor de trituradora primaria roto', 10), ('MECHANICAL', 'Riel de scalper roto o fisurado', 20),
            ('MECHANICAL', 'Alimentador vibratorio dañado', 30), ('MECHANICAL', 'Bandas de transmisión dañadas', 40),
            ('MECHANICAL', 'Ajuste o cambio de sellos de caja guardapolvo', 50), ('MECHANICAL', 'Derrame de material', 60),
            ('MECHANICAL', 'Fierro desprendido', 70), ('MECHANICAL', 'Reductor averiado', 80),
            ('MECHANICAL', 'Inspección de equipo por muestras de daño', 90), ('MECHANICAL', 'Reductor amarrado', 100),
            ('MECHANICAL', 'Chumacera de polea dañada', 110), ('MECHANICAL', 'Polea de cola o motriz dañada', 120),
            ('MECHANICAL', 'Rasgadura de cinta transportadora', 130),
            ('PRODUCTION', 'Sobretamaño atorado en la tolva', 10), ('PRODUCTION', 'Sobretamaño atorado en la quebradora', 20),
            ('PRODUCTION', 'Limpieza en la tolva', 30), ('PRODUCTION', 'Limpieza en las mallas', 40),
            ('ELECTRICAL', 'Fusible dañado', 10), ('ELECTRICAL', 'Protección térmica activada', 20),
            ('ELECTRICAL', 'Motor quemado', 30), ('ELECTRICAL', 'Contactor dañado', 40),
            ('ELECTRICAL', 'Paro de emergencia', 50), ('ELECTRICAL', 'Falso contacto en cableado de potencia', 60),
            ('ELECTRICAL', 'Falso contacto en cableado de control', 70), ('ELECTRICAL', 'Falla en suministro eléctrico', 80),
            ('HAUL_TRUCKS', 'Llantas (birlos)', 10), ('HAUL_TRUCKS', 'Muelles / suspensión', 20),
            ('HAUL_TRUCKS', 'Sistema de levante (bomba, toma de fuerza)', 30), ('HAUL_TRUCKS', 'Reparación de motor', 40),
            ('HAUL_TRUCKS', 'Caja de velocidades', 50), ('HAUL_TRUCKS', 'Toma de fuerza', 60),
            ('HAUL_TRUCKS', 'Soldadura en general', 70), ('HAUL_TRUCKS', 'Camiones en el taller', 80),
            ('LOADING_EQUIP', 'Falla eléctrica', 10), ('LOADING_EQUIP', 'Sistema de tránsito', 20),
            ('LOADING_EQUIP', 'Neumático', 30), ('LOADING_EQUIP', 'Falla hidráulica', 40),
            ('LOADING_EQUIP', 'Bomba hidráulica', 50), ('LOADING_EQUIP', 'Motor de combustión dañado', 60),
            ('LOADING_EQUIP', 'Soldadura en general', 70), ('LOADING_EQUIP', 'Transmisión dañada', 80),
            ('LOADING_EQUIP', 'Sistema de combustible', 90), ('LOADING_EQUIP', 'Brazos, maroma, pluma', 100),
            ('LOADING_EQUIP', 'Bote dañado', 110), ('LOADING_EQUIP', 'Desbandada', 120),
            ('NO_RAW_MATERIAL', 'Falta de materia prima', 10), ('NO_RAW_MATERIAL', 'Atrasos en barrenación', 20),
            ('NO_RAW_MATERIAL', 'Permisos SEDENA atrasados', 30), ('NO_RAW_MATERIAL', 'Falta área de descapote', 40),
            ('NO_RAW_MATERIAL', 'Equipos de limpieza dañados', 50),
            ('WASHING', 'Taponamiento de tubería', 10), ('WASHING', 'Desazolves llenos', 20),
            ('WASHING', 'Bombas dañadas', 30), ('WASHING', 'Pichancha tapada (materia orgánica)', 40),
            ('WASHING', 'Sistema de riego en criba dañado', 50),
            ('RAIN', 'Exceso de humedad', 10), ('RAIN', 'Lluvia intensa', 20)) v(cat, name, ord)
      JOIN public.sitdes_downtime_categories c ON c.id_company = p_id_company AND c.code = v.cat AND c.is_active
     WHERE NOT EXISTS (SELECT 1 FROM public.sitdes_downtime_causes x
                        WHERE x.id_company = p_id_company AND x.id_category = c.id
                          AND upper(btrim(x.name)) = upper(btrim(v.name)) AND x.is_active);
    GET DIAGNOSTICS v_causes = ROW_COUNT;

    RETURN jsonb_build_object('products', v_products, 'downtime_categories', v_categories, 'downtime_causes', v_causes);
END $$;
COMMENT ON FUNCTION public.fn_sitdes_seed_catalogs(integer, text) IS
  'Idempotent: adds the generic SITDES products, downtime categories and causes a company does not have yet. Run by 121_sitdes_company_seed.sql.';

-- 7) Monthly import (psql only; not exposed through the gateway) -----------------------------------------
-- Payload produced by 121_sitdes_xlsx_to_json.py (see its header for the format). Re-runnable: rows are found
-- by code or by import_key and updated in place; rows of a previous run that the payload no longer has are
-- deactivated (never deleted). A report that was CAPTURED (source = CAPTURE) is never touched: the import aborts.

CREATE OR REPLACE FUNCTION public.fn_sitdes_import_month(p_id_company integer, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
    v_batch      text := p_payload->>'batch';
    v_actor      text;
    v_front      uuid;
    v_plant      uuid;
    v_plant_code text := p_payload#>>'{plant,code}';
    v_shift      uuid;
    v_report     uuid;
    v_day        jsonb;
    v_date       date;
    v_x          jsonb;
    v_key        text;
    v_id         uuid;
    v_truck      uuid;
    v_product    uuid;
    v_category   uuid;
    v_month      date;
    v_keys       text[];
    v_trucks     uuid[];
    v_n_reports  integer := 0;
    v_n_trips    integer := 0;
    v_n_events   integer := 0;
    v_n_energy   integer := 0;
    v_deact      integer := 0;
    v_rc         integer;
BEGIN
    IF v_batch IS NULL OR v_batch !~ '^[a-z0-9][a-z0-9_.-]{2,60}$' THEN
        RAISE EXCEPTION 'Import: batch missing or invalid.' USING ERRCODE = 'P1215';
    END IF;
    IF v_plant_code IS NULL OR jsonb_typeof(p_payload->'days') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Import: plant.code and days[] are required.' USING ERRCODE = 'P1215';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.companys WHERE id_company = p_id_company AND is_active IS NOT FALSE) THEN
        RAISE EXCEPTION 'Import: company % does not exist or is inactive.', p_id_company USING ERRCODE = 'P1215';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.sitdes_downtime_categories WHERE id_company = p_id_company AND is_active)
       OR NOT EXISTS (SELECT 1 FROM public.sitdes_products WHERE id_company = p_id_company AND is_active) THEN
        RAISE EXCEPTION 'Import: company % has no SITDES catalogs (run the company seed first).', p_id_company
              USING ERRCODE = 'P1215';
    END IF;
    v_actor := 'import:' || v_batch;

    -- Front and plants -------------------------------------------------------------------------------------
    SELECT id INTO v_front FROM public.sitdes_fronts
     WHERE id_company = p_id_company AND code = p_payload#>>'{front,code}' AND is_active;
    IF v_front IS NULL THEN
        INSERT INTO public.sitdes_fronts (id_company, code, name, created_by)
        VALUES (p_id_company, p_payload#>>'{front,code}', p_payload#>>'{front,name}', v_actor)
        RETURNING id INTO v_front;
    END IF;

    FOR v_x IN SELECT p_payload->'plant' UNION ALL SELECT jsonb_array_elements(coalesce(p_payload->'other_plants', '[]'))
    LOOP
        SELECT id INTO v_id FROM public.sitdes_plants
         WHERE id_company = p_id_company AND code = v_x->>'code' AND is_active;
        IF v_id IS NULL THEN
            INSERT INTO public.sitdes_plants (id_company, id_front, code, name, location, bdp_m3h, is_operating, created_by)
            VALUES (p_id_company, v_front, v_x->>'code', v_x->>'name', v_x->>'location',
                    (v_x->>'bdp_m3h')::numeric, coalesce((v_x->>'is_operating')::boolean, true), v_actor)
            RETURNING id INTO v_id;
        END IF;
        IF v_x->>'code' = v_plant_code THEN
            v_plant := v_id;
        END IF;
    END LOOP;

    -- Shift --------------------------------------------------------------------------------------------------
    SELECT id INTO v_shift FROM public.sitdes_shifts
     WHERE id_company = p_id_company AND id_plant = v_plant AND code = p_payload#>>'{shift,code}' AND is_active;
    IF v_shift IS NULL THEN
        INSERT INTO public.sitdes_shifts (id_company, id_plant, code, name, nominal_hours, created_by)
        VALUES (p_id_company, v_plant, p_payload#>>'{shift,code}', p_payload#>>'{shift,name}',
                (p_payload#>>'{shift,nominal_hours}')::numeric, v_actor)
        RETURNING id INTO v_shift;
    END IF;

    -- Equipment of the plant -------------------------------------------------------------------------------
    FOR v_x IN SELECT jsonb_array_elements(coalesce(p_payload->'equipment', '[]'))
    LOOP
        IF NOT EXISTS (SELECT 1 FROM public.sitdes_equipment
                        WHERE id_company = p_id_company AND id_plant = v_plant AND code = v_x->>'code' AND is_active) THEN
            INSERT INTO public.sitdes_equipment (id_company, id_plant, code, name, equipment_type, sort_order, created_by)
            VALUES (p_id_company, v_plant, v_x->>'code', v_x->>'name', v_x->>'type',
                    coalesce((v_x->>'sort_order')::integer, 100), v_actor);
        END IF;
    END LOOP;

    -- Trucks and capacities ------------------------------------------------------------------------------
    FOR v_x IN SELECT jsonb_array_elements(coalesce(p_payload->'trucks', '[]'))
    LOOP
        SELECT id INTO v_truck FROM public.sitdes_trucks
         WHERE id_company = p_id_company AND code = v_x->>'code' AND is_active;
        IF v_truck IS NULL THEN
            INSERT INTO public.sitdes_trucks (id_company, code, name, brand, sort_order, created_by)
            VALUES (p_id_company, v_x->>'code', v_x->>'name', v_x->>'brand', coalesce((v_x->>'sort_order')::integer, 100), v_actor)
            RETURNING id INTO v_truck;
        END IF;
        UPDATE public.sitdes_truck_capacities SET capacity_m3 = (v_x->>'capacity_m3')::numeric, updated_by = v_actor
         WHERE id_company = p_id_company AND id_truck = v_truck AND valid_from = (v_x->>'valid_from')::date AND is_active
           AND capacity_m3 IS DISTINCT FROM (v_x->>'capacity_m3')::numeric;
        INSERT INTO public.sitdes_truck_capacities (id_company, id_truck, capacity_m3, valid_from, created_by)
        SELECT p_id_company, v_truck, (v_x->>'capacity_m3')::numeric, (v_x->>'valid_from')::date, v_actor
         WHERE NOT EXISTS (SELECT 1 FROM public.sitdes_truck_capacities
                            WHERE id_company = p_id_company AND id_truck = v_truck
                              AND valid_from = (v_x->>'valid_from')::date AND is_active);
    END LOOP;

    -- Plant product mix -----------------------------------------------------------------------------------
    FOR v_x IN SELECT jsonb_build_object('code', e.key, 'pct', e.value)
                 FROM jsonb_each(coalesce(p_payload#>'{mix,products}', '{}')) e
    LOOP
        SELECT id INTO v_product FROM public.sitdes_products
         WHERE id_company = p_id_company AND code = v_x->>'code' AND is_active;
        IF v_product IS NULL THEN
            RAISE EXCEPTION 'Import: unknown product code %.', v_x->>'code' USING ERRCODE = 'P1215';
        END IF;
        UPDATE public.sitdes_plant_product_mix SET percentage = (v_x->>'pct')::numeric, updated_by = v_actor
         WHERE id_company = p_id_company AND id_plant = v_plant AND id_product = v_product
           AND valid_from = (p_payload#>>'{mix,valid_from}')::date AND is_active
           AND percentage IS DISTINCT FROM (v_x->>'pct')::numeric;
        INSERT INTO public.sitdes_plant_product_mix (id_company, id_plant, id_product, percentage, valid_from, created_by)
        SELECT p_id_company, v_plant, v_product, (v_x->>'pct')::numeric, (p_payload#>>'{mix,valid_from}')::date, v_actor
         WHERE NOT EXISTS (SELECT 1 FROM public.sitdes_plant_product_mix
                            WHERE id_company = p_id_company AND id_plant = v_plant AND id_product = v_product
                              AND valid_from = (p_payload#>>'{mix,valid_from}')::date AND is_active);
    END LOOP;

    -- Monthly target ------------------------------------------------------------------------------------
    IF p_payload ? 'monthly_target' THEN
        v_x := p_payload->'monthly_target';
        UPDATE public.sitdes_monthly_targets
           SET working_days = (v_x->>'working_days')::integer, target_m3 = (v_x->>'target_m3')::numeric,
               target_trips = (v_x->>'target_trips')::integer, updated_by = v_actor
         WHERE id_company = p_id_company AND id_plant = v_plant AND is_active
           AND period_year = (v_x->>'year')::integer AND period_month = (v_x->>'month')::integer;
        GET DIAGNOSTICS v_rc = ROW_COUNT;
        IF v_rc = 0 THEN
            INSERT INTO public.sitdes_monthly_targets (id_company, id_plant, period_year, period_month, working_days,
                                                       target_m3, target_trips, created_by)
            VALUES (p_id_company, v_plant, (v_x->>'year')::integer, (v_x->>'month')::integer,
                    (v_x->>'working_days')::integer, (v_x->>'target_m3')::numeric, (v_x->>'target_trips')::integer, v_actor);
        END IF;
    END IF;

    -- Days -----------------------------------------------------------------------------------------------
    FOR v_day IN SELECT jsonb_array_elements(p_payload->'days')
    LOOP
        v_date := (v_day->>'date')::date;
        v_month := date_trunc('month', v_date)::date;
        v_key := v_batch || ':' || v_plant_code || ':' || to_char(v_date, 'YYYY-MM-DD');

        -- daily target
        UPDATE public.sitdes_daily_targets
           SET target_m3 = (v_day->>'target_m3')::numeric, target_trips = (v_day->>'target_trips')::integer,
               updated_by = v_actor
         WHERE id_company = p_id_company AND id_plant = v_plant AND target_date = v_date AND is_active;
        GET DIAGNOSTICS v_rc = ROW_COUNT;
        IF v_rc = 0 AND v_day ? 'target_m3' THEN
            INSERT INTO public.sitdes_daily_targets (id_company, id_plant, target_date, target_m3, target_trips, created_by)
            VALUES (p_id_company, v_plant, v_date, (v_day->>'target_m3')::numeric, (v_day->>'target_trips')::integer, v_actor);
        END IF;

        -- report: never over a captured one
        IF EXISTS (SELECT 1 FROM public.sitdes_daily_reports
                    WHERE id_company = p_id_company AND id_plant = v_plant AND id_shift = v_shift
                      AND report_date = v_date AND is_active AND source <> 'IMPORT') THEN
            RAISE EXCEPTION 'Import: a captured report already exists for % (plant %). Nothing was imported.', v_date, v_plant_code
                  USING ERRCODE = 'P1215';
        END IF;
        SELECT id INTO v_report FROM public.sitdes_daily_reports
         WHERE id_company = p_id_company AND import_key = v_key;
        IF v_report IS NULL THEN
            INSERT INTO public.sitdes_daily_reports (id_company, id_plant, id_shift, report_date, scheduled_hours, notes,
                                                     source, import_key, created_by)
            VALUES (p_id_company, v_plant, v_shift, v_date, (v_day->>'scheduled_hours')::numeric, v_day->>'notes',
                    'IMPORT', v_key, v_actor)
            RETURNING id INTO v_report;
        ELSE
            UPDATE public.sitdes_daily_reports SET status = 'DRAFT', updated_by = v_actor
             WHERE id = v_report AND status = 'CLOSED';
            UPDATE public.sitdes_daily_reports
               SET scheduled_hours = (v_day->>'scheduled_hours')::numeric, notes = v_day->>'notes',
                   is_active = true, updated_by = v_actor
             WHERE id = v_report;
        END IF;
        v_n_reports := v_n_reports + 1;

        -- trips (one row per truck with trips > 0)
        v_trucks := ARRAY[]::uuid[];
        FOR v_x IN SELECT jsonb_build_object('code', e.key, 'trips', e.value)
                     FROM jsonb_each(coalesce(v_day->'trips', '{}')) e
                    WHERE (e.value)::text::integer > 0
        LOOP
            SELECT id INTO v_truck FROM public.sitdes_trucks
             WHERE id_company = p_id_company AND code = v_x->>'code' AND is_active;
            IF v_truck IS NULL THEN
                RAISE EXCEPTION 'Import: unknown truck code % on %.', v_x->>'code', v_date USING ERRCODE = 'P1215';
            END IF;
            v_trucks := v_trucks || v_truck;
            UPDATE public.sitdes_hopper_trips SET trips = (v_x->>'trips')::integer, capacity_m3 = NULL, updated_by = v_actor
             WHERE id_company = p_id_company AND id_report = v_report AND id_truck = v_truck AND is_active;
            GET DIAGNOSTICS v_rc = ROW_COUNT;
            IF v_rc = 0 THEN
                INSERT INTO public.sitdes_hopper_trips (id_company, id_report, id_truck, trips, capacity_m3, created_by)
                VALUES (p_id_company, v_report, v_truck, (v_x->>'trips')::integer, NULL, v_actor);
            END IF;
            v_n_trips := v_n_trips + (v_x->>'trips')::integer;
        END LOOP;
        UPDATE public.sitdes_hopper_trips SET is_active = false, updated_by = v_actor
         WHERE id_company = p_id_company AND id_report = v_report AND is_active AND NOT (id_truck = ANY (v_trucks));
        GET DIAGNOSTICS v_rc = ROW_COUNT;
        v_deact := v_deact + v_rc;

        -- product mix of the day (prefilled by the trigger on insert; the payload wins)
        FOR v_x IN SELECT jsonb_build_object('code', e.key, 'pct', e.value)
                     FROM jsonb_each(coalesce(v_day->'mix', '{}')) e
        LOOP
            SELECT id INTO v_product FROM public.sitdes_products
             WHERE id_company = p_id_company AND code = v_x->>'code' AND is_active;
            IF v_product IS NULL THEN
                RAISE EXCEPTION 'Import: unknown product code % on %.', v_x->>'code', v_date USING ERRCODE = 'P1215';
            END IF;
            UPDATE public.sitdes_report_product_mix SET percentage = (v_x->>'pct')::numeric, updated_by = v_actor
             WHERE id_company = p_id_company AND id_report = v_report AND id_product = v_product AND is_active;
            GET DIAGNOSTICS v_rc = ROW_COUNT;
            IF v_rc = 0 THEN
                INSERT INTO public.sitdes_report_product_mix (id_company, id_report, id_product, percentage, created_by)
                VALUES (p_id_company, v_report, v_product, (v_x->>'pct')::numeric, v_actor);
            END IF;
        END LOOP;

        -- downtime (one event per category with hours; key = batch:plant:date:category)
        v_keys := ARRAY[]::text[];
        FOR v_x IN SELECT jsonb_array_elements(coalesce(v_day->'downtime', '[]'))
        LOOP
            SELECT id INTO v_category FROM public.sitdes_downtime_categories
             WHERE id_company = p_id_company AND code = v_x->>'category' AND is_active;
            IF v_category IS NULL THEN
                RAISE EXCEPTION 'Import: unknown downtime category % on %.', v_x->>'category', v_date USING ERRCODE = 'P1215';
            END IF;
            v_key := v_batch || ':' || v_plant_code || ':' || to_char(v_date, 'YYYY-MM-DD') || ':' || (v_x->>'category');
            v_keys := v_keys || v_key;
            UPDATE public.sitdes_downtime_events
               SET id_category = v_category, duration_h = (v_x->>'hours')::numeric, description = v_day->>'downtime_text',
                   is_active = true, updated_by = v_actor
             WHERE id_company = p_id_company AND import_key = v_key;
            GET DIAGNOSTICS v_rc = ROW_COUNT;
            IF v_rc = 0 THEN
                INSERT INTO public.sitdes_downtime_events (id_company, id_report, id_category, duration_h, description,
                                                           import_key, created_by)
                VALUES (p_id_company, v_report, v_category, (v_x->>'hours')::numeric, v_day->>'downtime_text', v_key, v_actor);
            END IF;
            v_n_events := v_n_events + 1;
        END LOOP;
        UPDATE public.sitdes_downtime_events SET is_active = false, updated_by = v_actor
         WHERE id_company = p_id_company AND id_report = v_report AND is_active AND NOT (import_key = ANY (v_keys));
        GET DIAGNOSTICS v_rc = ROW_COUNT;
        v_deact := v_deact + v_rc;

        -- energy
        IF v_day->'energy' IS NOT NULL AND jsonb_typeof(v_day->'energy') = 'object' THEN
            UPDATE public.sitdes_energy_readings
               SET kwh_start = (v_day#>>'{energy,kwh_start}')::numeric, kwh_end = (v_day#>>'{energy,kwh_end}')::numeric,
                   updated_by = v_actor
             WHERE id_company = p_id_company AND id_report = v_report AND is_active;
            GET DIAGNOSTICS v_rc = ROW_COUNT;
            IF v_rc = 0 THEN
                INSERT INTO public.sitdes_energy_readings (id_company, id_report, kwh_start, kwh_end, created_by)
                VALUES (p_id_company, v_report, (v_day#>>'{energy,kwh_start}')::numeric,
                        (v_day#>>'{energy,kwh_end}')::numeric, v_actor);
            END IF;
            v_n_energy := v_n_energy + 1;
        ELSE
            UPDATE public.sitdes_energy_readings SET is_active = false, updated_by = v_actor
             WHERE id_company = p_id_company AND id_report = v_report AND is_active;
            GET DIAGNOSTICS v_rc = ROW_COUNT;
            v_deact := v_deact + v_rc;
        END IF;

        -- close
        UPDATE public.sitdes_daily_reports SET status = 'CLOSED', closed_by = v_actor, updated_by = v_actor
         WHERE id = v_report;
    END LOOP;

    RETURN jsonb_build_object('company', p_id_company, 'batch', v_batch, 'plant', v_plant_code,
                              'reports', v_n_reports, 'trips', v_n_trips, 'downtime_events', v_n_events,
                              'energy_readings', v_n_energy, 'deactivated_rows', v_deact);
END $$;
COMMENT ON FUNCTION public.fn_sitdes_import_month(integer, jsonb) IS
  'Imports one month of one plant from the JSON payload of 121_sitdes_xlsx_to_json.py. Re-runnable, never deletes, never overwrites captured reports. psql only.';

-- 8) KPI views ------------------------------------------------------------------------------------------
-- Every view exposes id, id_company and created_at (gateway contract). Inactive rows are excluded. Ratios are
-- fractions (0.655 = 65.5 %), NULL when the denominator is zero.

CREATE OR REPLACE VIEW public.vw_sitdes_daily_production AS
SELECT r.id,
       r.id_company,
       r.created_at,
       r.id_plant,
       p.code                                      AS plant_code,
       p.name                                      AS plant_name,
       p.id_front,
       r.report_date,
       date_trunc('month', r.report_date)::date    AS period_month,
       r.status,
       r.source,
       coalesce(t.trips, 0)                        AS trips,
       coalesce(t.fed_m3, 0)::numeric(12,2)        AS fed_m3,
       dt.target_trips,
       dt.target_m3,
       CASE WHEN dt.target_m3 > 0 THEN round(coalesce(t.fed_m3, 0) / dt.target_m3, 4) END AS compliance,
       (coalesce(t.fed_m3, 0) > 1)                 AS is_worked_day
  FROM public.sitdes_daily_reports r
  JOIN public.sitdes_plants p ON p.id = r.id_plant AND p.id_company = r.id_company
  LEFT JOIN LATERAL (SELECT sum(h.trips)::integer AS trips, sum(h.trips * h.capacity_m3) AS fed_m3
                       FROM public.sitdes_hopper_trips h
                      WHERE h.id_report = r.id AND h.id_company = r.id_company AND h.is_active) t ON true
  LEFT JOIN public.sitdes_daily_targets dt
         ON dt.id_company = r.id_company AND dt.id_plant = r.id_plant AND dt.target_date = r.report_date AND dt.is_active
 WHERE r.is_active;
COMMENT ON VIEW public.vw_sitdes_daily_production IS 'One row per active daily report: trips, fed m3, daily target and compliance.';

CREATE OR REPLACE VIEW public.vw_sitdes_daily_truck_trips AS
SELECT h.id,
       h.id_company,
       h.created_at,
       r.id                                     AS id_report,
       r.id_plant,
       r.report_date,
       date_trunc('month', r.report_date)::date AS period_month,
       h.id_truck,
       tk.code                                  AS truck_code,
       tk.name                                  AS truck_name,
       h.trips,
       h.capacity_m3,
       (h.trips * h.capacity_m3)::numeric(12,2) AS fed_m3
  FROM public.sitdes_hopper_trips h
  JOIN public.sitdes_daily_reports r ON r.id = h.id_report AND r.id_company = h.id_company AND r.is_active
  JOIN public.sitdes_trucks tk ON tk.id = h.id_truck AND tk.id_company = h.id_company
 WHERE h.is_active;

CREATE OR REPLACE VIEW public.vw_sitdes_daily_product_output AS
SELECT m.id,
       m.id_company,
       m.created_at,
       r.id                                     AS id_report,
       r.id_plant,
       r.report_date,
       date_trunc('month', r.report_date)::date AS period_month,
       m.id_product,
       pr.code                                  AS product_code,
       pr.name                                  AS product_name,
       m.percentage,
       round(coalesce(dp.fed_m3, 0) * m.percentage / 100, 3) AS output_m3,
       m.measured_m3
  FROM public.sitdes_report_product_mix m
  JOIN public.sitdes_daily_reports r ON r.id = m.id_report AND r.id_company = m.id_company AND r.is_active
  JOIN public.sitdes_products pr ON pr.id = m.id_product AND pr.id_company = m.id_company
  JOIN public.vw_sitdes_daily_production dp ON dp.id = r.id AND dp.id_company = r.id_company
 WHERE m.is_active;

CREATE OR REPLACE VIEW public.vw_sitdes_daily_times AS
SELECT r.id,
       r.id_company,
       r.created_at,
       r.id_plant,
       r.report_date,
       date_trunc('month', r.report_date)::date                    AS period_month,
       r.scheduled_hours,
       coalesce(d.plant_stop_h, 0)                                 AS plant_stop_h,
       coalesce(d.no_feed_h, 0)                                    AS no_feed_h,
       greatest(r.scheduled_hours - coalesce(d.plant_stop_h, 0) - coalesce(d.no_feed_h, 0), 0) AS operated_h,
       CASE WHEN r.scheduled_hours > 0 THEN
            round((greatest(r.scheduled_hours - coalesce(d.plant_stop_h, 0) - coalesce(d.no_feed_h, 0), 0)
                   + coalesce(d.no_feed_h, 0)) / r.scheduled_hours, 4) END AS availability,
       CASE WHEN greatest(r.scheduled_hours - coalesce(d.plant_stop_h, 0), 0) > 0 THEN
            round(greatest(r.scheduled_hours - coalesce(d.plant_stop_h, 0) - coalesce(d.no_feed_h, 0), 0)
                  / (greatest(r.scheduled_hours - coalesce(d.plant_stop_h, 0) - coalesce(d.no_feed_h, 0), 0)
                     + coalesce(d.no_feed_h, 0)), 4) END AS utilization,
       (coalesce(d.plant_stop_h, 0) + coalesce(d.no_feed_h, 0) > r.scheduled_hours) AS has_excess_downtime
  FROM public.sitdes_daily_reports r
  LEFT JOIN LATERAL (SELECT sum(e.duration_h) FILTER (WHERE c.stop_group = 'PLANT_STOP') AS plant_stop_h,
                            sum(e.duration_h) FILTER (WHERE c.stop_group = 'NO_FEED')    AS no_feed_h
                       FROM public.sitdes_downtime_events e
                       JOIN public.sitdes_downtime_categories c ON c.id = e.id_category AND c.id_company = e.id_company
                      WHERE e.id_report = r.id AND e.id_company = r.id_company AND e.is_active) d ON true
 WHERE r.is_active;
COMMENT ON VIEW public.vw_sitdes_daily_times IS
  'Scheduled, stop and operated hours per report. operated = scheduled - plant stops - no-feed (always computed). has_excess_downtime flags captures where stops exceed the schedule.';

CREATE OR REPLACE VIEW public.vw_sitdes_monthly_kpis AS
WITH days AS (
    SELECT dp.id_company, dp.id_plant, dp.period_month,
           min(dp.created_at)                                        AS created_at,
           sum(dp.trips)                                             AS trips,
           sum(dp.fed_m3)                                            AS fed_m3,
           count(*) FILTER (WHERE dp.is_worked_day)                  AS worked_days,
           sum(dt.scheduled_hours)                                   AS scheduled_h,
           sum(dt.operated_h)                                        AS operated_h,
           sum(dt.plant_stop_h)                                      AS plant_stop_h,
           sum(dt.no_feed_h)                                         AS no_feed_h,
           sum(e.kwh)                                                AS kwh,
           sum(dp.fed_m3) FILTER (WHERE e.kwh IS NOT NULL)           AS kwh_fed_m3,
           count(e.kwh)                                              AS kwh_days
      FROM public.vw_sitdes_daily_production dp
      JOIN public.vw_sitdes_daily_times dt ON dt.id = dp.id AND dt.id_company = dp.id_company
      LEFT JOIN LATERAL (SELECT sum(er.kwh_end - er.kwh_start) AS kwh
                           FROM public.sitdes_energy_readings er
                          WHERE er.id_report = dp.id AND er.id_company = dp.id_company AND er.is_active) e ON true
     GROUP BY dp.id_company, dp.id_plant, dp.period_month
), failures AS (
    SELECT r.id_company, r.id_plant, date_trunc('month', r.report_date)::date AS period_month,
           count(*)          AS timed_failures,
           sum(e.duration_h) AS timed_failure_h
      FROM public.sitdes_downtime_events e
      JOIN public.sitdes_daily_reports r ON r.id = e.id_report AND r.id_company = e.id_company AND r.is_active
      JOIN public.sitdes_downtime_categories c ON c.id = e.id_category AND c.id_company = e.id_company
     WHERE e.is_active AND e.start_time IS NOT NULL AND c.stop_group = 'PLANT_STOP' AND NOT c.is_scheduled
     GROUP BY 1, 2, 3
), k AS (
    SELECT d.*,
           p.code AS plant_code, p.name AS plant_name, p.id_front, p.bdp_m3h,
           mt.working_days, mt.target_m3, mt.target_trips,
           f.timed_failures, f.timed_failure_h,
           CASE WHEN d.scheduled_h > 0 THEN (d.operated_h + d.no_feed_h) / d.scheduled_h END AS availability_raw,
           CASE WHEN d.operated_h + d.no_feed_h > 0 THEN d.operated_h / (d.operated_h + d.no_feed_h) END AS utilization_raw,
           CASE WHEN d.operated_h > 0 THEN d.fed_m3 / d.operated_h END AS productivity_raw
      FROM days d
      JOIN public.sitdes_plants p ON p.id = d.id_plant AND p.id_company = d.id_company
      LEFT JOIN public.sitdes_monthly_targets mt
             ON mt.id_company = d.id_company AND mt.id_plant = d.id_plant AND mt.is_active
            AND make_date(mt.period_year, mt.period_month, 1) = d.period_month
      LEFT JOIN failures f ON f.id_company = d.id_company AND f.id_plant = d.id_plant AND f.period_month = d.period_month
)
SELECT md5(k.id_company::text || ':' || k.id_plant::text || ':' || k.period_month::text) AS id,
       k.id_company,
       k.created_at,
       k.id_plant,
       k.plant_code,
       k.plant_name,
       k.id_front,
       k.period_month,
       k.trips,
       k.target_trips,
       CASE WHEN k.target_trips > 0 THEN round(k.trips::numeric / k.target_trips, 4) END            AS trips_compliance,
       k.fed_m3::numeric(12,2)                                                                      AS fed_m3,
       k.target_m3,
       CASE WHEN k.target_m3 > 0 THEN round(k.fed_m3 / k.target_m3, 4) END                          AS compliance,
       k.worked_days,
       k.working_days,
       CASE WHEN k.worked_days > 0 THEN round(k.fed_m3 / k.worked_days, 2) END                      AS avg_daily_m3,
       CASE WHEN k.worked_days > 0 AND k.working_days IS NOT NULL
            THEN round(k.fed_m3 / k.worked_days * k.working_days, 2) END                            AS trend_m3,
       k.scheduled_h,
       k.operated_h,
       k.plant_stop_h,
       k.no_feed_h,
       round(k.availability_raw, 4)                                                                 AS availability,
       round(k.utilization_raw, 4)                                                                  AS utilization,
       round(k.productivity_raw, 2)                                                                 AS productivity_m3h,
       k.bdp_m3h,
       CASE WHEN k.bdp_m3h > 0 THEN round(k.productivity_raw / k.bdp_m3h, 4) END                    AS performance,
       CASE WHEN k.bdp_m3h > 0 THEN round(k.availability_raw * k.utilization_raw * k.productivity_raw / k.bdp_m3h, 4) END AS oee,
       k.kwh,
       k.kwh_days,
       CASE WHEN k.kwh_fed_m3 > 0 THEN round(k.kwh / k.kwh_fed_m3, 3) END                           AS kwh_per_m3,
       coalesce(k.timed_failures, 0)                                                                AS timed_failures,
       CASE WHEN k.timed_failures > 0 THEN round(k.operated_h / k.timed_failures, 2) END            AS mtbf_h,
       CASE WHEN k.timed_failures > 0 THEN round(k.timed_failure_h / k.timed_failures, 2) END       AS mttr_h
  FROM k;
COMMENT ON VIEW public.vw_sitdes_monthly_kpis IS
  'Monthly KPIs per plant: volume vs target, trend, availability, utilization (standard formula), productivity vs BDP, OEE, kWh/m3, MTBF/MTTR (only events with start/end times).';

CREATE OR REPLACE VIEW public.vw_sitdes_monthly_product_output AS
SELECT md5(o.id_company::text || ':' || o.id_plant::text || ':' || o.period_month::text || ':' || o.id_product::text) AS id,
       o.id_company,
       min(o.created_at)                  AS created_at,
       o.id_plant,
       o.period_month,
       o.id_product,
       o.product_code,
       o.product_name,
       sum(o.output_m3)::numeric(12,2)    AS output_m3,
       CASE WHEN sum(dp.fed_m3) > 0 THEN round(sum(o.output_m3) / sum(dp.fed_m3), 4) END AS share
  FROM public.vw_sitdes_daily_product_output o
  JOIN public.vw_sitdes_daily_production dp ON dp.id = o.id_report AND dp.id_company = o.id_company
 GROUP BY o.id_company, o.id_plant, o.period_month, o.id_product, o.product_code, o.product_name;

CREATE OR REPLACE VIEW public.vw_sitdes_downtime_pareto AS
WITH agg AS (
    SELECT r.id_company, r.id_plant, date_trunc('month', r.report_date)::date AS period_month,
           c.id AS id_category, c.code AS category_code, c.name AS category_name, c.stop_group,
           min(e.created_at) AS created_at,
           sum(e.duration_h) AS hours,
           count(*)          AS events
      FROM public.sitdes_downtime_events e
      JOIN public.sitdes_daily_reports r ON r.id = e.id_report AND r.id_company = e.id_company AND r.is_active
      JOIN public.sitdes_downtime_categories c ON c.id = e.id_category AND c.id_company = e.id_company
     WHERE e.is_active
     GROUP BY 1, 2, 3, 4, 5, 6, 7
)
SELECT md5(a.id_company::text || ':' || a.id_plant::text || ':' || a.period_month::text || ':' || a.id_category::text) AS id,
       a.id_company, a.created_at, a.id_plant, a.period_month, a.id_category, a.category_code, a.category_name,
       a.stop_group, a.hours, a.events,
       row_number() OVER w AS rank,
       round(a.hours / sum(a.hours) OVER (PARTITION BY a.id_company, a.id_plant, a.period_month), 4) AS share,
       round(sum(a.hours) OVER (w ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
             / sum(a.hours) OVER (PARTITION BY a.id_company, a.id_plant, a.period_month), 4)        AS cumulative_share
  FROM agg a
WINDOW w AS (PARTITION BY a.id_company, a.id_plant, a.period_month ORDER BY a.hours DESC, a.category_code);

CREATE OR REPLACE VIEW public.vw_sitdes_downtime_detail AS
SELECT e.id,
       e.id_company,
       e.created_at,
       r.id                                     AS id_report,
       r.id_plant,
       r.report_date,
       date_trunc('month', r.report_date)::date AS period_month,
       c.code                                   AS category_code,
       c.name                                   AS category_name,
       c.stop_group,
       ca.name                                  AS cause_name,
       eq.name                                  AS equipment_name,
       e.start_time,
       e.end_time,
       e.duration_h,
       e.description
  FROM public.sitdes_downtime_events e
  JOIN public.sitdes_daily_reports r ON r.id = e.id_report AND r.id_company = e.id_company AND r.is_active
  JOIN public.sitdes_downtime_categories c ON c.id = e.id_category AND c.id_company = e.id_company
  LEFT JOIN public.sitdes_downtime_causes ca ON ca.id = e.id_cause AND ca.id_company = e.id_company
  LEFT JOIN public.sitdes_equipment eq ON eq.id = e.id_equipment AND eq.id_company = e.id_company
 WHERE e.is_active;

-- 9) crud_models (v6/CRUD) ------------------------------------------------------------------------------

INSERT INTO public.crud_models (model_name, table_name, primary_key, allowed_fields, default_filter, schema_json,
                                allowed_ops, hooks, allowed_roles_select, allowed_roles_insert, allowed_roles_update,
                                allowed_roles_delete, joins, is_global, sp_requires_tenant)
SELECT v.model_name, v.table_name, 'id', v.fields::jsonb, NULL, '{}'::jsonb, v.ops::text[],
       '{"pre":[],"post":[],"registered_by":"121_sitdes_production.sql"}'::jsonb,
       v.r_sel, v.r_ins, v.r_upd, 'NONE', '[]'::jsonb, false, true
  FROM (VALUES
    -- catalogs controlled by direction
    ('sitdes_fronts', 'sitdes_fronts',
     '["id_company","code","name","manager_name","notes","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER', 'ADMIN,OWNER'),
    ('sitdes_plants', 'sitdes_plants',
     '["id_company","id_front","code","name","location","bdp_m3h","is_operating","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER', 'ADMIN,OWNER'),
    ('sitdes_products', 'sitdes_products',
     '["id_company","code","name","is_final_product","density_t_m3","sort_order","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER', 'ADMIN,OWNER'),
    ('sitdes_plant_product_mix', 'sitdes_plant_product_mix',
     '["id_company","id_plant","id_product","percentage","valid_from","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER', 'ADMIN,OWNER'),
    ('sitdes_truck_capacities', 'sitdes_truck_capacities',
     '["id_company","id_truck","capacity_m3","valid_from","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER', 'ADMIN,OWNER'),
    ('sitdes_downtime_categories', 'sitdes_downtime_categories',
     '["id_company","code","name","stop_group","is_scheduled","sort_order","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER', 'ADMIN,OWNER'),
    ('sitdes_shifts', 'sitdes_shifts',
     '["id_company","id_plant","code","name","start_time","end_time","nominal_hours","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER', 'ADMIN,OWNER'),
    ('sitdes_monthly_targets', 'sitdes_monthly_targets',
     '["id_company","id_plant","period_year","period_month","working_days","target_m3","target_trips","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER', 'ADMIN,OWNER'),
    ('sitdes_daily_targets', 'sitdes_daily_targets',
     '["id_company","id_plant","target_date","target_m3","target_trips","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER', 'ADMIN,OWNER'),
    -- operational catalogs (plant manager too)
    ('sitdes_trucks', 'sitdes_trucks',
     '["id_company","code","name","brand","truck_type","ownership","box_length_m","box_width_m","box_height_m","jack_volume_m3","sort_order","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR'),
    ('sitdes_equipment', 'sitdes_equipment',
     '["id_company","id_plant","code","name","equipment_type","sort_order","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR'),
    ('sitdes_downtime_causes', 'sitdes_downtime_causes',
     '["id_company","id_category","name","sort_order","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR'),
    -- daily capture (status is not writable here; source/import_key never through the gateway)
    ('sitdes_daily_reports', 'sitdes_daily_reports',
     '["id_company","id_plant","id_shift","report_date","scheduled_hours","notes","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR'),
    ('sitdes_daily_report_status', 'sitdes_daily_reports',
     '["id_company","status"]',
     '{GETONE,UPDATE}', 'ADMIN,OWNER', 'NONE', 'ADMIN,OWNER'),
    ('sitdes_hopper_trips', 'sitdes_hopper_trips',
     '["id_company","id_report","id_truck","trips","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR'),
    ('sitdes_report_product_mix', 'sitdes_report_product_mix',
     '["id_company","id_report","id_product","percentage","measured_m3","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR'),
    ('sitdes_downtime_events', 'sitdes_downtime_events',
     '["id_company","id_report","id_category","id_cause","id_equipment","start_time","end_time","duration_h","description","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR'),
    ('sitdes_energy_readings', 'sitdes_energy_readings',
     '["id_company","id_report","kwh_start","kwh_end","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR'),
    ('sitdes_trip_reconciliations', 'sitdes_trip_reconciliations',
     '["id_company","id_report","source_name","trips","notes","is_active"]',
     '{SELECT,GETONE,GETALL,INSERT,UPDATE}', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR', 'ADMIN,OWNER,EDITOR'),
    -- KPI views (read-only)
    ('sitdes_daily_production', 'vw_sitdes_daily_production',
     '["id_company","id_plant","plant_code","plant_name","id_front","report_date","period_month","status","source","trips","fed_m3","target_trips","target_m3","compliance","is_worked_day","created_at"]',
     '{SELECT,GETONE,GETALL}', 'ADMIN,OWNER,EDITOR', 'NONE', 'NONE'),
    ('sitdes_daily_truck_trips', 'vw_sitdes_daily_truck_trips',
     '["id_company","id_report","id_plant","report_date","period_month","id_truck","truck_code","truck_name","trips","capacity_m3","fed_m3","created_at"]',
     '{SELECT,GETONE,GETALL}', 'ADMIN,OWNER,EDITOR', 'NONE', 'NONE'),
    ('sitdes_daily_product_output', 'vw_sitdes_daily_product_output',
     '["id_company","id_report","id_plant","report_date","period_month","id_product","product_code","product_name","percentage","output_m3","measured_m3","created_at"]',
     '{SELECT,GETONE,GETALL}', 'ADMIN,OWNER,EDITOR', 'NONE', 'NONE'),
    ('sitdes_daily_times', 'vw_sitdes_daily_times',
     '["id_company","id_plant","report_date","period_month","scheduled_hours","plant_stop_h","no_feed_h","operated_h","availability","utilization","has_excess_downtime","created_at"]',
     '{SELECT,GETONE,GETALL}', 'ADMIN,OWNER,EDITOR', 'NONE', 'NONE'),
    ('sitdes_monthly_kpis', 'vw_sitdes_monthly_kpis',
     '["id_company","id_plant","plant_code","plant_name","id_front","period_month","trips","target_trips","trips_compliance","fed_m3","target_m3","compliance","worked_days","working_days","avg_daily_m3","trend_m3","scheduled_h","operated_h","plant_stop_h","no_feed_h","availability","utilization","productivity_m3h","bdp_m3h","performance","oee","kwh","kwh_days","kwh_per_m3","timed_failures","mtbf_h","mttr_h","created_at"]',
     '{SELECT,GETONE,GETALL}', 'ADMIN,OWNER,EDITOR', 'NONE', 'NONE'),
    ('sitdes_monthly_product_output', 'vw_sitdes_monthly_product_output',
     '["id_company","id_plant","period_month","id_product","product_code","product_name","output_m3","share","created_at"]',
     '{SELECT,GETONE,GETALL}', 'ADMIN,OWNER,EDITOR', 'NONE', 'NONE'),
    ('sitdes_downtime_pareto', 'vw_sitdes_downtime_pareto',
     '["id_company","id_plant","period_month","id_category","category_code","category_name","stop_group","hours","events","rank","share","cumulative_share","created_at"]',
     '{SELECT,GETONE,GETALL}', 'ADMIN,OWNER,EDITOR', 'NONE', 'NONE'),
    ('sitdes_downtime_detail', 'vw_sitdes_downtime_detail',
     '["id_company","id_report","id_plant","report_date","period_month","category_code","category_name","stop_group","cause_name","equipment_name","start_time","end_time","duration_h","description","created_at"]',
     '{SELECT,GETONE,GETALL}', 'ADMIN,OWNER,EDITOR', 'NONE', 'NONE')
  ) v(model_name, table_name, fields, ops, r_sel, r_ins, r_upd)
ON CONFLICT (model_name) DO UPDATE SET
    table_name = EXCLUDED.table_name, primary_key = EXCLUDED.primary_key,
    allowed_fields = EXCLUDED.allowed_fields, default_filter = EXCLUDED.default_filter,
    schema_json = EXCLUDED.schema_json, allowed_ops = EXCLUDED.allowed_ops, hooks = EXCLUDED.hooks,
    allowed_roles_select = EXCLUDED.allowed_roles_select, allowed_roles_insert = EXCLUDED.allowed_roles_insert,
    allowed_roles_update = EXCLUDED.allowed_roles_update, allowed_roles_delete = EXCLUDED.allowed_roles_delete,
    joins = EXCLUDED.joins, is_global = EXCLUDED.is_global, sp_requires_tenant = EXCLUDED.sp_requires_tenant;

-- 10) Post-checks ---------------------------------------------------------------------------------------

DO $$
DECLARE
    v_n integer;
BEGIN
    SELECT count(*) INTO v_n FROM public.crud_models WHERE hooks->>'registered_by' = '121_sitdes_production.sql';
    IF v_n <> 27 THEN
        RAISE EXCEPTION 'POST-CHECK: expected 27 sitdes models, found %.', v_n;
    END IF;
    SELECT count(*) INTO v_n FROM public.crud_models
     WHERE hooks->>'registered_by' = '121_sitdes_production.sql'
       AND (NOT allowed_fields ? 'id_company' OR allowed_fields ? 'id' OR allowed_roles_delete <> 'NONE' OR is_global);
    IF v_n <> 0 THEN
        RAISE EXCEPTION 'POST-CHECK: % sitdes model(s) without id_company, with id, deletable or global.', v_n;
    END IF;
    SELECT count(*) INTO v_n FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name LIKE 'sitdes\_%' AND table_type = 'BASE TABLE';
    IF v_n <> 18 THEN
        RAISE EXCEPTION 'POST-CHECK: expected 18 sitdes tables, found %.', v_n;
    END IF;
    RAISE NOTICE '121 post-checks OK: 18 tables, 8 views, 27 models.';
END $$;

\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 121 COMMITTED ***'
\else
ROLLBACK;
\echo '*** 121 DRY RUN: everything ran and was rolled back ***'
\endif
\endif
