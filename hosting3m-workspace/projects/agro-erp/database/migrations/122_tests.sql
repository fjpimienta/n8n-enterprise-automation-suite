-- 122_tests.sql: LOCAL / throwaway database ONLY (the name must contain "test" or "rehearsal"). One transaction, always rolled back.
-- psql -X -v ON_ERROR_STOP=1 -f 122_tests.sql     (run from this directory: it includes 122_*.sql)
-- Needs 011, 018 and 028, and 122 NOT applied. Synthetic data only. It builds a stand-in for employee_credentials / view_employee_credentials, whose real
-- definition is not in the repository: what production really holds is checked by 122_state_check.sql and by the dry run.
-- EXPECTED NOISE: the N* cases run the migration over a situation it must refuse; psql prints those "ABORT 122" errors. The run ends with the assertions line and exit code 0.
\set ON_ERROR_STOP on
SELECT current_database() ~ '(test|rehearsal)' AS scratch_ok \gset
\if :scratch_ok
\else
\echo 'ABORT: run this only against a throwaway database (name must contain test or rehearsal).'
\quit
\endif
BEGIN;
\set embedded true
CREATE TEMP TABLE results (n serial, id text) ON COMMIT DROP;
CREATE TEMP TABLE snap (k text PRIMARY KEY, v text) ON COMMIT DROP;
CREATE FUNCTION pg_temp.ok(p_id text, p_cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL [%]', p_id; END IF;
    INSERT INTO results (id) VALUES (p_id);
END $$;

-- Fixtures -----------------------------------------------------------------------------------------------------------------
INSERT INTO public.companys (id_company, company_name) VALUES (9221, 'T122 A'), (9222, 'T122 B');
INSERT INTO public.livestock_producers (id, id_company, full_name) VALUES
    ('00000000-0000-4122-8000-000000000001', 9221, 'T122 UNO'), ('00000000-0000-4122-8000-000000000002', 9222, 'T122 DOS');
SELECT public.sp_upsert_producer_pii('00000000-0000-4122-8000-000000000001', 'TEST010101HNEXXXA1', 'TEST010101AAA');
SELECT public.sp_upsert_producer_pii('00000000-0000-4122-8000-000000000002', 'TEST010101HNEXXXA2', NULL);
UPDATE public.livestock_producers SET updated_at = '2020-01-01' WHERE id_company IN (9221, 9222);

CREATE TABLE public.t122_credentials (id serial PRIMARY KEY, id_company integer, nombre text, curp_enc bytea, updated_at timestamptz DEFAULT '2020-01-01');
CREATE FUNCTION public.t122_touch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := clock_timestamp(); RETURN NEW; END $$;
CREATE TRIGGER t122_touch BEFORE UPDATE ON public.t122_credentials FOR EACH ROW EXECUTE FUNCTION public.t122_touch();
INSERT INTO public.t122_credentials (id_company, nombre, curp_enc) VALUES
    (9221, 'x', public.fn_encrypt_pii('TEST010101HNEXXXA3')), (9222, 'y', NULL);
DO $$ BEGIN
    EXECUTE format('CREATE VIEW public.t122_view AS SELECT id, id_company, public.pgp_sym_decrypt(curp_enc, %L) AS curp FROM public.t122_credentials', public.fn_pii_key());
END $$;

INSERT INTO snap SELECT 'key', public.fn_pii_key();
INSERT INTO snap SELECT 'producers', (SELECT string_agg(v::text, '|' ORDER BY id) FROM public.vw_livestock_producers v);
INSERT INTO snap SELECT 'cred', (SELECT string_agg(v::text, '|' ORDER BY id) FROM public.t122_view v);
INSERT INTO snap SELECT 'cipher', (SELECT string_agg(encode(curp_enc, 'hex'), '|' ORDER BY id) FROM public.t122_credentials);
INSERT INTO snap SELECT 'fdef', pg_get_functiondef('public.fn_pii_key()'::regprocedure);
INSERT INTO snap SELECT 'vdef', pg_get_viewdef('public.t122_view'::regclass);
INSERT INTO snap SELECT 'touch', (SELECT string_agg(updated_at::text, '|' ORDER BY id) FROM public.t122_credentials);

-- Situations it must refuse --------------------------------------------------------------------------------------------------
\set ON_ERROR_STOP off
SAVEPOINT n1;
DO $$ BEGIN EXECUTE format('CREATE FUNCTION public.t122_embeds() RETURNS text LANGUAGE sql AS %L', format('SELECT %L::text', public.fn_pii_key())); END $$;
\ir 122_rotate_pii_key.sql
\set n1 :ERROR
ROLLBACK TO n1;
SAVEPOINT n2;
INSERT INTO public.t122_credentials (id_company, curp_enc) VALUES (9221, public.pgp_sym_encrypt('TEST', 'another key, not the current one'));
\ir 122_rotate_pii_key.sql
\set n2 :ERROR
ROLLBACK TO n2;
SAVEPOINT n3;
ALTER TABLE public.t122_credentials ADD COLUMN hidden bytea;
UPDATE public.t122_credentials SET hidden = public.fn_encrypt_pii('TEST');
\ir 122_rotate_pii_key.sql
\set n3 :ERROR
ROLLBACK TO n3;
SAVEPOINT n4;
CREATE ROLE t122_reader;
GRANT USAGE ON SCHEMA public TO t122_reader;
GRANT SELECT ON public.t122_view TO t122_reader;
\ir 122_rotate_pii_key.sql
\set n4 :ERROR
ROLLBACK TO n4;
\set ON_ERROR_STOP on
SELECT pg_temp.ok('N1 refuses a function that embeds the key', :'n1'::boolean);
SELECT pg_temp.ok('N2 refuses a value encrypted with another key', :'n2'::boolean);
SELECT pg_temp.ok('N3 refuses an encrypted column with an unexpected name', :'n3'::boolean);
SELECT pg_temp.ok('N4 refuses when a role without superuser can read decrypted data', :'n4'::boolean);

-- Rotation -------------------------------------------------------------------------------------------------------------------
\ir 122_rotate_pii_key.sql
SELECT pg_temp.ok('A1 the key changed', public.fn_pii_key() <> (SELECT v FROM snap WHERE k = 'key') AND length(public.fn_pii_key()) >= 64);
SELECT pg_temp.ok('A2 producers read the same', (SELECT string_agg(v::text, '|' ORDER BY id) FROM public.vw_livestock_producers v) = (SELECT v FROM snap WHERE k = 'producers'));
SELECT pg_temp.ok('A3 the view that embedded the key reads the same', (SELECT string_agg(v::text, '|' ORDER BY id) FROM public.t122_view v) = (SELECT v FROM snap WHERE k = 'cred'));
SELECT pg_temp.ok('A4 the ciphertext changed', (SELECT string_agg(encode(curp_enc, 'hex'), '|' ORDER BY id) FROM public.t122_credentials) <> (SELECT v FROM snap WHERE k = 'cipher'));
SELECT pg_temp.ok('A5 triggers did not fire', (SELECT string_agg(updated_at::text, '|' ORDER BY id) FROM public.t122_credentials) = (SELECT v FROM snap WHERE k = 'touch')
                                              AND NOT EXISTS (SELECT 1 FROM public.livestock_producers WHERE id_company IN (9221, 9222) AND updated_at <> '2020-01-01'));
SELECT pg_temp.ok('A6 triggers work again', current_setting('session_replication_role') = 'origin');
SELECT pg_temp.ok('A7 no object embeds the old key', NOT EXISTS (SELECT 1 FROM pg_views WHERE strpos(definition, (SELECT v FROM snap WHERE k = 'key')) > 0)
                                              AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE strpos(prosrc, (SELECT v FROM snap WHERE k = 'key')) > 0));
DO $$
BEGIN
    PERFORM public.pgp_sym_decrypt(curp_enc, (SELECT v FROM snap WHERE k = 'key')) FROM public.livestock_producers WHERE id_company = 9221;
    RAISE EXCEPTION 'FAIL [A8 the old key still decrypts]';
EXCEPTION WHEN external_routine_invocation_exception THEN
    INSERT INTO results (id) VALUES ('A8 the old key no longer decrypts');
END $$;
SELECT public.sp_upsert_producer_pii('00000000-0000-4122-8000-000000000002', 'TEST010101HNEXXXA9', 'TEST010101BBB');
SELECT pg_temp.ok('A9 new values are written and read', (SELECT curp = 'TEST010101HNEXXXA9' AND rfc = 'TEST010101BBB' FROM public.vw_livestock_producers WHERE id_company = 9222));
SELECT pg_temp.ok('A10 one active key, two versions', (SELECT count(*) = 2 AND count(*) FILTER (WHERE is_active) = 1 FROM agro_private.pii_keys));
CREATE ROLE t122_reader;
SELECT pg_temp.ok('A11 a plain role cannot reach the key', NOT has_function_privilege('t122_reader', 'public.fn_pii_key()', 'EXECUTE')
                                              AND NOT has_schema_privilege('t122_reader', 'agro_private', 'USAGE') AND NOT has_table_privilege('t122_reader', 'agro_private.pii_keys', 'SELECT'));
SAVEPOINT s;
UPDATE agro_private.pii_keys SET is_active = false;
DO $$
BEGIN
    PERFORM public.fn_encrypt_pii('TEST');
    RAISE EXCEPTION 'FAIL [A12 it encrypted without a key]';
EXCEPTION WHEN no_data_found THEN NULL;
END $$;
ROLLBACK TO s;
INSERT INTO results (id) VALUES ('A12 without an active key it fails instead of losing the value');
\set expect applied
\ir 122_state_check.sql

-- Rollback and re-apply ------------------------------------------------------------------------------------------------------
\ir 122_rollback.sql
SELECT pg_temp.ok('R1 fn_pii_key is the previous text', pg_get_functiondef('public.fn_pii_key()'::regprocedure) = (SELECT v FROM snap WHERE k = 'fdef'));
SELECT pg_temp.ok('R2 the view is the previous text', pg_get_viewdef('public.t122_view'::regclass) = (SELECT v FROM snap WHERE k = 'vdef'));
SELECT pg_temp.ok('R3 values written after 122 survive', (SELECT curp = 'TEST010101HNEXXXA9' FROM public.vw_livestock_producers WHERE id_company = 9222));
SELECT pg_temp.ok('R4 PUBLIC has EXECUTE again', has_function_privilege('public', 'public.fn_pii_key()', 'EXECUTE'));
\set expect rolled_back
\ir 122_state_check.sql
\ir 122_rotate_pii_key.sql
SELECT pg_temp.ok('P1 re-apply creates version 3', (SELECT key_version = 3 FROM agro_private.pii_keys WHERE is_active));
SELECT pg_temp.ok('P2 it still reads the same', (SELECT string_agg(v::text, '|' ORDER BY id) FROM public.t122_view v) = (SELECT v FROM snap WHERE k = 'cred'));
\ir 122_rollback.sql
SELECT pg_temp.ok('P3 second rollback', public.fn_pii_key() = (SELECT v FROM snap WHERE k = 'key'));
SELECT count(*) || ' assertions passed' AS "122 TESTS" FROM results;
ROLLBACK;
