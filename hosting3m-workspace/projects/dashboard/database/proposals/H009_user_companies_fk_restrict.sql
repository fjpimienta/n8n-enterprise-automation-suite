-- H009_user_companies_fk_restrict.sql  (PROPOSAL, BATCH 3, item 6: not applied anywhere)
-- Switches the two foreign keys of public.user_companies from ON DELETE CASCADE to ON DELETE RESTRICT, so that deleting a user or a company can never silently remove
-- memberships:   user_companies (email) -> users (email)   and   user_companies (id_company) -> companys (id_company).
-- The change is ONE phase (the table is tiny): inside ONE transaction, ONE ALTER TABLE statement drops both constraints and adds both again with ON DELETE RESTRICT
-- (validated in the same statement). Because it is a single atomic statement there is never an instant without the keys, and never an instant in which a delete can cascade
-- through a half-changed table. ON UPDATE, MATCH, deferrability and the constraint names are read from the catalog and kept as they are; nothing is hard-coded.
-- No row, column or index is touched; no DROP of data, no DELETE, no TRUNCATE (the only deletes are inside the selftest fixture, which always ends in ROLLBACK).
--
-- WHAT CHANGES FOR WRITERS (intended): deleting a user that still has a membership, or a company that still has a membership, is refused with SQLSTATE 23503 and the name
-- of the key (it used to remove the memberships without a word). The application never deletes these rows: memberships are deactivated through the sp_access_* procedures
-- (migration 073) and the gateways soft-delete. A user or a company WITHOUT memberships can still be deleted, exactly as before.
--
-- EXPECTED PRE-STATE (production, read-only checks by the owner; every item is re-checked INSIDE the transaction, fail-closed):
--   user_companies has exactly 2 foreign keys, one column each: (email) -> users(email) and (id_company) -> companys(id_company); both ON DELETE CASCADE, ON UPDATE NO ACTION,
--   MATCH SIMPLE, not deferrable, validated; no orphan row in either direction; no (non internal) trigger on users, companys or user_companies.
--   If BOTH keys are already ON DELETE RESTRICT the script says "already applied" and changes nothing; one of each (mixed) aborts; any other rule aborts.
--
-- Modes (psql variables; at most ONE of the three may be true, otherwise the script aborts)
--   (default)        DRY RUN: checks every precondition and prints the counts and the statement it would run. Takes no table lock and writes nothing.
--   rehearse=true    REHEARSAL: takes the locks and runs the FULL path (backup table, ALTER, verification), then ends in ROLLBACK.
--   apply=true       APPLY: the same path, then COMMIT.
--   selftest=true    SELFTEST (run it AFTER apply; it aborts when the keys are not RESTRICT yet): creates a fictional company, user and membership inside the transaction
--                    (ids and e-mail verified to be absent, fail-closed), proves that deleting the user with a membership fails with 23503 on the user key, that deleting the
--                    company with a membership fails with 23503 on the company key, and that deleting the membership first lets the user and the company be deleted. ALWAYS ends in
--                    ROLLBACK: nothing persists. It takes no explicit table lock (ordinary row locks only) and runs no DDL.
-- Safety
--   * ONE transaction per run, SET LOCAL lock_timeout = '5s' and statement_timeout = '30s': if a table is busy the script gives up instead of waiting.
--   * When it writes (rehearse or apply) it takes, BEFORE any precondition is read: LOCK TABLE public.user_companies IN ACCESS EXCLUSIVE MODE, then
--     LOCK TABLE public.companys, public.users IN SHARE ROW EXCLUSIVE MODE (the order of a normal insert into user_companies: child first, then parents; the levels are the ones
--     ALTER TABLE ... ADD FOREIGN KEY needs anyway). Reads and writes of user_companies, and writes to users and companys, wait for a moment; plain reads of users and companys continue.
--   * Backup of the definitions: on the first rehearse or apply the table public.h009_user_companies_fk_backup is created inside the transaction (so it exists after COMMIT and
--     not after a rehearsal) with pg_get_constraintdef and the flags of both keys. It holds no row of user_companies, users or companys (no personal data). If it already exists
--     (a second apply after a rollback) it must match the keys found now, otherwise the script aborts. H009_rollback.sql restores the CASCADE rule from it.
--   * Fingerprint: an aggregate md5 over every row of user_companies, users and companys (and their row counts) is taken after the lock and compared before the end of the
--     transaction: no row may change.
--   * Idempotent: a second apply says "already applied" and changes nothing.
--   * CLOCK RULE: do not apply within a minute of :00, :15, :30 or :45 (the scheduled pre-reservation cleaner runs then), nor within a minute of any minute that is a multiple
--     of 5 (the order runner). The locks are held for milliseconds on a table of about thirty rows.
-- Rollback: H009_rollback.sql (recreates ON DELETE CASCADE from the backup table, same atomic form; fails when the backup does not exist).
-- State: H009_state_check.sql. Procedure: H009_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true | -v selftest=true] -f H009_user_companies_fk_restrict.sql
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
\if :{?rehearse}
\else
\set rehearse false
\endif
\if :{?selftest}
\else
\set selftest false
\endif
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h009.apply', :'apply', true) AS apply, set_config('h009.rehearse', :'rehearse', true) AS rehearse,
       set_config('h009.selftest', :'selftest', true) AS selftest, set_config('h009.noop', '', true) AS noop \gset h009_cfg_

-- aggregate fingerprint of every row of the three tables (data is never touched by this script)
CREATE OR REPLACE FUNCTION pg_temp.h009_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text; b text; c text;
BEGIN
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) || ':' || count(*) INTO a FROM public.user_companies x;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) || ':' || count(*) INTO b FROM public.users x;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) || ':' || count(*) INTO c FROM public.companys x;
    RETURN md5(a || '|' || b || '|' || c);
END $f$;

-- the foreign keys of user_companies as the catalog has them (no name is hard-coded)
CREATE OR REPLACE FUNCTION pg_temp.h009_fks() RETURNS TABLE (
    fk_role text, conname name, def text, deltype "char", updtype "char", matchtype "char",
    is_deferrable boolean, is_deferred boolean, validated boolean, ncols integer, child_col name, parent_tbl text, parent_col name)
LANGUAGE sql AS $f$
    SELECT CASE WHEN c.confrelid = 'public.users'::regclass AND ca.attname = 'email' AND pa.attname = 'email' THEN 'user'
                WHEN c.confrelid = 'public.companys'::regclass AND ca.attname = 'id_company' AND pa.attname = 'id_company' THEN 'company'
                ELSE 'other' END,
           c.conname, pg_get_constraintdef(c.oid), c.confdeltype, c.confupdtype, c.confmatchtype, c.condeferrable, c.condeferred, c.convalidated,
           cardinality(c.conkey), ca.attname, format('%I.%I', pn.nspname, pc.relname), pa.attname
      FROM pg_constraint c
      JOIN pg_class pc ON pc.oid = c.confrelid
      JOIN pg_namespace pn ON pn.oid = pc.relnamespace
      LEFT JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = c.conkey[1]
      LEFT JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
     WHERE c.conrelid = 'public.user_companies'::regclass AND c.contype = 'f'
$f$;

DO $$
DECLARE
    v_apply     boolean := current_setting('h009.apply')::boolean;
    v_rehearse  boolean := current_setting('h009.rehearse')::boolean;
    v_selftest  boolean := current_setting('h009.selftest')::boolean;
    v_write     boolean;
    n           bigint;
    n_c         bigint;
    n_r         bigint;
    v_orphan_u  bigint;
    v_orphan_c  bigint;
    v_rows      bigint;
    fp0         text;
    fp1         text;
    v_names0    text[];
    v_defs0     text[];
    v_names1    text[];
    v_defs1     text[];
    v_exp       text[];
    v_sql       text;
    v_bk        bigint;
    v_user_fk   name;
    v_comp_fk   name;
    -- selftest
    v_cid       constant integer := 989901;
    v_email     constant text := 'h009-selftest@example.test';
    v_sqlstate  text;
    v_cname     text;
    v_seq_n     bigint;
    v_seq0      numeric;
    v_seq1      numeric;
    v_rc        bigint;
BEGIN
    IF (v_apply::int + v_rehearse::int + v_selftest::int) > 1 THEN
        RAISE EXCEPTION 'ABORT: apply, rehearse and selftest are mutually exclusive (at most one may be true). Nothing was changed.';
    END IF;
    v_write := v_apply OR v_rehearse;

    IF to_regclass('public.user_companies') IS NULL OR to_regclass('public.users') IS NULL OR to_regclass('public.companys') IS NULL THEN
        RAISE EXCEPTION 'ABORT: users, companys or user_companies does not exist. Nothing was changed.';
    END IF;

    -- when it writes, the locks come FIRST (child first, then the parents), then every precondition is read
    IF v_write THEN
        LOCK TABLE public.user_companies IN ACCESS EXCLUSIVE MODE;
        LOCK TABLE public.companys, public.users IN SHARE ROW EXCLUSIVE MODE;
    END IF;

    -- no (non internal) trigger on any of the three tables
    SELECT count(*) INTO n FROM pg_trigger
     WHERE tgrelid = ANY (ARRAY['public.user_companies', 'public.users', 'public.companys']::regclass[]) AND NOT tgisinternal;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % trigger(s) on users, companys or user_companies. Review them first. Nothing was changed.', n; END IF;

    -- exactly two foreign keys, one of each role, one column each
    SELECT count(*) INTO n FROM pg_temp.h009_fks();
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: user_companies must have exactly 2 foreign keys (found %). Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM pg_temp.h009_fks() WHERE ncols = 1 AND ((fk_role = 'user') OR (fk_role = 'company'));
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: the two foreign keys must be (email) -> users(email) and (id_company) -> companys(id_company), one column each (matching: % of 2). Nothing was changed.', n; END IF;
    SELECT count(DISTINCT fk_role) INTO n FROM pg_temp.h009_fks();
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: both roles (user and company) must have exactly one foreign key each. Nothing was changed.'; END IF;

    -- shape: ON UPDATE NO ACTION, MATCH SIMPLE, not deferrable, validated
    SELECT count(*) INTO n FROM pg_temp.h009_fks()
     WHERE updtype <> 'a' OR matchtype <> 's' OR is_deferrable OR is_deferred OR NOT validated;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % foreign key(s) are not ON UPDATE NO ACTION, MATCH SIMPLE, not deferrable and validated. Review them. Nothing was changed.', n; END IF;

    -- delete rule: both c (to change), both r (already applied); anything else aborts
    SELECT count(*) FILTER (WHERE deltype = 'c'), count(*) FILTER (WHERE deltype = 'r') INTO n_c, n_r FROM pg_temp.h009_fks();
    IF n_c + n_r <> 2 THEN RAISE EXCEPTION 'ABORT: a foreign key has a delete rule other than CASCADE or RESTRICT. Review it. Nothing was changed.'; END IF;
    IF n_c = 1 AND n_r = 1 THEN RAISE EXCEPTION 'ABORT: mixed state (one key is CASCADE and the other RESTRICT). Review it by hand. Nothing was changed.'; END IF;

    SELECT conname INTO v_user_fk FROM pg_temp.h009_fks() WHERE fk_role = 'user';
    SELECT conname INTO v_comp_fk FROM pg_temp.h009_fks() WHERE fk_role = 'company';

    -- orphans (aggregates only)
    SELECT count(*) INTO v_orphan_u FROM public.user_companies uc WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.email = uc.email);
    SELECT count(*) INTO v_orphan_c FROM public.user_companies uc WHERE NOT EXISTS (SELECT 1 FROM public.companys c WHERE c.id_company = uc.id_company);
    SELECT count(*) INTO v_rows FROM public.user_companies;
    RAISE NOTICE 'H009 counts: user_companies rows = %, rows without a user = %, rows without a company = % (informational); keys: % and % (CASCADE: %, RESTRICT: %).',
        v_rows, v_orphan_u, v_orphan_c, v_user_fk, v_comp_fk, n_c, n_r;
    IF v_orphan_u <> 0 OR v_orphan_c <> 0 THEN
        RAISE EXCEPTION 'ABORT: % membership row(s) without a user and % without a company; both must be 0. Nothing was changed.', v_orphan_u, v_orphan_c;
    END IF;

    fp0 := pg_temp.h009_fp();

    -- ==================================================================== SELFTEST
    IF v_selftest THEN
        IF n_r <> 2 THEN RAISE EXCEPTION 'ABORT: selftest runs AFTER the apply: both keys must be ON DELETE RESTRICT (found CASCADE). Nothing was changed.'; END IF;
        -- the fictional ids and e-mail must be absent (fail-closed)
        SELECT (SELECT count(*) FROM public.companys WHERE id_company = v_cid) + (SELECT count(*) FROM public.users WHERE email = v_email)
             + (SELECT count(*) FROM public.user_companies WHERE id_company = v_cid OR email = v_email) INTO n;
        IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the fictional selftest company id or e-mail already exists (% row(s)). Nothing was changed.', n; END IF;
        -- sequences that belong to columns of the three tables (they are NOT rolled back; the consumption is reported)
        SELECT count(*), coalesce(sum(coalesce(pg_sequence_last_value(s.oid), 0)), 0) INTO v_seq_n, v_seq0
          FROM pg_class s JOIN pg_depend d ON d.objid = s.oid AND d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
         WHERE s.relkind = 'S' AND d.refobjid = ANY (ARRAY['public.user_companies', 'public.users', 'public.companys']::regclass[]);

        INSERT INTO public.companys (id_company, company_name, industry, is_active) VALUES (v_cid, 'H009 selftest company', 'ganaderia', true);
        INSERT INTO public.users (email, names, password, role, is_active) VALUES (v_email, 'H009 selftest', 'x', 'ADMIN', true);
        INSERT INTO public.user_companies (email, id_company, role, is_active) VALUES (v_email, v_cid, 'ADMIN', true);

        -- T1: deleting the user while it has a membership fails with 23503 on the user key
        BEGIN
            DELETE FROM public.users WHERE email = v_email;
            RAISE EXCEPTION 'SELFTEST FAIL T1: the user with a membership was deleted.';
        EXCEPTION WHEN foreign_key_violation THEN
            GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_cname = CONSTRAINT_NAME;
            IF v_sqlstate <> '23503' OR v_cname IS DISTINCT FROM v_user_fk::text THEN
                RAISE EXCEPTION 'SELFTEST FAIL T1: expected 23503 on the user key, got % on %.', v_sqlstate, v_cname;
            END IF;
        END;
        RAISE NOTICE 'H009 selftest T1 OK: deleting the user with a membership fails with 23503 on %.', v_user_fk;

        -- T2: deleting the company while it has a membership fails with 23503 on the company key
        BEGIN
            DELETE FROM public.companys WHERE id_company = v_cid;
            RAISE EXCEPTION 'SELFTEST FAIL T2: the company with a membership was deleted.';
        EXCEPTION WHEN foreign_key_violation THEN
            GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_cname = CONSTRAINT_NAME;
            IF v_sqlstate <> '23503' OR v_cname IS DISTINCT FROM v_comp_fk::text THEN
                RAISE EXCEPTION 'SELFTEST FAIL T2: expected 23503 on the company key, got % on %.', v_sqlstate, v_cname;
            END IF;
        END;
        RAISE NOTICE 'H009 selftest T2 OK: deleting the company with a membership fails with 23503 on %.', v_comp_fk;

        -- T3: the membership is still there after both refused deletes
        SELECT count(*) INTO n FROM public.user_companies WHERE email = v_email AND id_company = v_cid;
        IF n <> 1 THEN RAISE EXCEPTION 'SELFTEST FAIL T3: the membership is gone after the refused deletes (rows: %).', n; END IF;
        RAISE NOTICE 'H009 selftest T3 OK: the membership survived both refused deletes.';

        -- T4: deleting the membership first, then the user and the company, succeeds
        DELETE FROM public.user_companies WHERE email = v_email AND id_company = v_cid;
        GET DIAGNOSTICS v_rc = ROW_COUNT;
        IF v_rc <> 1 THEN RAISE EXCEPTION 'SELFTEST FAIL T4: the membership delete removed % row(s).', v_rc; END IF;
        DELETE FROM public.users WHERE email = v_email;
        GET DIAGNOSTICS v_rc = ROW_COUNT;
        IF v_rc <> 1 THEN RAISE EXCEPTION 'SELFTEST FAIL T4: the user delete removed % row(s).', v_rc; END IF;
        DELETE FROM public.companys WHERE id_company = v_cid;
        GET DIAGNOSTICS v_rc = ROW_COUNT;
        IF v_rc <> 1 THEN RAISE EXCEPTION 'SELFTEST FAIL T4: the company delete removed % row(s).', v_rc; END IF;
        RAISE NOTICE 'H009 selftest T4 OK: membership first, then user and company, can be deleted.';

        -- the three tables are back to the state before the fixture (inside this transaction), and nothing persists (the run ends in ROLLBACK)
        fp1 := pg_temp.h009_fp();
        IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'SELFTEST FAIL: the fingerprint of the three tables differs after the fixture was removed.'; END IF;
        SELECT coalesce(sum(coalesce(pg_sequence_last_value(s.oid), 0)), 0) INTO v_seq1
          FROM pg_class s JOIN pg_depend d ON d.objid = s.oid AND d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
         WHERE s.relkind = 'S' AND d.refobjid = ANY (ARRAY['public.user_companies', 'public.users', 'public.companys']::regclass[]);
        RAISE NOTICE 'H009 selftest: sequences owned by columns of the three tables = %; positions consumed by the fixture (sequences are not rolled back) = %.', v_seq_n, v_seq1 - v_seq0;
        RAISE NOTICE 'H009 selftest PASSED (T1-T4); the transaction ends in ROLLBACK, nothing persists.';
        RETURN;
    END IF;

    -- ==================================================================== ALREADY APPLIED
    IF n_r = 2 THEN
        PERFORM set_config('h009.noop', 'true', true);
        RAISE NOTICE 'H009: already applied (both keys are ON DELETE RESTRICT). Nothing was changed.';
        RETURN;
    END IF;

    -- ==================================================================== THE CHANGE
    SELECT array_agg(conname::text ORDER BY conname), array_agg(def ORDER BY conname) INTO v_names0, v_defs0 FROM pg_temp.h009_fks();

    SELECT 'ALTER TABLE public.user_companies ' ||
           (SELECT string_agg(format('DROP CONSTRAINT %I', conname), ', ' ORDER BY conname) FROM pg_temp.h009_fks()) || ', ' ||
           (SELECT string_agg(format('ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s (%I) MATCH %s ON UPDATE %s ON DELETE RESTRICT %s',
                    conname, child_col, parent_tbl, parent_col,
                    CASE matchtype WHEN 'f' THEN 'FULL' ELSE 'SIMPLE' END,
                    CASE updtype WHEN 'a' THEN 'NO ACTION' WHEN 'r' THEN 'RESTRICT' WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' ELSE 'SET DEFAULT' END,
                    CASE WHEN is_deferrable THEN 'DEFERRABLE INITIALLY ' || CASE WHEN is_deferred THEN 'DEFERRED' ELSE 'IMMEDIATE' END ELSE 'NOT DEFERRABLE' END),
                    ', ' ORDER BY conname) FROM pg_temp.h009_fks())
      INTO v_sql;

    IF NOT v_write THEN
        RAISE NOTICE 'H009 dry run: every precondition holds. It would run (no lock was taken): %', v_sql;
        RETURN;
    END IF;

    -- backup of the definitions (no row of any table; created on the first apply, verified when it already exists)
    IF to_regclass('public.h009_user_companies_fk_backup') IS NULL THEN
        CREATE TABLE public.h009_user_companies_fk_backup (
            fk_role text PRIMARY KEY, conname name NOT NULL, def text NOT NULL, deltype "char" NOT NULL, updtype "char" NOT NULL, matchtype "char" NOT NULL,
            is_deferrable boolean NOT NULL, is_deferred boolean NOT NULL, validated boolean NOT NULL, child_col name NOT NULL, parent_tbl text NOT NULL, parent_col name NOT NULL,
            backed_up_at timestamptz NOT NULL DEFAULT now());
        INSERT INTO public.h009_user_companies_fk_backup (fk_role, conname, def, deltype, updtype, matchtype, is_deferrable, is_deferred, validated, child_col, parent_tbl, parent_col)
        SELECT fk_role, conname, def, deltype, updtype, matchtype, is_deferrable, is_deferred, validated, child_col, parent_tbl, parent_col FROM pg_temp.h009_fks();
        RAISE NOTICE 'H009: backup table public.h009_user_companies_fk_backup created with the 2 definitions.';
    ELSE
        SELECT count(*) INTO v_bk FROM public.h009_user_companies_fk_backup b JOIN pg_temp.h009_fks() f
            ON f.fk_role = b.fk_role AND f.conname = b.conname AND f.def = b.def AND f.deltype = b.deltype AND f.updtype = b.updtype AND f.matchtype = b.matchtype
           AND f.is_deferrable = b.is_deferrable AND f.is_deferred = b.is_deferred AND f.child_col = b.child_col AND f.parent_tbl = b.parent_tbl AND f.parent_col = b.parent_col;
        SELECT count(*) INTO n FROM public.h009_user_companies_fk_backup;
        IF v_bk <> 2 OR n <> 2 THEN
            RAISE EXCEPTION 'ABORT: the backup table already exists but does not match the keys found now (matching % of 2, rows %). Review it by hand. Nothing was changed.', v_bk, n;
        END IF;
        RAISE NOTICE 'H009: backup table already exists and matches the keys found now; it is kept.';
    END IF;

    EXECUTE v_sql;

    -- verify: same names, both RESTRICT and validated, the definition equal to the old one with only the delete rule changed, nothing else moved
    SELECT array_agg(conname::text ORDER BY conname), array_agg(def ORDER BY conname),
           count(*) FILTER (WHERE deltype = 'r' AND validated AND updtype = 'a' AND matchtype = 's' AND NOT is_deferrable AND NOT is_deferred AND ncols = 1)
      INTO v_names1, v_defs1, n FROM pg_temp.h009_fks();
    SELECT array_agg(replace(d, 'ON DELETE CASCADE', 'ON DELETE RESTRICT') ORDER BY o) INTO v_exp FROM unnest(v_defs0) WITH ORDINALITY AS t(d, o);
    IF v_names1 IS DISTINCT FROM v_names0 OR n <> 2 OR v_defs1 IS DISTINCT FROM v_exp THEN
        RAISE EXCEPTION 'ABORT: the keys are not as expected after the change (names %, definitions %). Nothing was changed.', v_names1, v_defs1;
    END IF;
    fp1 := pg_temp.h009_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of user_companies, users or companys changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H009: both keys are now ON DELETE RESTRICT and validated (% and %); the fingerprint of every row of the three tables is unchanged.', v_user_fk, v_comp_fk;
END $$;

SELECT conname, convalidated, pg_get_constraintdef(oid) AS definition
  FROM pg_constraint
 WHERE conrelid = 'public.user_companies'::regclass AND contype = 'f'
 ORDER BY conname;

-- @@FINALIZE
SELECT coalesce(current_setting('h009.noop', true), '') = 'true' AS h009_noop \gset
\if :h009_noop
ROLLBACK;
\echo 'H009: nothing to do, nothing changed'
\elif :apply
COMMIT;
\echo '*** H009 COMMITTED - verify with H009_state_check.sql -v expect=applied, then run the selftest ***'
\elif :rehearse
ROLLBACK;
\echo '*** H009 REHEARSAL: the full path ran and was rolled back ***'
\elif :selftest
ROLLBACK;
\echo '*** H009 SELFTEST: ran and was rolled back, nothing persists ***'
\else
ROLLBACK;
\echo '*** H009 DRY RUN: rolled back, nothing changed ***'
\endif
