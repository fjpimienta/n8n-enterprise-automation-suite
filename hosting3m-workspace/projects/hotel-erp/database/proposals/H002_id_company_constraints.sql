-- H002_id_company_constraints.sql  (PROPOSAL, BATCH 1: not applied anywhere)
-- Hardens the tenant column of the hotel tables with ADDITIVE changes only: no existing constraint is dropped or replaced, no default is removed, no row is
-- changed. No existing VALID write is affected. Writes that send a NULL id_company (after part a) or a non-existent company (after part c) START FAILING: that is
-- the purpose of the batch. The live data and the 14-day error baseline reported by the owner say that no writer does either today.
--   Part a. SET NOT NULL on id_company: hotel_assets, hotel_bookings, hotel_guests, hotel_room_inspections, hotel_rooms.
--   Part b. Plain index on id_company where it is missing: hotel_assets, hotel_bookings, hotel_capital_injections, hotel_expenses, hotel_room_inspections.
--   Part c. Foreign key id_company -> companys(id_company), ON UPDATE RESTRICT ON DELETE RESTRICT, added NOT VALID and then VALIDATEd, on the seven tables that lack one
--           (hotel_assets, hotel_bookings, hotel_capital_injections, hotel_expenses, hotel_guests, hotel_room_inspections, hotel_rooms). hotel_maintenance_tickets already has one.
--   Part d. Per-company UNIQUE constraints NEXT TO the existing global ones (which stay): (id_company, room_number) on hotel_rooms, (id_company, email) and
--           (id_company, doc_id) on hotel_guests.
-- NOT in this batch: DROP DEFAULT, dropping the global unique constraints, any workflow or function change, composite foreign keys, hotel_reviews, v5/v6 changes.
--
-- Modes (psql variables)
--   (default)        DRY RUN: checks every precondition and reports what it would do. Takes no table lock and writes nothing.
--   rehearse=true    REHEARSAL: takes the locks and runs the FULL apply path inside the transaction, then ends in ROLLBACK.
--   apply=true       APPLY: the same path, then COMMIT. Cannot be combined with rehearse=true (the script aborts).
--
-- Safety
--   * ONE transaction (READ COMMITTED) with SET LOCAL lock_timeout = '5s' and statement_timeout = '30s': if a table is busy the script gives up instead of waiting.
--   * Lock order is fixed: companys (SHARE ROW EXCLUSIVE, needed by the foreign keys; readers are not blocked), then the eight hotel tables in alphabetical order
--     (ACCESS EXCLUSIVE) in ONE statement, BEFORE any precondition is read. Holding the locks closes the gap between "checked" and "changed", and a fixed order
--     cannot form a lock cycle with itself. With tables this small the locks are held for milliseconds.
--   * Preconditions are checked INSIDE the transaction, fail-closed: 0 NULL id_company, 0 orphan id_company, 0 per-company duplicates, the expected current objects
--     present with the expected definitions (the three global unique constraints, the tickets foreign key), and any object this batch would create either absent or
--     already exactly as expected. Anything else aborts and nothing is changed.
--   * Idempotent: an object that already exists exactly as expected is skipped; if everything is applied the script says so and changes nothing.
--   * Data is never read for change: a fingerprint (md5 over every row of the eight tables) is taken after the locks and compared before COMMIT/ROLLBACK.
--   * Nothing is deleted, no row is updated, no id is reassigned.
-- Rollback: H002_rollback.sql. State: H002_state_check.sql. Tests: H002_tests.sql (throwaway database only, ends in ROLLBACK). Procedure: H002_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 -f H002_id_company_constraints.sql                      (dry run)
--         psql -X -v ON_ERROR_STOP=1 -v rehearse=true -f H002_id_company_constraints.sql      (rehearsal, ends in ROLLBACK)
--         psql -X -v ON_ERROR_STOP=1 -v apply=true   -f H002_id_company_constraints.sql      (apply, COMMIT)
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

-- Fingerprint of every row of the eight hotel tables (the batch must leave it unchanged).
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
    -- Fixed, alphabetical order. Every loop below walks these arrays in this order.
    c_all      constant text[] := ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'];
    c_nn       constant text[] := ARRAY['hotel_assets','hotel_bookings','hotel_guests','hotel_room_inspections','hotel_rooms'];
    c_idx      constant text[] := ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_room_inspections'];
    c_fk       constant text[] := ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms'];
    -- new unique constraints: table | name | columns
    c_uq_tbl   constant text[] := ARRAY['hotel_guests','hotel_guests','hotel_rooms'];
    c_uq_name  constant text[] := ARRAY['hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key'];
    c_uq_cols  constant text[] := ARRAY['id_company, doc_id','id_company, email','id_company, room_number'];
    -- existing global constraints that must still be there (the batch leaves them alone)
    c_gl_tbl   constant text[] := ARRAY['hotel_guests','hotel_guests','hotel_rooms'];
    c_gl_name  constant text[] := ARRAY['hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key'];
    c_gl_def   constant text[] := ARRAY['UNIQUE (doc_id)','UNIQUE (email)','UNIQUE (room_number)'];
    c_fk_def   constant text := 'FOREIGN KEY (id_company) REFERENCES companys(id_company) ON UPDATE RESTRICT ON DELETE RESTRICT';
    t text; n bigint; i int; nm text; def text; valid boolean; isnn boolean; rel regclass; fp0 text; fp1 text;
    todo_a int := 0; todo_b int := 0; todo_c int := 0; todo_d int := 0; todo_total int;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;

    -- 0. Structure the batch assumes.
    IF to_regclass('public.companys') IS NULL THEN RAISE EXCEPTION 'ABORT: table companys not found.'; END IF;
    FOREACH t IN ARRAY c_all LOOP
        IF to_regclass(format('public.%I', t)) IS NULL THEN RAISE EXCEPTION 'ABORT: table % not found.', t; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = format('public.%I', t)::regclass AND attname = 'id_company' AND NOT attisdropped AND atttypid = 'int4'::regtype) THEN
            RAISE EXCEPTION 'ABORT: % has no integer column id_company.', t;
        END IF;
    END LOOP;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.companys'::regclass AND contype = 'p' AND pg_get_constraintdef(oid) = 'PRIMARY KEY (id_company)') THEN
        RAISE EXCEPTION 'ABORT: companys has no PRIMARY KEY (id_company).';
    END IF;

    -- 1. Locks, in the fixed order, BEFORE any precondition is read (rehearsal and apply only).
    IF v_write THEN
        LOCK TABLE public.companys IN SHARE ROW EXCLUSIVE MODE;
        LOCK TABLE public.hotel_assets, public.hotel_bookings, public.hotel_capital_injections, public.hotel_expenses, public.hotel_guests,
                   public.hotel_maintenance_tickets, public.hotel_room_inspections, public.hotel_rooms IN ACCESS EXCLUSIVE MODE;
    ELSE
        RAISE NOTICE 'H002 dry run: no table lock is taken, so the checks below are a snapshot, not a guarantee.';
    END IF;
    fp0 := pg_temp.h002_fp();

    -- 2. Data preconditions (fail-closed).
    FOREACH t IN ARRAY c_all LOOP
        EXECUTE format('SELECT count(*) FROM public.%I WHERE id_company IS NULL', t) INTO n;
        IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % row(s) of % have NULL id_company. Nothing was changed; fix them in a separate reviewed step (never delete).', n, t; END IF;
        EXECUTE format('SELECT count(*) FROM public.%I x WHERE NOT EXISTS (SELECT 1 FROM public.companys c WHERE c.id_company = x.id_company)', t) INTO n;
        IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % row(s) of % point to a company that does not exist (orphan id_company). Nothing was changed.', n, t; END IF;
    END LOOP;
    FOR i IN 1..array_length(c_uq_tbl, 1) LOOP
        EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM public.%I WHERE %s GROUP BY %s HAVING count(*) > 1) d',
                       c_uq_tbl[i], (SELECT string_agg(format('%I IS NOT NULL', trim(x)), ' AND ') FROM unnest(string_to_array(c_uq_cols[i], ',')) x), c_uq_cols[i]) INTO n;
        IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % duplicate group(s) of (%) in %: the per-company unique constraint would fail. Nothing was changed.', n, c_uq_cols[i], c_uq_tbl[i]; END IF;
    END LOOP;

    -- 3. Structural preconditions: what must already exist, untouched.
    FOR i IN 1..array_length(c_gl_tbl, 1) LOOP
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', c_gl_tbl[i])::regclass AND conname = c_gl_name[i] AND contype = 'u';
        IF def IS DISTINCT FROM c_gl_def[i] THEN
            RAISE EXCEPTION 'ABORT: expected global constraint % on % with definition "%", found "%". The live structure differs from the assumption; nothing was changed.', c_gl_name[i], c_gl_tbl[i], c_gl_def[i], coalesce(def, 'missing');
        END IF;
    END LOOP;
    SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = 'public.hotel_maintenance_tickets'::regclass AND conname = 'hotel_maintenance_tickets_id_company_fkey' AND contype = 'f';
    IF def IS NULL OR def NOT LIKE 'FOREIGN KEY (id_company) REFERENCES companys(id_company)%' THEN
        RAISE EXCEPTION 'ABORT: the existing foreign key hotel_maintenance_tickets_id_company_fkey is missing or different (%).', coalesce(def, 'missing');
    END IF;

    -- 4. Plan: for each object, absent (to create), present exactly as expected (skip), or present but different (abort).
    FOREACH t IN ARRAY c_nn LOOP     -- part a
        SELECT a.attnotnull INTO isnn FROM pg_attribute a WHERE a.attrelid = format('public.%I', t)::regclass AND a.attname = 'id_company' AND NOT a.attisdropped;
        IF NOT isnn THEN todo_a := todo_a + 1; END IF;
    END LOOP;
    FOREACH t IN ARRAY c_idx LOOP    -- part b
        nm := format('idx_%s_company', t);
        SELECT indexdef INTO def FROM pg_indexes WHERE schemaname = 'public' AND tablename = t AND indexname = nm;
        IF def IS NULL THEN
            IF to_regclass(format('public.%I', nm)) IS NOT NULL THEN RAISE EXCEPTION 'ABORT: a relation named % already exists and is not the expected index on %.', nm, t; END IF;
            todo_b := todo_b + 1;
        ELSIF def <> format('CREATE INDEX %s ON public.%s USING btree (id_company)', nm, t) THEN
            RAISE EXCEPTION 'ABORT: index % exists with a different definition (%).', nm, def;
        END IF;
    END LOOP;
    FOREACH t IN ARRAY c_fk LOOP     -- part c
        nm := format('%s_id_company_fkey', t);
        SELECT pg_get_constraintdef(oid), convalidated INTO def, valid FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND conname = nm AND contype = 'f';
        IF def IS NULL THEN
            IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND contype = 'f' AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = format('public.%I', t)::regclass AND attname = 'id_company')]::int2[]) THEN
                RAISE EXCEPTION 'ABORT: % already has a foreign key on id_company under another name; refusing to add a second one.', t;
            END IF;
            todo_c := todo_c + 1;
        ELSIF replace(def, ' NOT VALID', '') <> c_fk_def THEN
            RAISE EXCEPTION 'ABORT: foreign key % exists with a different definition (%).', nm, def;
        ELSIF NOT valid THEN
            todo_c := todo_c + 1;    -- exists as NOT VALID (interrupted earlier): this run validates it
        END IF;
    END LOOP;
    FOR i IN 1..array_length(c_uq_tbl, 1) LOOP   -- part d
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', c_uq_tbl[i])::regclass AND conname = c_uq_name[i] AND contype = 'u';
        IF def IS NULL THEN
            IF to_regclass(format('public.%I', c_uq_name[i])) IS NOT NULL THEN RAISE EXCEPTION 'ABORT: a relation named % already exists and is not the expected constraint.', c_uq_name[i]; END IF;
            todo_d := todo_d + 1;
        ELSIF def <> format('UNIQUE (%s)', c_uq_cols[i]) THEN
            RAISE EXCEPTION 'ABORT: constraint % exists with a different definition (%).', c_uq_name[i], def;
        END IF;
    END LOOP;
    todo_total := todo_a + todo_b + todo_c + todo_d;
    RAISE NOTICE 'H002 plan: part a (NOT NULL) % of 5 to do; part b (indexes) % of 5; part c (foreign keys) % of 7; part d (per-company unique) % of 3.', todo_a, todo_b, todo_c, todo_d;
    IF todo_total = 0 THEN
        PERFORM set_config('h002.noop', 'true', true);   -- tells the finalizer below to end the transaction without a COMMIT message
        RETURN;
    END IF;
    IF NOT v_write THEN
        RAISE NOTICE 'H002 dry run: preconditions hold; % object change(s) would be made. Nothing was changed.', todo_total;
        RETURN;
    END IF;

    -- 5. DDL, part by part, tables in the fixed order.
    FOREACH t IN ARRAY c_nn LOOP
        SELECT a.attnotnull INTO isnn FROM pg_attribute a WHERE a.attrelid = format('public.%I', t)::regclass AND a.attname = 'id_company' AND NOT a.attisdropped;
        IF NOT isnn THEN EXECUTE format('ALTER TABLE public.%I ALTER COLUMN id_company SET NOT NULL', t); END IF;
    END LOOP;
    FOREACH t IN ARRAY c_idx LOOP
        nm := format('idx_%s_company', t);
        IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = nm) THEN EXECUTE format('CREATE INDEX %I ON public.%I USING btree (id_company)', nm, t); END IF;
    END LOOP;
    FOREACH t IN ARRAY c_fk LOOP
        nm := format('%s_id_company_fkey', t);
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND conname = nm) THEN
            EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (id_company) REFERENCES public.companys(id_company) ON UPDATE RESTRICT ON DELETE RESTRICT NOT VALID', t, nm);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND conname = nm AND NOT convalidated) THEN
            EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', t, nm);
        END IF;
    END LOOP;
    FOR i IN 1..array_length(c_uq_tbl, 1) LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', c_uq_tbl[i])::regclass AND conname = c_uq_name[i]) THEN
            EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I UNIQUE (%s)', c_uq_tbl[i], c_uq_name[i], c_uq_cols[i]);
        END IF;
    END LOOP;

    -- 6. Post-conditions, still inside the transaction.
    FOREACH t IN ARRAY c_nn LOOP
        IF NOT (SELECT a.attnotnull FROM pg_attribute a WHERE a.attrelid = format('public.%I', t)::regclass AND a.attname = 'id_company' AND NOT a.attisdropped) THEN RAISE EXCEPTION 'ABORT: % is still nullable after part a.', t; END IF;
    END LOOP;
    FOREACH t IN ARRAY c_idx LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = t AND indexname = format('idx_%s_company', t)) THEN RAISE EXCEPTION 'ABORT: index missing on % after part b.', t; END IF;
    END LOOP;
    FOREACH t IN ARRAY c_fk LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND conname = format('%s_id_company_fkey', t) AND convalidated
                       AND replace(pg_get_constraintdef(oid), ' NOT VALID', '') = c_fk_def) THEN RAISE EXCEPTION 'ABORT: validated foreign key missing on % after part c.', t; END IF;
    END LOOP;
    FOR i IN 1..array_length(c_uq_tbl, 1) LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', c_uq_tbl[i])::regclass AND conname = c_uq_name[i] AND contype = 'u' AND pg_get_constraintdef(oid) = format('UNIQUE (%s)', c_uq_cols[i])) THEN
            RAISE EXCEPTION 'ABORT: unique constraint % missing after part d.', c_uq_name[i];
        END IF;
    END LOOP;
    FOR i IN 1..array_length(c_gl_tbl, 1) LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', c_gl_tbl[i])::regclass AND conname = c_gl_name[i] AND pg_get_constraintdef(oid) = c_gl_def[i]) THEN
            RAISE EXCEPTION 'ABORT: the global constraint % changed during this batch (it must not).', c_gl_name[i];
        END IF;
    END LOOP;
    fp1 := pg_temp.h002_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of the hotel tables changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H002: % object change(s) made; the fingerprint of every row of the eight hotel tables is unchanged (%).', todo_total, fp1;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h002.noop', true), '') = 'true' AS h002_noop \gset
\if :h002_noop
ROLLBACK;
\echo 'H002: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H002 COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H002 REHEARSAL: the full apply path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H002 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
