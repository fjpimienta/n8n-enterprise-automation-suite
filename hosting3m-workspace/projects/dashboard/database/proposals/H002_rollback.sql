-- H002_rollback.sql  (PROPOSAL: not applied anywhere)
-- Reverts H002_id_company_constraints.sql: drops exactly the objects that batch created and restores nullability of id_company on the five tables.
-- It never deletes or modifies a row (a fingerprint of every row of the eight hotel tables is compared before the end of the transaction).
--   drops:    the three per-company unique constraints, the seven id_company foreign keys, the five id_company indexes (by name, and only if their definition is exactly
--             the one H002 creates; an object that is not ours is never dropped: the script aborts instead)
--   restores: id_company becomes nullable again on hotel_assets, hotel_bookings, hotel_guests, hotel_room_inspections, hotel_rooms
--   untouched: the three global unique constraints, hotel_maintenance_tickets (including its own foreign key and index), every default, every row.
-- Guard: it aborts if one of the three GLOBAL unique constraints is missing. That means a later batch dropped them, and removing the per-company ones would leave
-- no uniqueness at all. Roll back the later batch first.
-- Warning (not detectable in the database): if a workflow was already changed to use ON CONFLICT (id_company, email), roll that workflow back BEFORE this script,
-- or its guest insert will fail once the per-company constraint is gone.
-- Modes: dry run by default (reports, changes nothing, no table lock); rehearse=true runs the full path and ends in ROLLBACK; apply=true commits.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true] -f H002_rollback.sql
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
SELECT set_config('h002.apply', :'apply', true) AS apply, set_config('h002.rehearse', :'rehearse', true) AS rehearse;

CREATE OR REPLACE FUNCTION pg_temp.h002_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE t text; s text; acc text := '';
BEGIN
    FOREACH t IN ARRAY ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'] LOOP
        EXECUTE format('SELECT coalesce(string_agg(x::text, %L ORDER BY x::text), %L) FROM public.%I x', '#', '', t) INTO s;
        acc := acc || t || ':' || md5(s) || ';';
    END LOOP;
    RETURN md5(acc);
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h002.apply')::boolean;
    v_rehearse boolean := current_setting('h002.rehearse')::boolean;
    v_write    boolean;
    c_all      constant text[] := ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'];
    c_nn       constant text[] := ARRAY['hotel_assets','hotel_bookings','hotel_guests','hotel_room_inspections','hotel_rooms'];
    c_idx      constant text[] := ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_room_inspections'];
    c_fk       constant text[] := ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms'];
    c_uq_tbl   constant text[] := ARRAY['hotel_guests','hotel_guests','hotel_rooms'];
    c_uq_name  constant text[] := ARRAY['hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key'];
    c_uq_cols  constant text[] := ARRAY['id_company, doc_id','id_company, email','id_company, room_number'];
    c_gl_tbl   constant text[] := ARRAY['hotel_guests','hotel_guests','hotel_rooms'];
    c_gl_name  constant text[] := ARRAY['hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key'];
    c_gl_def   constant text[] := ARRAY['UNIQUE (doc_id)','UNIQUE (email)','UNIQUE (room_number)'];
    c_fk_def   constant text := 'FOREIGN KEY (id_company) REFERENCES companys(id_company) ON UPDATE RESTRICT ON DELETE RESTRICT';
    t text; i int; nm text; def text; isnn boolean; fp0 text; fp1 text;
    d_uq int := 0; d_fk int := 0; d_idx int := 0; d_nn int := 0; total int;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;
    FOREACH t IN ARRAY c_all LOOP
        IF to_regclass(format('public.%I', t)) IS NULL THEN RAISE EXCEPTION 'ABORT: table % not found.', t; END IF;
    END LOOP;
    IF v_write THEN
        LOCK TABLE public.companys IN SHARE ROW EXCLUSIVE MODE;
        LOCK TABLE public.hotel_assets, public.hotel_bookings, public.hotel_capital_injections, public.hotel_expenses, public.hotel_guests,
                   public.hotel_maintenance_tickets, public.hotel_room_inspections, public.hotel_rooms IN ACCESS EXCLUSIVE MODE;
    ELSE
        RAISE NOTICE 'H002 rollback dry run: no table lock is taken.';
    END IF;
    fp0 := pg_temp.h002_fp();

    -- Guard: the global unique constraints must still exist exactly as before.
    FOR i IN 1..array_length(c_gl_tbl, 1) LOOP
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', c_gl_tbl[i])::regclass AND conname = c_gl_name[i] AND contype = 'u';
        IF def IS DISTINCT FROM c_gl_def[i] THEN
            RAISE EXCEPTION 'ABORT: the global constraint % is missing or different (%). A later batch changed it; roll that batch back first. Nothing was changed.', c_gl_name[i], coalesce(def, 'missing');
        END IF;
    END LOOP;

    -- Plan: only objects that exist; an object with the expected name but another definition is not ours.
    FOR i IN 1..array_length(c_uq_tbl, 1) LOOP
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', c_uq_tbl[i])::regclass AND conname = c_uq_name[i];
        IF def IS NOT NULL THEN
            IF def <> format('UNIQUE (%s)', c_uq_cols[i]) THEN RAISE EXCEPTION 'ABORT: % is not the constraint H002 created (%); refusing to drop it.', c_uq_name[i], def; END IF;
            d_uq := d_uq + 1;
        END IF;
    END LOOP;
    FOREACH t IN ARRAY c_fk LOOP
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND conname = format('%s_id_company_fkey', t);
        IF def IS NOT NULL THEN
            IF replace(def, ' NOT VALID', '') <> c_fk_def THEN RAISE EXCEPTION 'ABORT: %_id_company_fkey is not the constraint H002 created (%); refusing to drop it.', t, def; END IF;
            d_fk := d_fk + 1;
        END IF;
    END LOOP;
    FOREACH t IN ARRAY c_idx LOOP
        SELECT indexdef INTO def FROM pg_indexes WHERE schemaname = 'public' AND tablename = t AND indexname = format('idx_%s_company', t);
        IF def IS NOT NULL THEN
            IF def <> format('CREATE INDEX idx_%s_company ON public.%s USING btree (id_company)', t, t) THEN RAISE EXCEPTION 'ABORT: idx_%_company is not the index H002 created (%); refusing to drop it.', t, def; END IF;
            d_idx := d_idx + 1;
        END IF;
    END LOOP;
    FOREACH t IN ARRAY c_nn LOOP
        SELECT a.attnotnull INTO isnn FROM pg_attribute a WHERE a.attrelid = format('public.%I', t)::regclass AND a.attname = 'id_company' AND NOT a.attisdropped;
        IF isnn THEN d_nn := d_nn + 1; END IF;
    END LOOP;
    total := d_uq + d_fk + d_idx + d_nn;
    RAISE NOTICE 'H002 rollback plan: drop % of 3 unique constraints, % of 7 foreign keys, % of 5 indexes; make % of 5 columns nullable.', d_uq, d_fk, d_idx, d_nn;
    IF total = 0 THEN
        PERFORM set_config('h002.noop', 'true', true);
        RETURN;
    END IF;
    IF NOT v_write THEN RAISE NOTICE 'H002 rollback dry run: % object change(s) would be made. Nothing was changed.', total; RETURN; END IF;

    -- Reverse order of the batch: unique constraints, foreign keys, indexes, nullability.
    FOR i IN REVERSE array_length(c_uq_tbl, 1)..1 LOOP
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', c_uq_tbl[i])::regclass AND conname = c_uq_name[i]) THEN
            EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', c_uq_tbl[i], c_uq_name[i]);
        END IF;
    END LOOP;
    FOREACH t IN ARRAY c_fk LOOP
        nm := format('%s_id_company_fkey', t);
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND conname = nm) THEN EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', t, nm); END IF;
    END LOOP;
    FOREACH t IN ARRAY c_idx LOOP
        nm := format('idx_%s_company', t);
        IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = nm) THEN EXECUTE format('DROP INDEX public.%I', nm); END IF;
    END LOOP;
    FOREACH t IN ARRAY c_nn LOOP
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN id_company DROP NOT NULL', t);
    END LOOP;

    -- Post-conditions.
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = ANY (c_uq_name)) THEN RAISE EXCEPTION 'ABORT: a per-company unique constraint is still present.'; END IF;
    FOR i IN 1..array_length(c_gl_tbl, 1) LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', c_gl_tbl[i])::regclass AND conname = c_gl_name[i] AND pg_get_constraintdef(oid) = c_gl_def[i]) THEN RAISE EXCEPTION 'ABORT: the global constraint % changed (it must not).', c_gl_name[i]; END IF;
    END LOOP;
    fp1 := pg_temp.h002_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of the hotel tables changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H002 rollback: % object change(s) made; the fingerprint of every row is unchanged (%). No row was deleted or modified.', total, fp1;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h002.noop', true), '') = 'true' AS h002_noop \gset
\if :h002_noop
ROLLBACK;
\echo 'H002 rollback: nothing to roll back, nothing changed'
\elif :apply
COMMIT;
\echo '*** H002 ROLLBACK COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H002 ROLLBACK REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H002 ROLLBACK DRY RUN: rolled back, nothing changed ***'
\endif
\endif
