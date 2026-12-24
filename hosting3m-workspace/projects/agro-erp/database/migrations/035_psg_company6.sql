-- Migration 035: PSG license for Titular B (Tabasco, "Predio de Repasto").
--
-- SOURCE: SEDAFOP credential supplied 2026-08-05, distinct from Titular B's earlier "Productor"
-- credential (already loaded, state registry P01-27-999-00001). This one is labeled
-- "PREDIO DE REPASTO" with a different state registry (P14-27-999-00002) and the PSG
-- code printed on the back: 27-999-9003-P01.
--
-- issued_at deliberately NULL: the credential shows two dates ("Registro: 999 L-H000
-- REVERSO 2015" and "Fecha de expedición: 04.02.2020") and the client explicitly asked to
-- leave it unset for now rather than guess which one is the license's actual issue date.
-- fn_psg_validity_status() already handles a NULL issued_at by returning 'UNKNOWN'
-- (see migration 014) — this is the intended, correct state for genuinely unconfirmed data,
-- not a workaround.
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

INSERT INTO public.psg_licenses
    (id_company, producer_id, psg_code, state_name, municipality_name,
     issuing_window, issued_at, notes)
SELECT c.id_company, p.id, '27-999-9003-P01', 'Tabasco', 'Municipio Ejemplo',
       'SEDAFOP - Predio de Repasto', NULL,
       'Credencial "Predio de Repasto" (distinta de la credencial "Productor" ya cargada). '
       || 'Registro estatal P14-27-999-00002. Fecha de emisión pendiente de confirmar: '
       || 'la credencial trae "2015" (año de registro) y "04.02.2020" (fecha de expedición '
       || 'de la tarjeta) sin que quede claro cuál corresponde a la vigencia real del PSG.'
  FROM public.companys c
  LEFT JOIN public.livestock_producers p
         ON p.id_company = c.id_company AND p.producer_role = 'TITULAR'
 WHERE c.company_name = 'UPP Ejemplo D'
   AND NOT EXISTS (
        SELECT 1 FROM public.psg_licenses pl
         WHERE pl.id_company = c.id_company AND pl.psg_code = '27-999-9003-P01');

COMMIT;
