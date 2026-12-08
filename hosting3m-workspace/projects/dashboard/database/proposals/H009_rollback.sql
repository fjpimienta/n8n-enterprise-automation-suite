-- H009_rollback.sql  (PROPOSAL, not applied anywhere)
-- The exact inverse of H009_user_companies_fk_restrict.sql: recreates the delete rule recorded in the backup table public.h009_user_companies_fk_backup (ON DELETE CASCADE for
-- both keys) on user_companies (email) -> users (email) and user_companies (id_company) -> companys (id_company), in ONE ALTER TABLE statement (both constraints dropped and
-- added again, validated), so there is never an instant without the keys. Names, ON UPDATE, MATCH and deferrability are read from the backup. No row, column or index is
-- touched; no data is deleted. The backup table is KEPT (a later re-apply of H009 checks it); drop it by hand only when H009 is abandoned for good.
--
-- PRECONDITIONS (checked INSIDE the transaction, fail-closed):
--   * users, companys, user_companies and the backup table exist; the backup has exactly 2 rows (roles user and company) and no other rule than CASCADE would be restored
--     unless that is what the backup recorded;
--   * user_companies has exactly 2 foreign keys, whose names, columns, targets, ON UPDATE, MATCH and deferrability equal the backup, validated, with the SAME definition text
--     as the backup except for the delete rule;
--   * both keys are ON DELETE RESTRICT (to restore), or both already have the delete rule of the backup ("already rolled back": nothing is changed); a mixed state aborts;
--   * no non internal trigger on the three tables; no orphan membership row.
-- CHECK BEFORE THE END: both keys have exactly the definition recorded in the backup, and the aggregate md5 over every row of the three tables is the one taken after the lock.
--
-- Modes (psql variables)
--   (default)   DRY RUN: checks the preconditions and reports. Takes no lock and writes nothing.
--   apply=true  APPLY: takes the locks, restores the rule, checks, COMMIT.
-- One transaction, SET LOCAL lock_timeout = '5s' and statement_timeout = '30s'. When applying it first takes LOCK TABLE public.user_companies IN ACCESS EXCLUSIVE MODE, then
-- LOCK TABLE public.companys, public.users IN SHARE ROW EXCLUSIVE MODE (the same levels and order as H009). CLOCK RULE: do not apply within a minute of :00, :15, :30 or :45,
-- nor within a minute of any minute that is a multiple of 5.
-- Usage:  psql -X -v ON_ERROR_STOP=1 [-v apply=true] -f H009_rollback.sql
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h009.apply', :'apply', true) AS apply, set_config('h009.noop', '', true) AS noop \gset h009_cfg_

CREATE OR REPLACE FUNCTION pg_temp.h009_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text; b text; c text;
BEGIN
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) || ':' || count(*) INTO a FROM public.user_companies x;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) || ':' || count(*) INTO b FROM public.users x;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) || ':' || count(*) INTO c FROM public.companys x;
    RETURN md5(a || '|' || b || '|' || c);
END $f$;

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
    n           bigint;
    n_now       bigint;
    n_bk        bigint;
    v_orphan_u  bigint;
    v_orphan_c  bigint;
    fp0         text;
    fp1         text;
    v_sql       text;
    v_names0    text[];
    v_names1    text[];
    v_defs_bk   text[];
    v_defs1     text[];
    v_exp       text[];
    v_cur_def   text[];
BEGIN
    IF to_regclass('public.user_companies') IS NULL OR to_regclass('public.users') IS NULL OR to_regclass('public.companys') IS NULL THEN
        RAISE EXCEPTION 'ABORT: users, companys or user_companies does not exist. Nothing was changed.';
    END IF;
    IF to_regclass('public.h009_user_companies_fk_backup') IS NULL THEN
        RAISE EXCEPTION 'ABORT: the backup table public.h009_user_companies_fk_backup does not exist: H009 was never applied here, or the backup was dropped. Nothing was changed.';
    END IF;

    IF v_apply THEN
        LOCK TABLE public.user_companies IN ACCESS EXCLUSIVE MODE;
        LOCK TABLE public.companys, public.users IN SHARE ROW EXCLUSIVE MODE;
    END IF;

    SELECT count(*) INTO n_bk FROM public.h009_user_companies_fk_backup;
    SELECT count(DISTINCT fk_role) INTO n FROM public.h009_user_companies_fk_backup WHERE fk_role IN ('user', 'company');
    IF n_bk <> 2 OR n <> 2 THEN RAISE EXCEPTION 'ABORT: the backup must hold exactly 2 rows, one for the user key and one for the company key (rows %, roles %). Nothing was changed.', n_bk, n; END IF;
    SELECT count(*) INTO n FROM public.h009_user_companies_fk_backup WHERE deltype <> 'c' OR updtype <> 'a' OR matchtype <> 's' OR is_deferrable OR is_deferred OR NOT validated;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % backup row(s) are not ON DELETE CASCADE / ON UPDATE NO ACTION / MATCH SIMPLE / not deferrable / validated; this script restores only that recorded state. Nothing was changed.', n; END IF;

    SELECT count(*) INTO n FROM pg_trigger
     WHERE tgrelid = ANY (ARRAY['public.user_companies', 'public.users', 'public.companys']::regclass[]) AND NOT tgisinternal;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % trigger(s) on users, companys or user_companies. Review them first. Nothing was changed.', n; END IF;

    SELECT count(*) INTO n_now FROM pg_temp.h009_fks();
    IF n_now <> 2 THEN RAISE EXCEPTION 'ABORT: user_companies must have exactly 2 foreign keys (found %). Nothing was changed.', n_now; END IF;

    -- the keys found now are the keys of the backup: same name, role, columns, targets, ON UPDATE, MATCH, deferrability, validated
    SELECT count(*) INTO n FROM public.h009_user_companies_fk_backup b JOIN pg_temp.h009_fks() f
        ON f.fk_role = b.fk_role AND f.conname = b.conname AND f.updtype = b.updtype AND f.matchtype = b.matchtype AND f.is_deferrable = b.is_deferrable
       AND f.is_deferred = b.is_deferred AND f.child_col = b.child_col AND f.parent_tbl = b.parent_tbl AND f.parent_col = b.parent_col AND f.ncols = 1 AND f.validated;
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: the foreign keys of user_companies do not match the backup (matching % of 2). Review them by hand. Nothing was changed.', n; END IF;

    -- delete rule now: both RESTRICT (to restore) or both as in the backup (already rolled back); a mixed state aborts
    SELECT count(*) INTO n FROM pg_temp.h009_fks() WHERE deltype = 'r';
    SELECT count(*) INTO n_now FROM public.h009_user_companies_fk_backup b JOIN pg_temp.h009_fks() f ON f.fk_role = b.fk_role AND f.deltype = b.deltype AND f.def = b.def;
    IF n_now = 2 THEN
        PERFORM set_config('h009.noop', 'true', true);
        RAISE NOTICE 'H009 rollback: already rolled back (both keys have the recorded definition). Nothing was changed.';
        RETURN;
    END IF;
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: mixed or unexpected delete rules (RESTRICT keys: %, keys identical to the backup: %). Review them by hand. Nothing was changed.', n, n_now; END IF;

    -- the definition now must be the recorded one with only the delete rule changed
    SELECT array_agg(f.def ORDER BY f.conname), array_agg(replace(b.def, 'ON DELETE CASCADE', 'ON DELETE RESTRICT') ORDER BY f.conname)
      INTO v_cur_def, v_exp FROM public.h009_user_companies_fk_backup b JOIN pg_temp.h009_fks() f ON f.fk_role = b.fk_role;
    IF v_cur_def IS DISTINCT FROM v_exp THEN RAISE EXCEPTION 'ABORT: the current definitions differ from the backup in more than the delete rule (found %). Nothing was changed.', v_cur_def; END IF;

    SELECT count(*) INTO v_orphan_u FROM public.user_companies uc WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.email = uc.email);
    SELECT count(*) INTO v_orphan_c FROM public.user_companies uc WHERE NOT EXISTS (SELECT 1 FROM public.companys c WHERE c.id_company = uc.id_company);
    IF v_orphan_u <> 0 OR v_orphan_c <> 0 THEN
        RAISE EXCEPTION 'ABORT: % membership row(s) without a user and % without a company; both must be 0. Nothing was changed.', v_orphan_u, v_orphan_c;
    END IF;

    fp0 := pg_temp.h009_fp();

    SELECT 'ALTER TABLE public.user_companies ' ||
           string_agg(format('DROP CONSTRAINT %I', conname), ', ' ORDER BY conname) || ', ' ||
           string_agg(format('ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s (%I) MATCH %s ON UPDATE %s ON DELETE CASCADE %s',
                    conname, child_col, parent_tbl, parent_col,
                    CASE matchtype WHEN 'f' THEN 'FULL' ELSE 'SIMPLE' END,
                    CASE updtype WHEN 'a' THEN 'NO ACTION' WHEN 'r' THEN 'RESTRICT' WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' ELSE 'SET DEFAULT' END,
                    CASE WHEN is_deferrable THEN 'DEFERRABLE INITIALLY ' || CASE WHEN is_deferred THEN 'DEFERRED' ELSE 'IMMEDIATE' END ELSE 'NOT DEFERRABLE' END),
                    ', ' ORDER BY conname)
      INTO v_sql FROM public.h009_user_companies_fk_backup;

    IF NOT v_apply THEN
        RAISE NOTICE 'H009 rollback dry run: every precondition holds. It would run (no lock was taken): %', v_sql;
        RETURN;
    END IF;

    SELECT array_agg(conname::text ORDER BY conname) INTO v_names0 FROM pg_temp.h009_fks();
    EXECUTE v_sql;

    SELECT array_agg(conname::text ORDER BY conname), array_agg(def ORDER BY conname) INTO v_names1, v_defs1 FROM pg_temp.h009_fks();
    SELECT array_agg(def ORDER BY conname) INTO v_defs_bk FROM public.h009_user_companies_fk_backup;
    SELECT count(*) INTO n FROM public.h009_user_companies_fk_backup b JOIN pg_temp.h009_fks() f
        ON f.fk_role = b.fk_role AND f.conname = b.conname AND f.def = b.def AND f.deltype = b.deltype AND f.updtype = b.updtype AND f.matchtype = b.matchtype
       AND f.is_deferrable = b.is_deferrable AND f.is_deferred = b.is_deferred AND f.validated = b.validated;
    IF v_names1 IS DISTINCT FROM v_names0 OR n <> 2 OR v_defs1 IS DISTINCT FROM v_defs_bk THEN
        RAISE EXCEPTION 'ABORT: the keys are not as recorded in the backup after the change (found %). Nothing was changed.', v_defs1;
    END IF;
    fp1 := pg_temp.h009_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of user_companies, users or companys changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H009 rollback: both keys are ON DELETE CASCADE again, validated and identical to the backup; the fingerprint of every row of the three tables is unchanged.';
END $$;

-- @@FINALIZE
SELECT coalesce(current_setting('h009.noop', true), '') = 'true' AS h009_noop \gset
\if :h009_noop
ROLLBACK;
\echo 'H009 rollback: already rolled back, nothing changed'
\elif :apply
COMMIT;
\echo '*** H009 ROLLBACK COMMITTED - verify with H009_state_check.sql -v expect=rolled_back ***'
\else
ROLLBACK;
\echo '*** H009 ROLLBACK DRY RUN: nothing changed ***'
\endif
