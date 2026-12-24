-- Migration 054: Lote de Ejemplo Dos (asignación retroactiva), Ejemplo Tres, borregos, y alta
-- de un becerro sin arete de Ejemplo Uno.
--
-- PRECONDICIÓN: requiere que las migraciones 050-052 (esquema de lotes) ya estén
-- aplicadas, y que 053_company6_new_animals.sql (salida de upsert_company6_lot.py) ya haya
-- corrido — este archivo asume que los 3 lotes de UPP Ejemplo D y el registro corregido de
-- 0799000055 ya existen.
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
-- 1. lot_id retroactivo para los 24 animales de Ejemplo Dos ya cargados (migración 036,
--    entonces sin concepto de lote, asignados directo a production_unit_id). Estos 24 ya
--    tienen categoría y palpación correctas — este UPDATE solo agrega la ubicación fina.
-- ---------------------------------------------------------------------------
UPDATE public.cattle_livestock cl
   SET lot_id = lot.id
  FROM public.production_unit_lots lot
  JOIN public.production_units pu ON pu.id = lot.production_unit_id
 WHERE pu.id_company = 6 AND upper(lot.lot_name) = 'EJEMPLO DOS'
   AND cl.rfid_siniiga IN (
     '2799000144','0799000074','2799000149','0799000059','2799000163',
     '0799000021','0799000078','0799000083','2799000164','0799000085',
     '0799000060','0799000079','2799000150','0799000072','2799000167',
     '0799000084','2799000166','0799000067','0799000081','2799000153',
     '2799000155','2799000154','2799000148','2799000145')
   AND cl.lot_id IS NULL;  -- nunca pisa una asignación previa si ya existiera

-- ---------------------------------------------------------------------------
-- 2. Ejemplo Tres: 16 novillonas nuevas, sin dato de palpación ni linaje en el documento.
-- ---------------------------------------------------------------------------
INSERT INTO public.cattle_livestock
    (tenant_id, rfid_siniiga, category, business_model, current_status, species,
     current_weight_kg, brand_id, production_unit_id, lot_id, metadata)
SELECT 6, v.rfid, 'NOVILLONA', 'CRIA', 'ACTIVO', 'BOVINO', 0,
       (SELECT id FROM public.brand_registrations WHERE upper(brand_code) = 'R'),
       (SELECT id FROM public.production_units WHERE id_company = 6 AND is_active = true LIMIT 1),
       (SELECT l.id FROM public.production_unit_lots l
          JOIN public.production_units pu ON pu.id = l.production_unit_id
         WHERE pu.id_company = 6 AND upper(l.lot_name) = 'EJEMPLO TRES' LIMIT 1),
       jsonb_build_object('edad_declarada', '01 año', 'raza', 'Bill Master', 'peso_no_registrado', true)
  FROM (VALUES
        ('0799000107'),('0799000096'),('0799000100'),('0799000104'),('0799000103'),
        ('0799000094'),('0799000102'),('0799000106'),('0799000108'),
        ('0799000090'),('0799000091'),('0799000089'),
        ('2799000160'),('2799000161'),('2799000162'),('2799000165')
       ) AS v(rfid)
 WHERE NOT EXISTS (SELECT 1 FROM public.cattle_livestock cl WHERE cl.rfid_siniiga = v.rfid);

-- ---------------------------------------------------------------------------
-- 3. Borregos de Ejemplo Dos: 23 cabezas, sin arete individual.
-- Numeración global (row_number sobre todo el conjunto) para garantizar placeholders
-- únicos — un primer borrador de esta migración reutilizaba 1..N dentro de cada grupo,
-- lo que habría producido 'S/N-BORREGO-1' repetido tres veces. Corregido antes de aplicar.
-- ASUNCIÓN marcada explícitamente: "borregos chicos" se interpreta como BORREGO (macho);
-- si en realidad es un grupo mixto, corregir después — no se puede saber del documento.
-- ---------------------------------------------------------------------------
INSERT INTO public.cattle_livestock
    (tenant_id, rfid_siniiga, category, business_model, current_status, species,
     current_weight_kg, brand_id, production_unit_id, lot_id, metadata)
SELECT 6, 'S/N-BORREGO-' || row_number() OVER (), v.categoria, 'CRIA', 'ACTIVO', 'BORREGO', v.peso,
       (SELECT id FROM public.brand_registrations WHERE upper(brand_code) = 'R'),
       (SELECT id FROM public.production_units WHERE id_company = 6 AND is_active = true LIMIT 1),
       (SELECT l.id FROM public.production_unit_lots l
          JOIN public.production_units pu ON pu.id = l.production_unit_id
         WHERE pu.id_company = 6 AND upper(l.lot_name) = 'EJEMPLO DOS' LIMIT 1),
       jsonb_build_object('edad_declarada', v.edad, 'grupo', v.grupo)
  FROM (
        SELECT 'BORREGO' AS categoria, 60 AS peso, '01 año y medio' AS edad, 'Semental' AS grupo
        UNION ALL SELECT 'BORREGA', 30, '01 año', 'Borrega criandera' FROM generate_series(1,11)
        UNION ALL SELECT 'BORREGA', 14, '02 meses', 'Borrega nueva' FROM generate_series(1,6)
        UNION ALL SELECT 'BORREGO', 12, '02 meses', 'Borrego chico' FROM generate_series(1,5)
       ) AS v;

-- ---------------------------------------------------------------------------
-- 4. Becerro Bill Master sin arete (Ejemplo Uno) — alta nueva, sin madre identificada.
-- ---------------------------------------------------------------------------
INSERT INTO public.cattle_livestock
    (tenant_id, rfid_siniiga, category, business_model, current_status, species,
     current_weight_kg, brand_id, production_unit_id, lot_id, metadata)
SELECT 6, 'S/N-BECERRO-UNO-1', 'BECERRO', 'CRIA', 'ACTIVO', 'BOVINO', 152,
       (SELECT id FROM public.brand_registrations WHERE upper(brand_code) = 'R'),
       (SELECT id FROM public.production_units WHERE id_company = 6 AND is_active = true LIMIT 1),
       (SELECT l.id FROM public.production_unit_lots l
          JOIN public.production_units pu ON pu.id = l.production_unit_id
         WHERE pu.id_company = 6 AND upper(l.lot_name) = 'EJEMPLO UNO' LIMIT 1),
       jsonb_build_object('raza', 'Bill Master', 'madre_no_identificada', true)
 WHERE NOT EXISTS (
        SELECT 1 FROM public.cattle_livestock
         WHERE rfid_siniiga = 'S/N-BECERRO-UNO-1');

COMMIT;
