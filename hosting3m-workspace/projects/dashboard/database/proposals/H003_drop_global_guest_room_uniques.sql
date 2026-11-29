-- H003_drop_global_guest_room_uniques.sql  (PROPOSAL, BATCH 2 step 2: not applied anywhere)
-- Drops ONLY the three GLOBAL unique constraints that H002 (batch 1) left next to the per-company ones:
--     hotel_rooms_room_number_key   UNIQUE (room_number)
--     hotel_guests_email_unique     UNIQUE (email)
--     hotel_guests_doc_id_key       UNIQUE (doc_id)
-- The per-company constraints (id_company, room_number), (id_company, email) and (id_company, doc_id) stay and keep deciding duplicates INSIDE a company.
-- Nothing else changes: no default is removed, no index or foreign key is touched, no row is read for change or written.
--
-- WHAT CHANGES FOR WRITERS (intended):
--   * the same room number, e-mail or document id can now exist in two different companies;
--   * a writer that uses ON CONFLICT (email), ON CONFLICT (doc_id) or ON CONFLICT (room_number) STOPS WORKING ("there is no unique or exclusion constraint
--     matching the ON CONFLICT specification"). The database cannot know whether such a writer is still live. The owner must confirm, BEFORE applying, that the
--     public booking engine already uses ON CONFLICT (id_company, email) and was verified (see H003_RUNBOOK.md), and that no other writer depends on the globals.
--   * H002_rollback.sql REFUSES to run once a global constraint is missing (by design). To go back, use H003_rollback.sql first.
--
-- Modes (psql variables)
--   (default)        DRY RUN: checks every precondition and reports what it would do. Takes no table lock and writes nothing.
--   rehearse=true    REHEARSAL: takes the locks and runs the FULL apply path inside the transaction, then ends in ROLLBACK.
--   apply=true       APPLY: the same path, then COMMIT. Cannot be combined with rehearse=true (the script aborts).
--
-- Safety
--   * ONE transaction (READ COMMITTED) with SET LOCAL lock_timeout = '5s' and statement_timeout = '30s': if a table is busy the script gives up instead of waiting.
--   * Lock order is fixed: hotel_guests, then hotel_rooms (ACCESS EXCLUSIVE, one statement), taken BEFORE any precondition is read (rehearsal and apply).
--   * Preconditions are checked INSIDE the transaction, fail-closed: the three per-company constraints exist with the expected definitions; every global constraint
--     is either present with the expected definition or already absent (idempotent); a constraint with a global name but another definition aborts; no foreign key
--     depends on a global unique index (the drop would fail, and a dependent object must be decided by the owner).
--   * Idempotent: if all three are already absent the script says so and ends the transaction without any change.
--   * A fingerprint (md5 over every row of hotel_guests and hotel_rooms) is taken after the locks and compared before the end of the transaction.
-- Rollback: H003_rollback.sql (recreates the three global constraints ONLY if no duplicate exists). State: H003_state_check.sql. Tests: H003_tests.sql
-- (throwaway database only, ends in ROLLBACK). Procedure: H003_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 -f H003_drop_global_guest_room_uniques.sql                      (dry run)
--         psql -X -v ON_ERROR_STOP=1 -v rehearse=true -f H003_drop_global_guest_room_uniques.sql      (rehearsal, ends in ROLLBACK)
--         psql -X -v ON_ERROR_STOP=1 -v apply=true   -f H003_drop_global_guest_room_uniques.sql      (apply, COMMIT)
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
SELECT set_config('h003.apply', :'apply', true) AS apply, set_config('h003.rehearse', :'rehearse', true) AS rehearse;

-- Fingerprint of every row of the two tables the script locks (the batch must leave it unchanged).
CREATE OR REPLACE FUNCTION pg_temp.h003_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE t text; s text; acc text := '';
BEGIN
    FOREACH t IN ARRAY ARRAY['hotel_guests','hotel_rooms'] LOOP
        EXECUTE format('SELECT coalesce(string_agg(x::text, %L ORDER BY x::text), %L) FROM public.%I x', '#', '', t) INTO s;
        acc := acc || t || ':' || md5(s) || ';';
    END LOOP;
    RETURN md5(acc);
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h003.apply')::boolean;
    v_rehearse boolean := current_setting('h003.rehearse')::boolean;
    v_write    boolean;
    -- the three global constraints (dropped by this script) and the per-company ones that must stay: same index in all arrays
    c_tbl      constant text[] := ARRAY['hotel_guests','hotel_guests','hotel_rooms'];
    c_gl_name  constant text[] := ARRAY['hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key'];
    c_gl_def   constant text[] := ARRAY['UNIQUE (doc_id)','UNIQUE (email)','UNIQUE (room_number)'];
    c_pc_name  constant text[] := ARRAY['hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key'];
    c_pc_def   constant text[] := ARRAY['UNIQUE (id_company, doc_id)','UNIQUE (id_company, email)','UNIQUE (id_company, room_number)'];
    i int; def text; n bigint; idx oid; fp0 text; fp1 text; todo int := 0; present boolean[] := ARRAY[false,false,false];
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;

    -- 0. Structure the batch assumes.
    IF to_regclass('public.hotel_guests') IS NULL OR to_regclass('public.hotel_rooms') IS NULL THEN RAISE EXCEPTION 'ABORT: hotel_guests or hotel_rooms not found.'; END IF;

    -- 1. Locks, in the fixed order, BEFORE any precondition is read (rehearsal and apply only).
    IF v_write THEN
        LOCK TABLE public.hotel_guests, public.hotel_rooms IN ACCESS EXCLUSIVE MODE;
    ELSE
        RAISE NOTICE 'H003 dry run: no table lock is taken, so the checks below are a snapshot, not a guarantee.';
    END IF;
    fp0 := pg_temp.h003_fp();

    -- 2. Preconditions (fail-closed).
    FOR i IN 1..3 LOOP
        -- the per-company constraint must exist exactly as H002 created it
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', c_tbl[i])::regclass AND conname = c_pc_name[i] AND contype = 'u';
        IF def IS DISTINCT FROM c_pc_def[i] THEN
            RAISE EXCEPTION 'ABORT: expected per-company constraint % on % with definition "%", found "%". Apply H002 first (or fix the drift); nothing was changed.', c_pc_name[i], c_tbl[i], c_pc_def[i], coalesce(def, 'missing');
        END IF;
        -- the global constraint is present as expected, or already absent; anything else is drift
        SELECT pg_get_constraintdef(oid), conindid INTO def, idx FROM pg_constraint WHERE conrelid = format('public.%I', c_tbl[i])::regclass AND conname = c_gl_name[i] AND contype = 'u';
        IF def IS NULL THEN
            IF to_regclass(format('public.%I', c_gl_name[i])) IS NOT NULL THEN
                RAISE EXCEPTION 'ABORT: a relation named % exists but it is not the expected global unique constraint; nothing was changed.', c_gl_name[i];
            END IF;
        ELSIF def <> c_gl_def[i] THEN
            RAISE EXCEPTION 'ABORT: constraint % exists with a different definition ("%", expected "%"); nothing was changed.', c_gl_name[i], def, c_gl_def[i];
        ELSE
            present[i] := true;
            todo := todo + 1;
            SELECT count(*) INTO n FROM pg_constraint WHERE contype = 'f' AND conindid = idx;
            IF n <> 0 THEN
                RAISE EXCEPTION 'ABORT: % foreign key(s) depend on the index of %; the owner must decide about them first. Nothing was changed.', n, c_gl_name[i];
            END IF;
        END IF;
    END LOOP;
    RAISE NOTICE 'H003 plan: % of 3 global unique constraints to drop.', todo;
    IF todo = 0 THEN
        PERFORM set_config('h003.noop', 'true', true);   -- tells the finalizer to end the transaction without a COMMIT message
        RETURN;
    END IF;
    IF NOT v_write THEN
        RAISE NOTICE 'H003 dry run: preconditions hold; % object change(s) would be made. Nothing was changed.', todo;
        RETURN;
    END IF;

    -- 3. DDL (same order as the arrays above).
    FOR i IN 1..3 LOOP
        IF present[i] THEN EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', c_tbl[i], c_gl_name[i]); END IF;
    END LOOP;

    -- 4. Post-conditions, still inside the transaction.
    FOR i IN 1..3 LOOP
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', c_tbl[i])::regclass AND conname = c_gl_name[i]) THEN RAISE EXCEPTION 'ABORT: % is still present after the drop.', c_gl_name[i]; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', c_tbl[i])::regclass AND conname = c_pc_name[i] AND contype = 'u' AND pg_get_constraintdef(oid) = c_pc_def[i]) THEN
            RAISE EXCEPTION 'ABORT: the per-company constraint % changed during this batch (it must not).', c_pc_name[i];
        END IF;
    END LOOP;
    fp1 := pg_temp.h003_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of hotel_guests or hotel_rooms changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H003: % constraint(s) dropped; the fingerprint of every row of hotel_guests and hotel_rooms is unchanged (%).', todo, fp1;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h003.noop', true), '') = 'true' AS h003_noop \gset
\if :h003_noop
ROLLBACK;
\echo 'H003: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H003 COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H003 REHEARSAL: the full apply path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H003 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
