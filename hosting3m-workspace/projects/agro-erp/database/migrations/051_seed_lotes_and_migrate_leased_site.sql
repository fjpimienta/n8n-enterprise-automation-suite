-- Migration 040: Seed UPP Ejemplo D's three lotes, migrate Ejemplo Uno out of leased_land_sites.
--
-- Confirmed by client (2026-08-25): UPP Ejemplo D (Ranchería Ejemplo, Municipio Ejemplo, Tabasco) has three
-- physically distinct parcels — "Ejemplo Uno" (rentada, Arrendador
-- Ejemplo — already loaded via migration 031 as a leased_land_sites row, now that its
-- UPP is confirmed it belongs as a lot instead), "Ejemplo Dos" (propio), "Ejemplo Tres"
-- (propio). All three in Ranchería Ejemplo, Municipio Ejemplo, Tabasco.
--
-- leased_land_sites.'Rancho Ejemplo Uno' is marked is_active = false rather than deleted —
-- same never-delete discipline used for cattle_tenants (migration 010). Its animals
-- (loaded in migration 033, corrected in migration 036) move from leased_site_id to
-- production_unit_id (Ranchería Ejemplo) + lot_id (Ejemplo Uno), matching how every other
-- UPP Ejemplo D animal is already stored.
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
-- 1. Seed the three lots
-- ---------------------------------------------------------------------------
INSERT INTO public.production_unit_lots
    (id_company, production_unit_id, lot_name, tenure_type, lessor_name, location_notes)
SELECT 6, pu.id, v.lot_name, v.tenure_type, v.lessor_name, 'Ranchería Ejemplo, Municipio Ejemplo, Tabasco'
  FROM public.production_units pu
  CROSS JOIN (VALUES
        ('Ejemplo Uno', 'RENTADA', 'Arrendador Ejemplo'),
        ('Ejemplo Dos',  'PROPIO',  NULL),
        ('Ejemplo Tres', 'PROPIO',  NULL)
       ) AS v(lot_name, tenure_type, lessor_name)
 WHERE pu.id_company = 6 AND pu.is_active = true
   AND NOT EXISTS (
        SELECT 1 FROM public.production_unit_lots l
         WHERE l.production_unit_id = pu.id AND upper(l.lot_name) = upper(v.lot_name));

-- ---------------------------------------------------------------------------
-- 2. Migrate Ejemplo Uno's animals: leased_site_id -> production_unit_id + lot_id
-- ---------------------------------------------------------------------------
UPDATE public.cattle_livestock cl
   SET production_unit_id = pu.id,
       lot_id = lot.id,
       leased_site_id = NULL
  FROM public.leased_land_sites ls
  JOIN public.production_units pu ON pu.id_company = 6 AND pu.is_active = true
  JOIN public.production_unit_lots lot
       ON lot.production_unit_id = pu.id AND upper(lot.lot_name) = 'EJEMPLO UNO'
 WHERE cl.leased_site_id = ls.id
   AND upper(ls.site_name) = 'RANCHO EJEMPLO UNO';

-- ---------------------------------------------------------------------------
-- 3. Deprecate the old leased_land_sites row (never delete)
-- ---------------------------------------------------------------------------
UPDATE public.leased_land_sites
   SET is_active = false,
       notes = COALESCE(notes || ' | ', '')
            || 'SUPERADO por migración 040 (2026-08-25): reclasificado como lote '
            || '"Ejemplo Uno" de UPP Ejemplo D (production_unit_lots), ya que su UPP quedó '
            || 'confirmada. Fila conservada solo para auditoría histórica.'
 WHERE upper(site_name) = 'RANCHO EJEMPLO UNO' AND id_company = 6;

COMMIT;
