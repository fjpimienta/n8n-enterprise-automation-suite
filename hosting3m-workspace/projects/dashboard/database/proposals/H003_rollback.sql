-- H003_rollback.sql  (PROPOSAL: not applied anywhere)
-- Reverts H003_drop_global_guest_room_uniques.sql: recreates the three GLOBAL unique constraints
--     hotel_rooms_room_number_key   UNIQUE (room_number)
--     hotel_guests_email_unique     UNIQUE (email)
--     hotel_guests_doc_id_key       UNIQUE (doc_id)
-- but ONLY if a duplicate check INSIDE the transaction returns zero for each of them. If a duplicate exists (the same room number, e-mail or document id in
-- two companies, which H003 made possible), the script ABORTS, changes nothing and tells the owner to decide. It NEVER deletes, merges, renumbers or modifies a row.
-- The per-company constraints are not touched. Idempotent: if the three global constraints already exist, it says so and changes nothing.
-- Warning (not detectable in the database): if a workflow depends on the per-company constraint (ON CONFLICT (id_company, email)), that still works after this
-- rollback, because the per-company constraint remains. A writer that was changed to rely on the GLOBAL being absent does not exist.
-- Modes: dry run by default (reports, changes nothing, no table lock); rehearse=true runs the full path and ends in ROLLBACK; apply=true commits.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true] -f H003_rollback.sql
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
    c_tbl      constant text[] := ARRAY['hotel_guests','hotel_guests','hotel_rooms'];
    c_col      constant text[] := ARRAY['doc_id','email','room_number'];
    c_gl_name  constant text[] := ARRAY['hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key'];
    c_gl_def   constant text[] := ARRAY['UNIQUE (doc_id)','UNIQUE (email)','UNIQUE (room_number)'];
    c_pc_name  constant text[] := ARRAY['hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key'];
    c_pc_def   constant text[] := ARRAY['UNIQUE (id_company, doc_id)','UNIQUE (id_company, email)','UNIQUE (id_company, room_number)'];
    i int; def text; n bigint; fp0 text; fp1 text; todo int := 0; missing boolean[] := ARRAY[false,false,false];
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;
    IF to_regclass('public.hotel_guests') IS NULL OR to_regclass('public.hotel_rooms') IS NULL THEN RAISE EXCEPTION 'ABORT: hotel_guests or hotel_rooms not found.'; END IF;
    IF v_write THEN
        LOCK TABLE public.hotel_guests, public.hotel_rooms IN ACCESS EXCLUSIVE MODE;
    ELSE
        RAISE NOTICE 'H003 rollback dry run: no table lock is taken.';
    END IF;
    fp0 := pg_temp.h003_fp();

    FOR i IN 1..3 LOOP
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', c_tbl[i])::regclass AND conname = c_pc_name[i] AND contype = 'u';
        IF def IS DISTINCT FROM c_pc_def[i] THEN
            RAISE EXCEPTION 'ABORT: the per-company constraint % is missing or different ("%"); the rollback only restores the global ones next to it. Nothing was changed.', c_pc_name[i], coalesce(def, 'missing');
        END IF;
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', c_tbl[i])::regclass AND conname = c_gl_name[i];
        IF def IS NULL THEN
            IF to_regclass(format('public.%I', c_gl_name[i])) IS NOT NULL THEN
                RAISE EXCEPTION 'ABORT: a relation named % exists but it is not the global unique constraint; nothing was changed.', c_gl_name[i];
            END IF;
            missing[i] := true; todo := todo + 1;
        ELSIF def <> c_gl_def[i] THEN
            RAISE EXCEPTION 'ABORT: % exists with a different definition ("%"); refusing to touch it. Nothing was changed.', c_gl_name[i], def;
        END IF;
    END LOOP;
    RAISE NOTICE 'H003 rollback plan: recreate % of 3 global unique constraints.', todo;
    IF todo = 0 THEN
        PERFORM set_config('h003.noop', 'true', true);
        RETURN;
    END IF;

    -- Duplicate check INSIDE the transaction (with the locks held in rehearsal and apply). A single duplicate aborts: nothing is deleted or merged here.
    FOR i IN 1..3 LOOP
        IF missing[i] THEN
            EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM public.%I WHERE %I IS NOT NULL GROUP BY %I HAVING count(*) > 1) d', c_tbl[i], c_col[i], c_col[i]) INTO n;
            IF n <> 0 THEN
                RAISE EXCEPTION 'ABORT: % duplicate group(s) of % in %: recreating % would fail. The owner must decide what to do with them (rows are never deleted or merged by this script). Nothing was changed.', n, c_col[i], c_tbl[i], c_gl_name[i];
            END IF;
        END IF;
    END LOOP;
    IF NOT v_write THEN
        RAISE NOTICE 'H003 rollback dry run: no duplicate; % constraint(s) would be recreated. Nothing was changed.', todo;
        RETURN;
    END IF;

    FOR i IN 1..3 LOOP
        IF missing[i] THEN EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I UNIQUE (%I)', c_tbl[i], c_gl_name[i], c_col[i]); END IF;
    END LOOP;

    FOR i IN 1..3 LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', c_tbl[i])::regclass AND conname = c_gl_name[i] AND contype = 'u' AND pg_get_constraintdef(oid) = c_gl_def[i]) THEN
            RAISE EXCEPTION 'ABORT: % is missing after the rollback.', c_gl_name[i];
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', c_tbl[i])::regclass AND conname = c_pc_name[i] AND pg_get_constraintdef(oid) = c_pc_def[i]) THEN
            RAISE EXCEPTION 'ABORT: the per-company constraint % changed (it must not).', c_pc_name[i];
        END IF;
    END LOOP;
    fp1 := pg_temp.h003_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of hotel_guests or hotel_rooms changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H003 rollback: % constraint(s) recreated; the fingerprint of every row of hotel_guests and hotel_rooms is unchanged (%). No row was deleted or modified.', todo, fp1;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h003.noop', true), '') = 'true' AS h003_noop \gset
\if :h003_noop
ROLLBACK;
\echo 'H003 rollback: the global constraints already exist, nothing changed'
\elif :apply
COMMIT;
\echo '*** H003 ROLLBACK COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H003 ROLLBACK REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H003 ROLLBACK DRY RUN: rolled back, nothing changed ***'
\endif
\endif
