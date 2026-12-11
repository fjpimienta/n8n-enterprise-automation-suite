-- H004_drop_id_company_defaults.sql  (PROPOSAL, BATCH 2 step 3: not applied anywhere)
-- Drops ONLY the column DEFAULT (the literal 1) of id_company on the seven hotel tables that still have it:
--     hotel_assets, hotel_bookings, hotel_capital_injections, hotel_expenses, hotel_guests, hotel_room_inspections, hotel_rooms.
-- hotel_maintenance_tickets has no default and hotel_reviews has no id_company column: both stay out of this change (batch 3).
-- Nothing else changes: no constraint, index or foreign key is touched, NOT NULL stays, no row is read for change or written, and the sequence behind no id is touched.
--
-- WHAT CHANGES FOR WRITERS (intended):
--   * an INSERT that omits id_company used to receive the company 1 silently. After this change it FAILS with SQLSTATE 23502 (null value in column "id_company"
--     violates not-null constraint), on all seven tables, because every column is NOT NULL (H002 part a, and already so on hotel_expenses and hotel_capital_injections).
--   * writers that send id_company explicitly are not affected.
--   * the database cannot know whether a writer that omits the column is still live. The owner must complete the prerequisite checklist of H004_RUNBOOK.md
--     BEFORE applying; the failure of a forgotten writer is loud in the database log, never a silent move of a row to another company.
--
-- HARD PRECONDITIONS (checked INSIDE the transaction, fail-closed): H002 applied (NOT NULL on all seven columns, a validated foreign key to companys, the three
-- per-company unique constraints, the five indexes) and H003 applied (the three global unique constraints are gone).
--
-- Modes (psql variables)
--   (default)        DRY RUN: checks every precondition and reports what it would do. Takes no table lock and writes nothing.
--   rehearse=true    REHEARSAL: takes the locks and runs the FULL apply path inside the transaction, then ends in ROLLBACK.
--   apply=true       APPLY: the same path, then COMMIT. Cannot be combined with rehearse=true (the script aborts).
--
-- Safety
--   * ONE transaction (READ COMMITTED) with SET LOCAL lock_timeout = '5s' and statement_timeout = '30s': if a table is busy the script gives up instead of waiting.
--   * Lock order is fixed: the seven tables in alphabetical order (ACCESS EXCLUSIVE, ONE statement), taken BEFORE any precondition is read (rehearsal and apply).
--   * Preconditions are checked INSIDE the transaction, fail-closed: H002 and H003 applied; per table the column exists, is integer, NOT NULL, neither identity nor
--     generated; its default is exactly 1 or already absent (any other default aborts); no trigger and no rewrite rule exists on the table.
--   * Idempotent: a table whose default is already absent is skipped; if all seven are absent the script says so and ends the transaction without any change.
--   * Data is never touched: a fingerprint (md5 over every row of the seven tables) and a structure fingerprint (columns without defaults, constraints, indexes) are
--     taken after the locks and compared before the end of the transaction.
-- Rollback: H004_rollback.sql (restores DEFAULT 1). State: H004_state_check.sql. Tests: H004_tests.sql (throwaway database only, ends in ROLLBACK). Procedure: H004_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 -f H004_drop_id_company_defaults.sql                      (dry run)
--         psql -X -v ON_ERROR_STOP=1 -v rehearse=true -f H004_drop_id_company_defaults.sql      (rehearsal, ends in ROLLBACK)
--         psql -X -v ON_ERROR_STOP=1 -v apply=true   -f H004_drop_id_company_defaults.sql      (apply, COMMIT)
\if :{?embedded}
\else
\set ON_ERROR_STOP on
\endif
\if :{?apply}
\else
\set apply false
\endif
\if :{?rehearse}
\else
\set rehearse false
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h004.apply', :'apply', true) AS apply, set_config('h004.rehearse', :'rehearse', true) AS rehearse, set_config('h004.noop', 'false', true) AS noop;

-- Fingerprint of every row of the seven tables (the batch must leave it unchanged).
CREATE OR REPLACE FUNCTION pg_temp.h004_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE t text; s text; acc text := '';
BEGIN
    FOREACH t IN ARRAY ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms'] LOOP
        EXECUTE format('SELECT coalesce(string_agg(x::text, %L ORDER BY x::text), %L) FROM public.%I x', '#', '', t) INTO s;
        acc := acc || t || ':' || md5(s) || ';';
    END LOOP;
    RETURN md5(acc);
END $f$;

-- Structure of the seven tables WITHOUT the defaults and without object ids: columns, constraints, indexes (the batch must leave it unchanged).
CREATE OR REPLACE FUNCTION pg_temp.h004_struct() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce(string_agg(x, '#' ORDER BY x), '')) FROM (
    SELECT 'col|' || a.attrelid::regclass::text || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || a.attidentity::text || '|' || a.attgenerated::text AS x
      FROM pg_attribute a WHERE a.attrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
       AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'con|' || c.conrelid::regclass::text || '|' || c.conname || '|' || pg_get_constraintdef(c.oid) || '|' || c.convalidated::text
      FROM pg_constraint c WHERE c.conrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_capital_injections','public.hotel_expenses','public.hotel_guests','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
    UNION ALL
    SELECT 'idx|' || i.tablename || '|' || i.indexdef FROM pg_indexes i WHERE i.schemaname = 'public'
       AND i.tablename IN ('hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms')) q $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h004.apply')::boolean;
    v_rehearse boolean := current_setting('h004.rehearse')::boolean;
    v_write    boolean;
    c_tbl      constant text[] := ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms'];
    c_idx      constant text[] := ARRAY['idx_hotel_assets_company','idx_hotel_bookings_company','idx_hotel_capital_injections_company','idx_hotel_expenses_company','idx_hotel_room_inspections_company'];
    -- H002 per-company constraints (must exist) and H003 global constraints (must be absent)
    c_pc_tbl   constant text[] := ARRAY['hotel_guests','hotel_guests','hotel_rooms'];
    c_pc_name  constant text[] := ARRAY['hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key'];
    c_pc_def   constant text[] := ARRAY['UNIQUE (id_company, doc_id)','UNIQUE (id_company, email)','UNIQUE (id_company, room_number)'];
    c_gl_name  constant text[] := ARRAY['hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key'];
    i int; t text; def text; n bigint; fp0 text; fp1 text; st0 text; st1 text; todo int := 0;
    v_att smallint; v_typ oid; v_nn boolean; v_ident "char"; v_gen "char"; present boolean[] := ARRAY[false,false,false,false,false,false,false];
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;

    -- 0. Structure the batch assumes.
    FOREACH t IN ARRAY c_tbl LOOP
        IF to_regclass(format('public.%I', t)) IS NULL THEN RAISE EXCEPTION 'ABORT: the table % was not found.', t; END IF;
    END LOOP;
    IF to_regclass('public.companys') IS NULL THEN RAISE EXCEPTION 'ABORT: the table companys was not found.'; END IF;

    -- 1. Locks, in the fixed order, BEFORE any precondition is read (rehearsal and apply only).
    IF v_write THEN
        LOCK TABLE public.hotel_assets, public.hotel_bookings, public.hotel_capital_injections, public.hotel_expenses, public.hotel_guests,
                   public.hotel_room_inspections, public.hotel_rooms IN ACCESS EXCLUSIVE MODE;
    ELSE
        RAISE NOTICE 'H004 dry run: no table lock is taken, so the checks below are a snapshot, not a guarantee.';
    END IF;
    fp0 := pg_temp.h004_fp();
    st0 := pg_temp.h004_struct();

    -- 2a. Hard preconditions: H002 and H003 applied.
    FOR i IN 1..3 LOOP
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', c_pc_tbl[i])::regclass AND conname = c_pc_name[i] AND contype = 'u';
        IF def IS DISTINCT FROM c_pc_def[i] THEN
            RAISE EXCEPTION 'ABORT: H002 is not applied: expected the per-company constraint % on % with definition "%", found "%"; nothing was changed.', c_pc_name[i], c_pc_tbl[i], c_pc_def[i], coalesce(def, 'missing');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c_gl_name[i] AND connamespace = 'public'::regnamespace) THEN
            RAISE EXCEPTION 'ABORT: H003 is not applied: the global constraint % still exists; nothing was changed.', c_gl_name[i];
        END IF;
    END LOOP;
    FOREACH t IN ARRAY c_idx LOOP
        IF to_regclass(format('public.%I', t)) IS NULL THEN RAISE EXCEPTION 'ABORT: H002 is not applied: the index % is missing; nothing was changed.', t; END IF;
    END LOOP;

    -- 2b. Per table (fail-closed).
    FOR i IN 1..7 LOOP
        t := c_tbl[i];
        SELECT a.attnum, a.atttypid, a.attnotnull, a.attidentity, a.attgenerated INTO v_att, v_typ, v_nn, v_ident, v_gen
          FROM pg_attribute a WHERE a.attrelid = format('public.%I', t)::regclass AND a.attname = 'id_company' AND NOT a.attisdropped;
        IF v_att IS NULL THEN RAISE EXCEPTION 'ABORT: % has no id_company column; nothing was changed.', t; END IF;
        IF v_typ <> 'integer'::regtype THEN RAISE EXCEPTION 'ABORT: id_company on % is not integer; nothing was changed.', t; END IF;
        IF NOT v_nn THEN RAISE EXCEPTION 'ABORT: id_company on % is nullable; it must be NOT NULL (H002) before its default is dropped, otherwise an omitted value would become NULL silently. Nothing was changed.', t; END IF;
        IF v_ident <> '' OR v_gen <> '' THEN RAISE EXCEPTION 'ABORT: id_company on % is an identity or generated column; nothing was changed.', t; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND contype = 'f' AND confrelid = 'public.companys'::regclass
                         AND conkey = ARRAY[v_att] AND convalidated) THEN
            RAISE EXCEPTION 'ABORT: H002 is not applied: no validated foreign key from % id_company to companys; nothing was changed.', t;
        END IF;
        SELECT count(*) INTO n FROM pg_trigger WHERE tgrelid = format('public.%I', t)::regclass AND NOT tgisinternal;
        IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % has % trigger(s); a trigger could set or depend on id_company. The owner must read them first. Nothing was changed.', t, n; END IF;
        SELECT count(*) INTO n FROM pg_rewrite WHERE ev_class = format('public.%I', t)::regclass;
        IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % has % rewrite rule(s); the owner must read them first. Nothing was changed.', t, n; END IF;
        SELECT pg_get_expr(d.adbin, d.adrelid) INTO def FROM pg_attrdef d WHERE d.adrelid = format('public.%I', t)::regclass AND d.adnum = v_att;
        IF def IS NULL THEN
            NULL;   -- already absent: idempotent
        ELSIF def <> '1' THEN
            RAISE EXCEPTION 'ABORT: the default of id_company on % is "%" (a different default than the expected "1"); nothing was changed.', t, def;
        ELSE
            present[i] := true;
            todo := todo + 1;
        END IF;
    END LOOP;
    RAISE NOTICE 'H004 plan: % of 7 id_company defaults to drop.', todo;
    IF todo = 0 THEN
        PERFORM set_config('h004.noop', 'true', true);   -- tells the finalizer to end the transaction without a COMMIT message
        RETURN;
    END IF;
    IF NOT v_write THEN
        RAISE NOTICE 'H004 dry run: preconditions hold; % object change(s) would be made. Nothing was changed.', todo;
        RETURN;
    END IF;

    -- 3. DDL (same order as the table array).
    FOR i IN 1..7 LOOP
        IF present[i] THEN EXECUTE format('ALTER TABLE public.%I ALTER COLUMN id_company DROP DEFAULT', c_tbl[i]); END IF;
    END LOOP;

    -- 4. Post-conditions, still inside the transaction.
    FOR i IN 1..7 LOOP
        IF EXISTS (SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
                    WHERE d.adrelid = format('public.%I', c_tbl[i])::regclass AND a.attname = 'id_company') THEN
            RAISE EXCEPTION 'ABORT: the default of id_company on % is still present after the change.', c_tbl[i];
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = format('public.%I', c_tbl[i])::regclass AND attname = 'id_company' AND attnotnull) THEN
            RAISE EXCEPTION 'ABORT: id_company on % lost NOT NULL during this batch (it must not).', c_tbl[i];
        END IF;
    END LOOP;
    fp1 := pg_temp.h004_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of the hotel tables changed during this transaction (fingerprint differs).'; END IF;
    st1 := pg_temp.h004_struct();
    IF st1 IS DISTINCT FROM st0 THEN RAISE EXCEPTION 'ABORT: the structure of the hotel tables (other than the defaults) changed during this transaction.'; END IF;
    RAISE NOTICE 'H004: % default(s) dropped; the fingerprint of every row of the seven tables is unchanged (%) and so is their structure apart from the defaults.', todo, fp1;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h004.noop', true), '') = 'true' AS h004_noop \gset
\if :h004_noop
ROLLBACK;
\echo 'H004: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H004 COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H004 REHEARSAL: the full apply path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H004 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
