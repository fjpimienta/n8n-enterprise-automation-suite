-- Migration 026: Padrón corrections from documents supplied on 2026-07-28/29.
--
-- WHAT CHANGED IN OUR UNDERSTANDING
--   * "UPP Ejemplo D" is the rancho name; "Rancho Ejemplo D" is the ranchería. Same unit.
--     Its key is 27-999-9004-001, in TABASCO — the database had it as
--     otro municipio, Chiapas, which would have made every movement to/from it look
--     intrastate when it is in fact interstate.
--   * Its titular is Titular B, NOT Titular A. Two holders
--     operate across the same set of predios.
--   * UPP Ejemplo B is currently "bloqueada" per the client. That is a registry state,
--     not is_active = false: the unit exists and its history must stay queryable.
--
-- STILL MISSING (not handled here)
--   * UPP 07-999-9005-001 (UPP Ejemplo A, Titular B) — constancia not yet supplied.
--   * Company 5: the company name, the name the client uses and the constancia differ, and
--     the other holder has a separate unit with the same name. Renaming is deliberately
--     NOT done here: company_name is denormalized into cattle_livestock.upp_origen for
--     216 animals (migration 023), so a rename must be paired with a re-sync, and the
--     correct name is still ambiguous. Flagged for the client.
--   * The exact meaning of "bloqueada" (SENASICA suspension vs voluntary hold).
BEGIN;

-- PRIVACY GUARD: names, tags and registry numbers in this file are FICTITIOUS; the real
-- data was already loaded in production. The file refuses to run unless it is asked to
-- load sample data:  PGOPTIONS='-c agro.allow_sample_data=on' psql ...
DO $guard$
BEGIN
    IF current_setting('agro.allow_sample_data', true) IS DISTINCT FROM 'on' THEN
        RAISE EXCEPTION 'ABORT: this migration only holds sample data (agro.allow_sample_data is not on)';
    END IF;
END $guard$;

-- ---------------------------------------------------------------------------
-- 1. Registry status on production units
-- ---------------------------------------------------------------------------
ALTER TABLE public.production_units
    ADD COLUMN IF NOT EXISTS registry_status character varying(20) NOT NULL DEFAULT 'ACTIVA';

ALTER TABLE public.production_units
    DROP CONSTRAINT IF EXISTS production_units_registry_status_check;

ALTER TABLE public.production_units
    ADD CONSTRAINT production_units_registry_status_check
    CHECK (registry_status IN ('ACTIVA', 'BLOQUEADA', 'SUSPENDIDA', 'BAJA'));

COMMENT ON COLUMN public.production_units.registry_status IS
    'Status before SENASICA. Distinct from is_active: a BLOQUEADA unit still exists and keeps its history, it simply cannot move livestock. is_active = false means the row is retired from our own system.';

-- ---------------------------------------------------------------------------
-- 2. Tenant relocation: UPP Ejemplo D is in Municipio Ejemplo, Tabasco
-- ---------------------------------------------------------------------------
UPDATE public.companys
   SET location = 'Municipio Ejemplo, Tabasco, México',
       notes    = COALESCE(notes, '') ||
                  ' Rancho Ejemplo D, ranchería Ejemplo, Municipio Ejemplo, Tabasco. UPP 27-999-9004-001, Titular B. Corregido en migración 026: la ubicación previa (otro municipio, Chiapas) era incorrecta.'
 WHERE company_name = 'UPP Ejemplo D'
   AND location <> 'Municipio Ejemplo, Tabasco, México';

-- ---------------------------------------------------------------------------
-- 3. Producer: Titular B (titular of UPP Ejemplo D)
-- ---------------------------------------------------------------------------
INSERT INTO public.livestock_producers
    (id_company, full_name, producer_role, contact_email, contact_phone,
     address_street, address_number, address_colony, address_locality,
     address_municipality, address_state, address_postal_code)
SELECT c.id_company,
       'TITULAR EJEMPLO DOS',
       'TITULAR',
       'titular-b@example.test',
       '5500000002',
       'CALLE EJEMPLO', '2', 'COLONIA EJEMPLO', 'LOCALIDAD EJEMPLO',
       'Municipio Ejemplo', 'Tabasco', NULL
  FROM public.companys c
 WHERE c.company_name = 'UPP Ejemplo D'
   AND NOT EXISTS (
        SELECT 1 FROM public.livestock_producers p
         WHERE p.id_company = c.id_company
           AND p.full_name = 'TITULAR EJEMPLO DOS');

SELECT public.sp_upsert_producer_pii(p.id, 'XEXX010101HNEXXXA5', NULL)
  FROM public.livestock_producers p
 WHERE p.full_name = 'TITULAR EJEMPLO DOS'
   AND p.curp_hash IS NULL;

-- ---------------------------------------------------------------------------
-- 4. Production unit 27-999-9004-001 (Rancho Ejemplo D)
-- ---------------------------------------------------------------------------
-- Surface grid transcribed verbatim: the constancia declares 60.00 ha Parcial with
-- every concept cell at 0.00, the same internal inconsistency already seen in UPP Ejemplo B.
INSERT INTO public.production_units
    (id_company, producer_id, upp_code, ranch_name, state_name, municipality_name,
     locality_name, tenure_type, access_directions, total_surface_ha, is_partial_surface,
     surface_matrix, fire_brand_patent, uma_registry, registration_date, last_update_at,
     registry_status)
SELECT c.id_company,
       p.id,
       '27-999-9004-001',
       'RANCHO EJEMPLO D',
       'Tabasco',
       'Municipio Ejemplo',
       'LOCALIDAD EJEMPLO',
       'RENTADA',
       'CAMINO EJEMPLO KM 3',
       60.00,
       true,
       '{"schema_version": 1,
         "riego":    {"estabulado": 0, "agostadero": 0, "agricola": 0,
                      "forestal_maderable": 0, "praderas": 0, "cultivos_forrajeros": 0},
         "temporal": {"estabulado": 0, "agostadero": 0, "agricola": 0,
                      "forestal_maderable": 0, "praderas": 0, "cultivos_forrajeros": 0},
         "source_note": "Constancia F-000006 declares 60.00 ha Parcial (Temporal) with all concept cells at 0.00. Transcribed as printed."}'::jsonb,
       '000',
       '000',
       DATE '2019-07-08',
       TIMESTAMP '2026-06-22 14:06:24',
       'ACTIVA'
  FROM public.companys c
  LEFT JOIN public.livestock_producers p
         ON p.id_company = c.id_company AND p.producer_role = 'TITULAR'
 WHERE c.company_name = 'UPP Ejemplo D'
   AND NOT EXISTS (
        SELECT 1 FROM public.production_units pu WHERE pu.upp_code = '27-999-9004-001');

-- ---------------------------------------------------------------------------
-- 5. Certificate F-000006
-- ---------------------------------------------------------------------------
INSERT INTO public.compliance_certificates
    (id_company, production_unit_id, certificate_type, folio, issued_at,
     issuing_window, issuing_officer)
SELECT pu.id_company, pu.id, 'PGN_UPP_UPDATE', 'F-000006', DATE '2026-06-22',
       'VENTANILLA AUTORIZADA SINIIGA TABASCO', 'FUNCIONARIO EJEMPLO'
  FROM public.production_units pu
 WHERE pu.upp_code = '27-999-9004-001'
   AND NOT EXISTS (
        SELECT 1 FROM public.compliance_certificates cc
         WHERE cc.production_unit_id = pu.id AND cc.folio = 'F-000006');

-- ---------------------------------------------------------------------------
-- 6. Declared census
-- ---------------------------------------------------------------------------
-- NOTE: the constancia declares 102 bovines while the system holds 54 buffalo for this
-- tenant. Buffalo may not be counted as BOVINO on the form, or the census predates the
-- current inventory. Recorded as declared; no reconciliation attempted.
INSERT INTO public.livestock_census_snapshots
    (id_company, production_unit_id, certificate_id, snapshot_date, source,
     species_counts, total_head, breed_note, notes)
SELECT pu.id_company,
       pu.id,
       cc.id,
       DATE '2026-06-22',
       'PGN_CERTIFICATE',
       '{"BOVINO": {"vientres": 52, "crias": 18, "sementales": 1, "vaquillas": 6,
                    "novillos": 8, "engorda": 0, "otras": 17, "total": 102},
         "EQUIDO": {"caballos": 9, "burros": 0, "mulas_machos": 0, "yeguas": 0,
                    "sementales": 0, "otros": 0, "total": 9},
         "OVINO": {"total": 0}, "CAPRINO": {"total": 0}, "PORCINO": {"total": 0},
         "AVES": {"total": 0}, "CONEJOS": {"total": 0}, "COLMENAS": {"total": 0}}'::jsonb,
       111,
       'Cruza Europeo/Cebú (bovino) · Criollo (equino)',
       'total_head = 102 bovinos + 9 equinos. Finalidad zootécnica declarada: carne (bovinos), trabajo (équidos).'
  FROM public.production_units pu
  JOIN public.compliance_certificates cc
    ON cc.production_unit_id = pu.id AND cc.folio = 'F-000006'
 WHERE pu.upp_code = '27-999-9004-001'
   AND NOT EXISTS (
        SELECT 1 FROM public.livestock_census_snapshots lcs
         WHERE lcs.production_unit_id = pu.id
           AND lcs.snapshot_date = DATE '2026-06-22');

-- ---------------------------------------------------------------------------
-- 7. UPP Ejemplo B is currently blocked
-- ---------------------------------------------------------------------------
UPDATE public.production_units
   SET registry_status = 'BLOQUEADA'
 WHERE upp_code = '07-999-9002-001'
   AND registry_status <> 'BLOQUEADA';

-- ---------------------------------------------------------------------------
-- 8. Link the 54 head of UPP Ejemplo D to their production unit
-- ---------------------------------------------------------------------------
UPDATE public.cattle_livestock cl
   SET production_unit_id = pu.id,
       upp_origen         = c.company_name
  FROM public.production_units pu
  JOIN public.companys c ON c.id_company = pu.id_company
 WHERE pu.upp_code = '27-999-9004-001'
   AND cl.tenant_id = pu.id_company
   AND cl.production_unit_id IS NULL
   AND cl.current_status <> 'VENDIDO';

COMMIT;
