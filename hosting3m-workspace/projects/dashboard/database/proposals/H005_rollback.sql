-- H005_rollback.sql  (PROPOSAL: not applied anywhere)
-- Reverts H005_composite_company_fks.sql: drops the EIGHT composite foreign keys and then the FIVE unique constraints UNIQUE (id, id_company), and ONLY those objects
-- (identified by their exact names AND definitions; an object with one of these names but another definition aborts the script). It NEVER touches a row and never
-- touches the existing single-column foreign keys, the per-company unique constraints or any default.
-- A unique constraint is dropped only if no foreign key OTHER than the eight dropped here depends on it; otherwise the script aborts and changes nothing (the owner decides).
-- Idempotent: if none of the thirteen objects exists the script says so and changes nothing. From a partial state it drops what exists.
-- After the rollback a row may again point to a parent of another company (the single-column foreign keys check only that the parent exists), exactly as before H005.
-- Modes: dry run by default (reports, changes nothing, no table lock); rehearse=true runs the full path and ends in ROLLBACK; apply=true commits.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true] -f H005_rollback.sql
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
SELECT set_config('h005.apply', :'apply', true) AS apply, set_config('h005.rehearse', :'rehearse', true) AS rehearse, set_config('h005.noop', 'false', true) AS noop;

CREATE OR REPLACE FUNCTION pg_temp.h005_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE t text; s text; acc text := '';
BEGIN
    FOREACH t IN ARRAY ARRAY['hotel_assets','hotel_bookings','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'] LOOP
        EXECUTE format('SELECT coalesce(string_agg(x::text, %L ORDER BY x::text), %L) FROM public.%I x', '#', '', t) INTO s;
        acc := acc || t || ':' || md5(s) || ';';
    END LOOP;
    RETURN md5(acc);
END $f$;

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
    v_write    boolean;
    u_tbl      constant text[] := ARRAY['hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'];
    u_name     constant text[] := ARRAY['hotel_expenses_id_id_company_key','hotel_guests_id_id_company_key','hotel_maintenance_tickets_id_id_company_key','hotel_room_inspections_id_id_company_key','hotel_rooms_id_id_company_key'];
    c_child    constant text[] := ARRAY['hotel_bookings','hotel_bookings','hotel_room_inspections','hotel_assets','hotel_maintenance_tickets','hotel_maintenance_tickets','hotel_maintenance_tickets','hotel_expenses'];
    c_col      constant text[] := ARRAY['room_id','guest_id','room_id','current_room_id','room_id','inspection_id','expense_id','maintenance_ticket_id'];
    c_parent   constant text[] := ARRAY['hotel_rooms','hotel_guests','hotel_rooms','hotel_rooms','hotel_rooms','hotel_room_inspections','hotel_expenses','hotel_maintenance_tickets'];
    c_fk       constant text[] := ARRAY['hotel_bookings_room_same_company_fkey','hotel_bookings_guest_same_company_fkey','hotel_room_inspections_room_same_company_fkey','hotel_assets_room_same_company_fkey',
                                        'hotel_maintenance_tickets_room_same_company_fkey','hotel_maintenance_tickets_inspection_same_company_fkey','hotel_maintenance_tickets_expense_same_company_fkey','hotel_expenses_ticket_same_company_fkey'];
    i int; t text; def text; n bigint; idx oid; fp0 text; fp1 text; st0 text; st1 text; u_todo int := 0; c_todo int := 0;
    u_has boolean[] := ARRAY[false,false,false,false,false]; c_has boolean[] := ARRAY[false,false,false,false,false,false,false,false];
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;
    FOREACH t IN ARRAY ARRAY['hotel_assets','hotel_bookings','hotel_expenses','hotel_guests','hotel_maintenance_tickets','hotel_room_inspections','hotel_rooms'] LOOP
        IF to_regclass(format('public.%I', t)) IS NULL THEN RAISE EXCEPTION 'ABORT: the table % was not found.', t; END IF;
    END LOOP;
    IF v_write THEN
        LOCK TABLE public.hotel_assets, public.hotel_bookings, public.hotel_expenses, public.hotel_guests, public.hotel_maintenance_tickets,
                   public.hotel_room_inspections, public.hotel_rooms IN ACCESS EXCLUSIVE MODE;
    ELSE
        RAISE NOTICE 'H005 rollback dry run: no table lock is taken, so the checks below are a snapshot, not a guarantee.';
    END IF;
    fp0 := pg_temp.h005_fp();
    st0 := pg_temp.h005_struct();

    FOR i IN 1..8 LOOP
        SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = format('public.%I', c_child[i])::regclass AND conname = c_fk[i];
        IF def IS NULL THEN
            CONTINUE;
        ELSIF replace(def, ' NOT VALID', '') <> format('FOREIGN KEY (%s, id_company) REFERENCES %s(id, id_company)', c_col[i], c_parent[i]) THEN
            RAISE EXCEPTION 'ABORT: constraint % exists with a different definition ("%"); it is not the one H005 created. Nothing was changed.', c_fk[i], def;
        END IF;
        c_has[i] := true; c_todo := c_todo + 1;
    END LOOP;
    FOR i IN 1..5 LOOP
        SELECT pg_get_constraintdef(oid), conindid INTO def, idx FROM pg_constraint WHERE conrelid = format('public.%I', u_tbl[i])::regclass AND conname = u_name[i];
        IF def IS NULL THEN
            CONTINUE;
        ELSIF def <> 'UNIQUE (id, id_company)' THEN
            RAISE EXCEPTION 'ABORT: constraint % exists with a different definition ("%"); it is not the one H005 created. Nothing was changed.', u_name[i], def;
        END IF;
        SELECT count(*) INTO n FROM pg_constraint WHERE contype = 'f' AND conindid = idx AND conname <> ALL (c_fk);
        IF n <> 0 THEN
            RAISE EXCEPTION 'ABORT: % foreign key(s) other than the eight of H005 depend on %; the owner must decide about them first. Nothing was changed.', n, u_name[i];
        END IF;
        u_has[i] := true; u_todo := u_todo + 1;
    END LOOP;
    RAISE NOTICE 'H005 rollback plan: drop % of 8 composite foreign keys and % of 5 unique constraints.', c_todo, u_todo;
    IF c_todo = 0 AND u_todo = 0 THEN
        PERFORM set_config('h005.noop', 'true', true);
        RETURN;
    END IF;
    IF NOT v_write THEN
        RAISE NOTICE 'H005 rollback dry run: preconditions hold; % object change(s) would be made. Nothing was changed.', c_todo + u_todo;
        RETURN;
    END IF;

    FOR i IN 1..8 LOOP
        IF c_has[i] THEN EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', c_child[i], c_fk[i]); END IF;
    END LOOP;
    FOR i IN 1..5 LOOP
        IF u_has[i] THEN EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', u_tbl[i], u_name[i]); END IF;
    END LOOP;

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = ANY (c_fk) OR conname = ANY (u_name)) THEN RAISE EXCEPTION 'ABORT: an H005 object is still present after the rollback.'; END IF;
    fp1 := pg_temp.h005_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of the hotel tables changed during this transaction (fingerprint differs).'; END IF;
    st1 := pg_temp.h005_struct();
    IF st1 IS DISTINCT FROM st0 THEN RAISE EXCEPTION 'ABORT: the existing structure of the hotel tables changed during this transaction.'; END IF;
    RAISE NOTICE 'H005 rollback: % composite foreign key(s) and % unique constraint(s) dropped; the fingerprint of every row of the seven tables is unchanged (%). No row was modified.', c_todo, u_todo, fp1;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h005.noop', true), '') = 'true' AS h005_noop \gset
\if :h005_noop
ROLLBACK;
\echo 'H005 rollback: none of the H005 objects exists, nothing changed'
\elif :apply
COMMIT;
\echo '*** H005 ROLLBACK COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H005 ROLLBACK REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H005 ROLLBACK DRY RUN: rolled back, nothing changed ***'
\endif
\endif
