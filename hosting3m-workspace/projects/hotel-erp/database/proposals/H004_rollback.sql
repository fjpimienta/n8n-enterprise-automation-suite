-- H004_rollback.sql  (PROPOSAL: not applied anywhere)
-- Reverts H004_drop_id_company_defaults.sql: restores DEFAULT 1 on id_company of the seven hotel tables
--     hotel_assets, hotel_bookings, hotel_capital_injections, hotel_expenses, hotel_guests, hotel_room_inspections, hotel_rooms.
-- It changes nothing else and NEVER touches a row. Rows that were inserted between H004 and its rollback keep the company they were written with.
-- After the rollback, a writer that omits id_company receives the company 1 again, exactly as before H004.
-- Preconditions (INSIDE the transaction, fail-closed): the tables and their id_company column exist and are NOT NULL; per table the default is absent (it is restored)
-- or already exactly 1 (skipped, idempotent); any other default aborts. No trigger or rule check is needed here because nothing is dropped.
-- Idempotent: if all seven defaults already exist the script says so and changes nothing.
-- Modes: dry run by default (reports, changes nothing, no table lock); rehearse=true runs the full path and ends in ROLLBACK; apply=true commits.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true] -f H004_rollback.sql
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

CREATE OR REPLACE FUNCTION pg_temp.h004_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE t text; s text; acc text := '';
BEGIN
    FOREACH t IN ARRAY ARRAY['hotel_assets','hotel_bookings','hotel_capital_injections','hotel_expenses','hotel_guests','hotel_room_inspections','hotel_rooms'] LOOP
        EXECUTE format('SELECT coalesce(string_agg(x::text, %L ORDER BY x::text), %L) FROM public.%I x', '#', '', t) INTO s;
        acc := acc || t || ':' || md5(s) || ';';
    END LOOP;
    RETURN md5(acc);
END $f$;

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
    i int; t text; def text; fp0 text; fp1 text; st0 text; st1 text; todo int := 0; v_att smallint; v_nn boolean; missing boolean[] := ARRAY[false,false,false,false,false,false,false];
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;
    FOREACH t IN ARRAY c_tbl LOOP
        IF to_regclass(format('public.%I', t)) IS NULL THEN RAISE EXCEPTION 'ABORT: the table % was not found.', t; END IF;
    END LOOP;
    IF v_write THEN
        LOCK TABLE public.hotel_assets, public.hotel_bookings, public.hotel_capital_injections, public.hotel_expenses, public.hotel_guests,
                   public.hotel_room_inspections, public.hotel_rooms IN ACCESS EXCLUSIVE MODE;
    ELSE
        RAISE NOTICE 'H004 rollback dry run: no table lock is taken, so the checks below are a snapshot, not a guarantee.';
    END IF;
    fp0 := pg_temp.h004_fp();
    st0 := pg_temp.h004_struct();

    FOR i IN 1..7 LOOP
        t := c_tbl[i];
        SELECT a.attnum, a.attnotnull INTO v_att, v_nn FROM pg_attribute a WHERE a.attrelid = format('public.%I', t)::regclass AND a.attname = 'id_company' AND NOT a.attisdropped;
        IF v_att IS NULL THEN RAISE EXCEPTION 'ABORT: % has no id_company column; nothing was changed.', t; END IF;
        IF NOT v_nn THEN RAISE EXCEPTION 'ABORT: id_company on % is nullable (H002 is not applied or was rolled back); nothing was changed.', t; END IF;
        SELECT pg_get_expr(d.adbin, d.adrelid) INTO def FROM pg_attrdef d WHERE d.adrelid = format('public.%I', t)::regclass AND d.adnum = v_att;
        IF def IS NULL THEN
            missing[i] := true;
            todo := todo + 1;
        ELSIF def <> '1' THEN
            RAISE EXCEPTION 'ABORT: the default of id_company on % is "%" (a different default than "1"); the owner must decide. Nothing was changed.', t, def;
        END IF;
    END LOOP;
    RAISE NOTICE 'H004 rollback plan: restore DEFAULT 1 on % of 7 tables.', todo;
    IF todo = 0 THEN
        PERFORM set_config('h004.noop', 'true', true);
        RETURN;
    END IF;
    IF NOT v_write THEN
        RAISE NOTICE 'H004 rollback dry run: preconditions hold; % object change(s) would be made. Nothing was changed.', todo;
        RETURN;
    END IF;

    FOR i IN 1..7 LOOP
        IF missing[i] THEN EXECUTE format('ALTER TABLE public.%I ALTER COLUMN id_company SET DEFAULT 1', c_tbl[i]); END IF;
    END LOOP;

    FOR i IN 1..7 LOOP
        SELECT pg_get_expr(d.adbin, d.adrelid) INTO def FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
         WHERE d.adrelid = format('public.%I', c_tbl[i])::regclass AND a.attname = 'id_company';
        IF def IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'ABORT: the default of id_company on % is not 1 after the rollback.', c_tbl[i]; END IF;
    END LOOP;
    fp1 := pg_temp.h004_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of the hotel tables changed during this transaction (fingerprint differs).'; END IF;
    st1 := pg_temp.h004_struct();
    IF st1 IS DISTINCT FROM st0 THEN RAISE EXCEPTION 'ABORT: the structure of the hotel tables (other than the defaults) changed during this transaction.'; END IF;
    RAISE NOTICE 'H004 rollback: % default(s) restored; the fingerprint of every row of the seven tables is unchanged (%). No row was modified.', todo, fp1;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h004.noop', true), '') = 'true' AS h004_noop \gset
\if :h004_noop
ROLLBACK;
\echo 'H004 rollback: the defaults already exist, nothing changed'
\elif :apply
COMMIT;
\echo '*** H004 ROLLBACK COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H004 ROLLBACK REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H004 ROLLBACK DRY RUN: rolled back, nothing changed ***'
\endif
\endif
