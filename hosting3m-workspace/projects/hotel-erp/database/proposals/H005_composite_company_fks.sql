-- H005_composite_company_fks.sql  (PROPOSAL, BATCH 3 step 1: not applied anywhere)
-- Binds the child rows of the hotel tables to a parent of the SAME company. Today the single-column foreign keys only check that the parent EXISTS; nothing stops a row of
-- one company from pointing to a room, guest, inspection, expense or ticket of another company. H005 adds, with ADDITIVE changes only:
--   Part a. FIVE unique constraints UNIQUE (id, id_company) on the parents (needed as foreign-key targets; they can never fail, id is already unique):
--           hotel_expenses, hotel_guests, hotel_maintenance_tickets, hotel_room_inspections, hotel_rooms.
--   Part b. EIGHT composite foreign keys (child column, id_company) -> parent (id, id_company), MATCH SIMPLE (a NULL child column still passes), NO ACTION
--           (like the existing hotel foreign keys). SEVEN are created VALID in the same transaction (the tables are tiny and the preconditions below prove zero
--           cross-company rows for them). ONE is created NOT VALID and is NEVER validated by this script: hotel_bookings (room_id, id_company) -> hotel_rooms,
--           because one historical cross-company booking exists (owner decision: it is left as it is; it is never deleted or edited).
-- The existing single-column foreign keys STAY. NOT in this batch: supporting indexes on the child columns, hotel_expenses.room_id (it has no foreign key),
-- hotel_reviews, any workflow or function change, VALIDATE of the not-valid constraint.
--
-- WHAT CHANGES FOR WRITERS (intended): an INSERT, or an UPDATE that changes the key columns, whose parent belongs to another company FAILS with SQLSTATE 23503 and
-- the name of the composite constraint (all contain "_same_company_fkey"). Writers that already use parents of their own company are not affected. An UPDATE of the
-- historical booking that leaves room_id and id_company unchanged still works (a not-valid foreign key is checked only when its key columns change).
--
-- HARD PRECONDITIONS (INSIDE the transaction, fail-closed): H002 and H003 applied; every child column has its existing single-column foreign key to the expected parent;
-- the parents have PRIMARY KEY (id); every id_company is NOT NULL; any object with a name created here is absent or exactly as expected; and THE EXPECTED ALLOWANCE
-- OF CROSS-COMPANY ROWS: the script refuses to apply or rehearse unless  -v allow_bookings_room=<n>  is passed explicitly AND the live count of bookings whose room
-- belongs to another company equals <n>; every other foreign key must have exactly 0 cross-company rows. Any other count aborts and nothing is changed.
--
-- Modes (psql variables)
--   (default)        DRY RUN: checks every precondition and prints the cross-company count of EVERY foreign key. Takes no table lock and writes nothing.
--                    -v allow_bookings_room=<n> is optional here (the dry run says whether the allowance would match).
--   rehearse=true    REHEARSAL: takes the locks and runs the FULL apply path inside the transaction, then ends in ROLLBACK. Needs allow_bookings_room.
--   apply=true       APPLY: the same path, then COMMIT. Needs allow_bookings_room. Cannot be combined with rehearse=true (the script aborts).
--
-- Safety
--   * ONE transaction (READ COMMITTED) with SET LOCAL lock_timeout = '5s' and statement_timeout = '30s': if a table is busy the script gives up instead of waiting.
--   * Lock order is fixed: the seven tables in alphabetical order (ACCESS EXCLUSIVE, ONE statement), taken BEFORE any precondition is read (rehearsal and apply).
--   * Idempotent: an object that already exists exactly as expected is skipped; if everything is applied the script says so and changes nothing.
--   * Data is never touched: a fingerprint (md5 over every row of the seven tables) and a structure fingerprint (columns, constraints and indexes WITHOUT the objects
--     created here) are taken after the locks and compared before the end of the transaction.
-- Rollback: H005_rollback.sql (drops only the objects named like these, never a row). State: H005_state_check.sql. Tests: H005_tests.sql (throwaway database only, ends
-- in ROLLBACK). Procedure: H005_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 [-v allow_bookings_room=<n>] -f H005_composite_company_fks.sql                       (dry run)
--         psql -X -v ON_ERROR_STOP=1 -v allow_bookings_room=<n> -v rehearse=true -f H005_composite_company_fks.sql        (rehearsal, ends in ROLLBACK)
--         psql -X -v ON_ERROR_STOP=1 -v allow_bookings_room=<n> -v apply=true   -f H005_composite_company_fks.sql        (apply, COMMIT)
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
\if :{?allow_bookings_room}
\else
\set allow_bookings_room ''
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h005.apply', :'apply', true) AS apply, set_config('h005.rehearse', :'rehearse', true) AS rehearse,
       set_config('h005.allow', :'allow_bookings_room', true) AS allow, set_config('h005.noop', 'false', true) AS noop;

-- Fingerprint of every row of the seven tables (the batch must leave it unchanged).
CREATE OR REPLACE FUNCTION pg_temp.h005_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE t text; s text; acc text := '';
BEGIN
    FOREACH t IN ARRAY ARRAY['hotel_assets','hotel_bookings','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'] LOOP
        EXECUTE format('SELECT coalesce(string_agg(x::text, %L ORDER BY x::text), %L) FROM public.%I x', '#', '', t) INTO s;
        acc := acc || t || ':' || md5(s) || ';';
    END LOOP;
    RETURN md5(acc);
END $f$;

-- Structure of the seven tables WITHOUT the objects this batch creates (columns, constraints, indexes; no object ids): it must be unchanged.
CREATE OR REPLACE FUNCTION pg_temp.h005_struct() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce(string_agg(x, '#' ORDER BY x), '')) FROM (
    SELECT 'col|' || a.attrelid::regclass::text || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || a.attidentity::text || '|' || a.attgenerated::text
           || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') AS x
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_expenses','public.hotel_guests','public.hotel_maintenance_tickets','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
       AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'con|' || c.conrelid::regclass::text || '|' || c.conname || '|' || pg_get_constraintdef(c.oid) || '|' || c.convalidated::text
      FROM pg_constraint c WHERE c.conrelid = ANY (ARRAY['public.hotel_assets','public.hotel_bookings','public.hotel_expenses','public.hotel_guests','public.hotel_maintenance_tickets','public.hotel_room_inspections','public.hotel_rooms']::regclass[])
       AND c.conname !~ '_same_company_fkey$' AND c.conname !~ '_id_id_company_key$'
    UNION ALL
    SELECT 'idx|' || i.tablename || '|' || i.indexdef FROM pg_indexes i WHERE i.schemaname = 'public'
       AND i.tablename IN ('hotel_assets','hotel_bookings','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms')
       AND i.indexname !~ '_id_id_company_key$') q $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h005.apply')::boolean;
    v_rehearse boolean := current_setting('h005.rehearse')::boolean;
    v_allow_s  text := current_setting('h005.allow');
    v_allow    bigint;
    v_write    boolean;
    -- the five parents and their unique constraints (alphabetical, same index in both arrays)
    u_tbl      constant text[] := ARRAY['hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'];
    u_name     constant text[] := ARRAY['hotel_expenses_id_id_company_key','hotel_guests_id_id_company_key','hotel_maintenance_tickets_id_id_company_key','hotel_room_inspections_id_id_company_key','hotel_rooms_id_id_company_key'];
    -- the eight composite foreign keys (same index in every array); the first one is the only NOT VALID one
    c_key      constant text[] := ARRAY['bookings_room','bookings_guest','inspections_room','assets_room','tickets_room','tickets_inspection','tickets_expense','expenses_ticket'];
    c_child    constant text[] := ARRAY['hotel_bookings','hotel_bookings','hotel_room_inspections','hotel_assets','hotel_maintenance_tickets','hotel_maintenance_tickets','hotel_maintenance_tickets','hotel_expenses'];
    c_col      constant text[] := ARRAY['room_id','guest_id','room_id','current_room_id','room_id','inspection_id','expense_id','maintenance_ticket_id'];
    c_parent   constant text[] := ARRAY['hotel_rooms','hotel_guests','hotel_rooms','hotel_rooms','hotel_rooms','hotel_room_inspections','hotel_expenses','hotel_maintenance_tickets'];
    c_fk       constant text[] := ARRAY['hotel_bookings_room_same_company_fkey','hotel_bookings_guest_same_company_fkey','hotel_room_inspections_room_same_company_fkey','hotel_assets_room_same_company_fkey',
                                        'hotel_maintenance_tickets_room_same_company_fkey','hotel_maintenance_tickets_inspection_same_company_fkey','hotel_maintenance_tickets_expense_same_company_fkey','hotel_expenses_ticket_same_company_fkey'];
    c_valid    constant boolean[] := ARRAY[false,true,true,true,true,true,true,true];
    -- H002 per-company constraints (must exist) and H003 global constraints (must be absent)
    pc_tbl     constant text[] := ARRAY['hotel_guests','hotel_guests','hotel_rooms'];
    pc_name    constant text[] := ARRAY['hotel_guests_company_doc_id_key','hotel_guests_company_email_key','hotel_rooms_company_room_number_key'];
    pc_def     constant text[] := ARRAY['UNIQUE (id_company, doc_id)','UNIQUE (id_company, email)','UNIQUE (id_company, room_number)'];
    gl_name    constant text[] := ARRAY['hotel_guests_doc_id_key','hotel_guests_email_unique','hotel_rooms_room_number_key'];
    i int; t text; def text; n bigint; fp0 text; fp1 text; st0 text; st1 text; v_att smallint; v_nn boolean; v_valid boolean; cnt bigint[] := ARRAY[0,0,0,0,0,0,0,0];
    u_todo int := 0; c_todo int := 0; u_add boolean[] := ARRAY[false,false,false,false,false]; c_add boolean[] := ARRAY[false,false,false,false,false,false,false,false];
    bad text := '';
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;
    IF v_allow_s <> '' THEN
        IF v_allow_s !~ '^[0-9]+$' THEN RAISE EXCEPTION 'ABORT: allow_bookings_room must be a non-negative integer, got "%".', v_allow_s; END IF;
        v_allow := v_allow_s::bigint;
    END IF;
    IF v_write AND v_allow IS NULL THEN
        RAISE EXCEPTION 'ABORT: -v allow_bookings_room=<n> is required to apply or rehearse: pass the number of bookings whose room belongs to another company that you expect (see the dry run). Nothing was changed.';
    END IF;

    -- 0. Structure the batch assumes.
    FOREACH t IN ARRAY ARRAY['hotel_assets','hotel_bookings','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'] LOOP
        IF to_regclass(format('public.%I', t)) IS NULL THEN RAISE EXCEPTION 'ABORT: the table % was not found.', t; END IF;
    END LOOP;

    -- 1. Locks, in the fixed order, BEFORE any precondition is read (rehearsal and apply only).
    IF v_write THEN
        LOCK TABLE public.hotel_assets, public.hotel_bookings, public.hotel_expenses, public.hotel_guests, public.hotel_maintenance_tickets,
                   public.hotel_room_inspections, public.hotel_rooms IN ACCESS EXCLUSIVE MODE;
    ELSE
        RAISE NOTICE 'H005 dry run: no table lock is taken, so the checks below are a snapshot, not a guarantee.';
    END IF;
    fp0 := pg_temp.h005_fp();
    st0 := pg_temp.h005_struct();

    -- 2a. Hard preconditions: H002 and H003 applied.
    FOR i IN 1..3 LOOP
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', pc_tbl[i])::regclass AND conname = pc_name[i] AND contype = 'u';
        IF def IS DISTINCT FROM pc_def[i] THEN
            RAISE EXCEPTION 'ABORT: H002 is not applied: expected the per-company constraint % on % with definition "%", found "%"; nothing was changed.', pc_name[i], pc_tbl[i], pc_def[i], coalesce(def, 'missing');
        END IF;
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = gl_name[i] AND connamespace = 'public'::regnamespace) THEN
            RAISE EXCEPTION 'ABORT: H003 is not applied: the global constraint % still exists; nothing was changed.', gl_name[i];
        END IF;
    END LOOP;

    -- 2b. Parents: primary key on id, id_company NOT NULL; the unique constraints are absent or exactly as expected.
    FOR i IN 1..5 LOOP
        t := u_tbl[i];
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND contype = 'p' AND pg_get_constraintdef(oid) = 'PRIMARY KEY (id)') THEN
            RAISE EXCEPTION 'ABORT: % has no PRIMARY KEY (id); nothing was changed.', t;
        END IF;
        SELECT attnotnull INTO v_nn FROM pg_attribute WHERE attrelid = format('public.%I', t)::regclass AND attname = 'id_company' AND NOT attisdropped;
        IF v_nn IS DISTINCT FROM true THEN RAISE EXCEPTION 'ABORT: id_company on % is missing or nullable (H002 is not applied); nothing was changed.', t; END IF;
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND conname = u_name[i];
        IF def IS NULL THEN
            IF to_regclass(format('public.%I', u_name[i])) IS NOT NULL THEN RAISE EXCEPTION 'ABORT: a relation named % exists but it is not the expected constraint; nothing was changed.', u_name[i]; END IF;
            u_add[i] := true; u_todo := u_todo + 1;
        ELSIF def <> 'UNIQUE (id, id_company)' THEN
            RAISE EXCEPTION 'ABORT: constraint % exists with a different definition ("%"); nothing was changed.', u_name[i], def;
        END IF;
    END LOOP;

    -- 2c. Children: id_company NOT NULL; the existing single-column foreign key exists and is valid; the composite one is absent or exactly as expected.
    FOR i IN 1..8 LOOP
        t := c_child[i];
        SELECT a.attnum, a.attnotnull INTO v_att, v_nn FROM pg_attribute a WHERE a.attrelid = format('public.%I', t)::regclass AND a.attname = 'id_company' AND NOT a.attisdropped;
        IF v_nn IS DISTINCT FROM true THEN RAISE EXCEPTION 'ABORT: id_company on % is missing or nullable (H002 is not applied); nothing was changed.', t; END IF;
        SELECT a.attnum INTO v_att FROM pg_attribute a WHERE a.attrelid = format('public.%I', t)::regclass AND a.attname = c_col[i] AND NOT a.attisdropped;
        IF v_att IS NULL THEN RAISE EXCEPTION 'ABORT: % has no column %; nothing was changed.', t, c_col[i]; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND contype = 'f' AND confrelid = format('public.%I', c_parent[i])::regclass
                         AND conkey = ARRAY[v_att] AND convalidated) THEN
            RAISE EXCEPTION 'ABORT: the existing single-column foreign key from %.% to % is missing or not valid; nothing was changed.', t, c_col[i], c_parent[i];
        END IF;
        SELECT pg_get_constraintdef(oid), convalidated INTO def, v_valid FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND conname = c_fk[i];
        IF def IS NULL THEN
            IF to_regclass(format('public.%I', c_fk[i])) IS NOT NULL THEN RAISE EXCEPTION 'ABORT: a relation named % exists but it is not the expected constraint; nothing was changed.', c_fk[i]; END IF;
            c_add[i] := true; c_todo := c_todo + 1;
        ELSIF replace(def, ' NOT VALID', '') <> format('FOREIGN KEY (%s, id_company) REFERENCES %s(id, id_company)', c_col[i], c_parent[i]) THEN
            RAISE EXCEPTION 'ABORT: constraint % exists with a different definition ("%"); nothing was changed.', c_fk[i], def;
        ELSIF v_valid IS DISTINCT FROM c_valid[i] THEN
            RAISE EXCEPTION 'ABORT: constraint % exists with another validation state (valid=%, expected %); the owner must decide. Nothing was changed.', c_fk[i], v_valid, c_valid[i];
        END IF;
    END LOOP;

    -- 2d. Cross-company rows per foreign key (children whose parent belongs to another company): printed always, enforced against the allowance.
    FOR i IN 1..8 LOOP
        EXECUTE format('SELECT count(*) FROM public.%I c JOIN public.%I p ON p.id = c.%I WHERE c.id_company <> p.id_company', c_child[i], c_parent[i], c_col[i]) INTO n;
        cnt[i] := n;
        RAISE NOTICE 'H005 count: % cross-company rows = %', c_key[i], n;
    END LOOP;
    IF v_allow IS NULL THEN
        RAISE NOTICE 'H005 dry run: no allowance was passed (-v allow_bookings_room=<n>); an apply or rehearsal would refuse to run without it.';
    END IF;
    FOR i IN 1..8 LOOP
        IF i = 1 THEN
            IF v_allow IS NOT NULL AND cnt[i] <> v_allow THEN bad := bad || format(' %s=%s (allowed %s);', c_key[i], cnt[i], v_allow); END IF;
        ELSIF cnt[i] <> 0 THEN
            bad := bad || format(' %s=%s (allowed 0);', c_key[i], cnt[i]);
        END IF;
    END LOOP;
    IF bad <> '' THEN
        RAISE EXCEPTION 'ABORT: unexpected cross-company rows:%. Only the bookings-room count may be non-zero, and it must equal allow_bookings_room. The owner must decide; nothing was changed.', bad;
    END IF;
    IF v_allow IS NOT NULL THEN RAISE NOTICE 'H005 allowance matches: bookings_room = % (allowed %); every other foreign key has 0 cross-company rows.', cnt[1], v_allow; END IF;

    RAISE NOTICE 'H005 plan: % of 5 unique constraints and % of 8 composite foreign keys to add (7 valid, 1 not valid).', u_todo, c_todo;
    IF u_todo = 0 AND c_todo = 0 THEN
        PERFORM set_config('h005.noop', 'true', true);   -- tells the finalizer to end the transaction without a COMMIT message
        RETURN;
    END IF;
    IF NOT v_write THEN
        RAISE NOTICE 'H005 dry run: preconditions hold; % object change(s) would be made. Nothing was changed.', u_todo + c_todo;
        RETURN;
    END IF;

    -- 3. DDL: the unique constraints first (they are the foreign-key targets), then the foreign keys. The not-valid one is NEVER validated here.
    FOR i IN 1..5 LOOP
        IF u_add[i] THEN EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I UNIQUE (id, id_company)', u_tbl[i], u_name[i]); END IF;
    END LOOP;
    FOR i IN 1..8 LOOP
        IF c_add[i] THEN
            EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I, id_company) REFERENCES public.%I (id, id_company)%s',
                           c_child[i], c_fk[i], c_col[i], c_parent[i], CASE WHEN c_valid[i] THEN '' ELSE ' NOT VALID' END);
        END IF;
    END LOOP;

    -- 4. Post-conditions, still inside the transaction.
    FOR i IN 1..5 LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = format('public.%I', u_tbl[i])::regclass AND conname = u_name[i] AND contype = 'u' AND pg_get_constraintdef(oid) = 'UNIQUE (id, id_company)') THEN
            RAISE EXCEPTION 'ABORT: % is missing after the change.', u_name[i];
        END IF;
    END LOOP;
    FOR i IN 1..8 LOOP
        SELECT convalidated INTO v_valid FROM pg_constraint WHERE conrelid = format('public.%I', c_child[i])::regclass AND conname = c_fk[i] AND contype = 'f'
           AND replace(pg_get_constraintdef(oid), ' NOT VALID', '') = format('FOREIGN KEY (%s, id_company) REFERENCES %s(id, id_company)', c_col[i], c_parent[i]);
        IF v_valid IS NULL THEN RAISE EXCEPTION 'ABORT: % is missing or different after the change.', c_fk[i]; END IF;
        IF v_valid IS DISTINCT FROM c_valid[i] THEN RAISE EXCEPTION 'ABORT: % has the wrong validation state after the change (valid=%).', c_fk[i], v_valid; END IF;
    END LOOP;
    fp1 := pg_temp.h005_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of the hotel tables changed during this transaction (fingerprint differs).'; END IF;
    st1 := pg_temp.h005_struct();
    IF st1 IS DISTINCT FROM st0 THEN RAISE EXCEPTION 'ABORT: the existing structure of the hotel tables changed during this transaction.'; END IF;
    RAISE NOTICE 'H005: % unique constraint(s) and % composite foreign key(s) added (the bookings-room one NOT VALID, on purpose); the fingerprint of every row of the seven tables is unchanged (%) and so is their existing structure.', u_todo, c_todo, fp1;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h005.noop', true), '') = 'true' AS h005_noop \gset
\if :h005_noop
ROLLBACK;
\echo 'H005: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H005 COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H005 REHEARSAL: the full apply path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H005 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
