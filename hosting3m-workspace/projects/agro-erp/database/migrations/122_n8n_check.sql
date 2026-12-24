-- 122_n8n_check.sql: READ-ONLY. Looks for the current key inside the n8n workflows, which live in another database of the same server.
-- Reads the key into a psql variable (never printed), connects to the n8n database and prints only counts and workflow names.
-- psql -X -q -v ON_ERROR_STOP=1 -v n8n_db=<n8n database> -d <app database> -f 122_n8n_check.sql
-- Run it BEFORE applying 122: afterwards fn_pii_key() returns the new key.
\set ON_ERROR_STOP on
SELECT public.fn_pii_key() AS k \gset
\connect :n8n_db
SET log_statement = 'none';
SET log_min_duration_statement = -1;
SET log_min_error_statement = 'panic';
BEGIN READ ONLY;
\echo === WORKFLOWS READ (0 would mean this is not the n8n database)
SELECT count(*) AS workflows FROM public.workflow_entity;
\echo === WORKFLOWS THAT EMBED THE KEY (must be empty)
SELECT w.id, w.name, w.active FROM public.workflow_entity w WHERE strpos(to_jsonb(w)::text, :'k') > 0 ORDER BY w.name;
\echo === SAVED VERSIONS THAT EMBED THE KEY (must be 0; n8n 2.x runs the published version from here)
SELECT count(*) AS versions FROM public.workflow_history h WHERE strpos(to_jsonb(h)::text, :'k') > 0;
\echo === WORKFLOWS THAT MENTION THE ENCRYPTED DATA (information)
SELECT w.id, w.name, w.active FROM public.workflow_entity w
 WHERE to_jsonb(w)::text ~ '(pgp_sym_|employee_credentials|curp_enc|nss_enc|fn_pii_key|fn_encrypt_pii|livestock_producers_pii)' ORDER BY w.name;
ROLLBACK;
