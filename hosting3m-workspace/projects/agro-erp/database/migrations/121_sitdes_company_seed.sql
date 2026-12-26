-- 121_sitdes_company_seed.sql — creates the SITDES client company, the ADMIN membership of the suite owner and the
-- generic SITDES catalogs (products, downtime categories and causes). Run AFTER 121_sitdes_production.sql.
--
-- Idempotent: the company is found by metadata.tenant_key = 'sitdes'. Aborts if a company with the same name exists
-- WITHOUT that key (never takes over another company). The membership is created or reactivated as ADMIN and
-- recorded in access_audit_log (same table as sp_access_*). The client's users (direction = OWNER, plant manager =
-- EDITOR) are added afterwards from the app with sp_access_add_user, never here.
--
-- Nothing client-specific is hardcoded: the legal name and the ADMIN account are psql variables.
--   psql -X -v ON_ERROR_STOP=1 -v company_name='<legal name>' -v admin_email='<suite ADMIN account>' \
--        -f 121_sitdes_company_seed.sql                                   -> dry run (writes nothing)
--   ... -v apply=true -f 121_sitdes_company_seed.sql                       -> commit
-- Optional: -v qa=true creates a TEST company instead (metadata.qa_tenant = true, tenant_key 'sitdes-qa'); use it to
-- rehearse the import and the gateway without touching the real one.

\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
\if :{?qa}
\else
\set qa false
\endif
\if :{?company_name}
\else
\echo 'ABORT: pass -v company_name=...'
\quit
\endif
\if :{?admin_email}
\else
\echo 'ABORT: pass -v admin_email=...'
\quit
\endif

SET client_min_messages = notice;
BEGIN;
SELECT set_config('t121.apply', :'apply', true) AS apply,
       set_config('t121.qa', :'qa', true) AS qa,
       set_config('t121.name', :'company_name', true) IS NOT NULL AS has_name,
       set_config('t121.email', lower(btrim(:'admin_email')), true) IS NOT NULL AS has_email;

DO $$
DECLARE
    v_apply    boolean := current_setting('t121.apply')::boolean;
    v_qa       boolean := current_setting('t121.qa')::boolean;
    v_key      text := CASE WHEN current_setting('t121.qa')::boolean THEN 'sitdes-qa' ELSE 'sitdes' END;
    v_name     text := btrim(current_setting('t121.name'));
    v_email    text := current_setting('t121.email');
    v_company  integer;
    v_member   record;
    v_seed     jsonb;
BEGIN
    IF to_regprocedure('public.fn_sitdes_seed_catalogs(integer,text)') IS NULL THEN
        RAISE EXCEPTION 'ABORT: 121_sitdes_production.sql is not applied here.';
    END IF;
    IF v_name = '' OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RAISE EXCEPTION 'ABORT: company_name empty or admin_email invalid.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM users WHERE lower(email) = v_email AND is_active IS NOT FALSE) THEN
        RAISE EXCEPTION 'ABORT: user % does not exist or is inactive.', v_email;
    END IF;
    IF EXISTS (SELECT 1 FROM companys WHERE lower(btrim(company_name)) = lower(v_name)
                AND coalesce(metadata->>'tenant_key', '') <> v_key) THEN
        RAISE EXCEPTION 'ABORT: a company named "%" exists without metadata.tenant_key = %. Not touching it.', v_name, v_key;
    END IF;
    IF (SELECT count(*) FROM companys WHERE metadata->>'tenant_key' = v_key) > 1 THEN
        RAISE EXCEPTION 'ABORT: more than one company has tenant_key %. Review them first.', v_key;
    END IF;

    SELECT id_company INTO v_company FROM companys WHERE metadata->>'tenant_key' = v_key;

    IF v_company IS NULL THEN
        IF NOT v_apply THEN
            RAISE NOTICE 'DRY RUN: would create company "%" (tenant_key %, industry "Trituración"), an ADMIN membership for % and the SITDES catalogs.',
                v_name, v_key, v_email;
            RETURN;
        END IF;
        INSERT INTO companys (company_name, industry, relation_type, is_active, notes, metadata)
        VALUES (v_name, 'Trituración', CASE WHEN v_qa THEN 'Pruebas' ELSE 'Cliente' END, true,
                CASE WHEN v_qa THEN 'Empresa de PRUEBAS del módulo SITDES. Todo lo que cuelga de ella es dato de prueba.'
                     ELSE 'Cliente SITDES (trituración de grava y arena).' END,
                jsonb_build_object('tenant_key', v_key, 'domain', 'SITDES', 'qa_tenant', v_qa,
                                   'created_by_script', '121_sitdes_company_seed.sql'))
        RETURNING id_company INTO v_company;
        RAISE NOTICE 'Created company "%" (id_company %).', v_name, v_company;
    ELSE
        RAISE NOTICE 'Company already exists: id_company %.', v_company;
    END IF;

    IF NOT v_apply THEN
        RAISE NOTICE 'DRY RUN: would make sure % is an active ADMIN of company % and seed the SITDES catalogs.', v_email, v_company;
        RETURN;
    END IF;

    SELECT role, is_active INTO v_member FROM user_companies WHERE lower(email) = v_email AND id_company = v_company;
    IF NOT FOUND OR upper(v_member.role) <> 'ADMIN' OR NOT v_member.is_active THEN
        INSERT INTO user_companies (email, id_company, role, is_active)
        VALUES (v_email, v_company, 'ADMIN', true)
        ON CONFLICT (email, id_company) DO UPDATE SET role = 'ADMIN', is_active = true;
        INSERT INTO access_audit_log (id_company, actor_email, is_platform_admin, target_email, action, old_value, new_value)
        VALUES (v_company, v_email, true, v_email,
                CASE WHEN v_member IS NULL THEN 'USER_ADDED'
                     WHEN NOT v_member.is_active THEN 'USER_REACTIVATED'
                     ELSE 'ROLE_CHANGED' END,
                CASE WHEN v_member IS NULL THEN NULL
                     ELSE jsonb_build_object('role', v_member.role, 'is_active', v_member.is_active) END,
                jsonb_build_object('role', 'ADMIN', 'is_active', true, 'source', '121_sitdes_company_seed.sql'));
        RAISE NOTICE 'Membership of % in company % set to ADMIN (active).', v_email, v_company;
    ELSE
        RAISE NOTICE 'Membership already ADMIN and active.';
    END IF;

    v_seed := public.fn_sitdes_seed_catalogs(v_company, 'seed:121');
    RAISE NOTICE 'Catalogs added: %', v_seed;
END $$;

SELECT c.id_company, c.company_name, c.industry, c.metadata->>'tenant_key' AS tenant_key,
       c.metadata->>'qa_tenant' AS qa_tenant,
       (SELECT count(*) FROM user_companies uc WHERE uc.id_company = c.id_company AND uc.is_active) AS active_members,
       (SELECT count(*) FROM sitdes_products p WHERE p.id_company = c.id_company AND p.is_active) AS products,
       (SELECT count(*) FROM sitdes_downtime_categories d WHERE d.id_company = c.id_company AND d.is_active) AS downtime_categories,
       (SELECT count(*) FROM sitdes_downtime_causes d WHERE d.id_company = c.id_company AND d.is_active) AS downtime_causes
  FROM companys c
 WHERE c.metadata->>'tenant_key' IN ('sitdes', 'sitdes-qa');

\if :apply
COMMIT;
\echo '*** SITDES company seed COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: nothing written ***'
\endif
