-- H007_rollback.sql  (PROPOSAL: not applied anywhere)
-- Reverts H007_remove_owner_test_rows.sql: re-inserts the TWO rows EXACTLY as they were, with their ORIGINAL ids (so no sequence is touched), from two private backup files
-- that the owner saved OUTSIDE the repository BEFORE the apply (one line each: the row as JSON, produced by the read-only export command of H007_RUNBOOK.md).
-- The repository contains no row value. Order: the GUEST first, then the BOOKING (the booking references the guest).
-- After the insert the script proves the restore is exact: md5(row::text) of each restored row must equal the fingerprint the owner supplies (the same one used by the apply).
-- Refuses (aborts, changes nothing) if: any variable or backup file is missing or empty; either id already exists (checked by id alone, because the primary key is global; a read-only guard);
--   the files do not carry the ids and the tenant of the variables; the booking in the file does not reference the guest in the file; the guest's tenant does not exist;
--   a restored row does not match its fingerprint; any other row changed.
-- Idempotent: if both rows already exist with the expected fingerprints the script says so and changes nothing; if only one exists it aborts (the owner decides).
--
-- VARIABLES (all required): booking_id, guest_id, id_company, booking_fp, guest_fp.   ENVIRONMENT (required): H007_BOOKING_FILE, H007_GUEST_FILE.
-- Modes: dry run by default (reads the files, checks, reports; takes no table lock); rehearse=true runs the full path and ends in ROLLBACK; apply=true commits.
-- Usage: H007_BOOKING_FILE=<private path> H007_GUEST_FILE=<private path> psql -X -v ON_ERROR_STOP=1 -v booking_id=<..> -v guest_id=<..> -v id_company=<..> -v booking_fp=<..> -v guest_fp=<..> [-v rehearse=true | -v apply=true] -f H007_rollback.sql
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
\if :{?booking_id}
\else
\set booking_id ''
\endif
\if :{?guest_id}
\else
\set guest_id ''
\endif
\if :{?id_company}
\else
\set id_company ''
\endif
\if :{?booking_fp}
\else
\set booking_fp ''
\endif
\if :{?guest_fp}
\else
\set guest_fp ''
\endif
\set booking_json `cat "$H007_BOOKING_FILE" 2>/dev/null`
\set guest_json `cat "$H007_GUEST_FILE" 2>/dev/null`
\if :{?booking_json}
\else
\set booking_json ''
\endif
\if :{?guest_json}
\else
\set guest_json ''
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h007.apply', :'apply', true) AS apply, set_config('h007.rehearse', :'rehearse', true) AS rehearse, set_config('h007.result', '', true) AS result,
       set_config('h007.booking_id', :'booking_id', true) AS booking_id, set_config('h007.guest_id', :'guest_id', true) AS guest_id,
       set_config('h007.id_company', :'id_company', true) AS id_company, set_config('h007.booking_fp', :'booking_fp', true) AS booking_fp,
       set_config('h007.guest_fp', :'guest_fp', true) AS guest_fp, set_config('h007.booking_json', :'booking_json', true) AS booking_json,
       set_config('h007.guest_json', :'guest_json', true) AS guest_json \gset h007_cfg_

CREATE OR REPLACE FUNCTION pg_temp.h007_fp(c integer, b bigint, g bigint) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE r jsonb := '{}'::jsonb; s text;
BEGIN
    EXECUTE format('SELECT md5(coalesce(string_agg(x::text, %L ORDER BY x::text), %L)) FROM public.hotel_bookings x WHERE NOT (x.id = %s AND x.id_company = %s)', '#', '', b, c) INTO s;
    r := r || jsonb_build_object('bookings_other', s);
    EXECUTE format('SELECT md5(coalesce(string_agg(x::text, %L ORDER BY x::text), %L)) FROM public.hotel_guests x WHERE NOT (x.id = %s AND x.id_company = %s)', '#', '', g, c) INTO s;
    r := r || jsonb_build_object('guests_other', s);
    EXECUTE 'SELECT coalesce(jsonb_object_agg(id_company::text, n), ''{}''::jsonb) FROM (SELECT id_company, count(*) AS n FROM public.hotel_bookings GROUP BY id_company) q' INTO s;
    r := r || jsonb_build_object('bookings_per_company', s::jsonb);
    EXECUTE 'SELECT coalesce(jsonb_object_agg(id_company::text, n), ''{}''::jsonb) FROM (SELECT id_company, count(*) AS n FROM public.hotel_guests GROUP BY id_company) q' INTO s;
    r := r || jsonb_build_object('guests_per_company', s::jsonb);
    RETURN r;
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h007.apply')::boolean;
    v_rehearse boolean := current_setting('h007.rehearse')::boolean;
    v_write    boolean;
    p_booking  text := current_setting('h007.booking_id');
    p_guest    text := current_setting('h007.guest_id');
    p_company  text := current_setting('h007.id_company');
    p_bfp      text := current_setting('h007.booking_fp');
    p_gfp      text := current_setting('h007.guest_fp');
    p_bjson    text := current_setting('h007.booking_json');
    p_gjson    text := current_setting('h007.guest_json');
    v_b bigint; v_g bigint; v_c integer; jb jsonb; jg jsonb;
    missing text := '';
    n bigint; nb bigint; ng bigint; fp0 jsonb; fp1 jsonb; exp_b jsonb; exp_g jsonb; cb0 bigint; cg0 bigint; got text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;
    IF p_booking = '' THEN missing := missing || ' booking_id'; END IF;
    IF p_guest = '' THEN missing := missing || ' guest_id'; END IF;
    IF p_company = '' THEN missing := missing || ' id_company'; END IF;
    IF p_bfp = '' THEN missing := missing || ' booking_fp'; END IF;
    IF p_gfp = '' THEN missing := missing || ' guest_fp'; END IF;
    IF p_bjson = '' THEN missing := missing || ' (backup file of the booking: H007_BOOKING_FILE missing or empty)'; END IF;
    IF p_gjson = '' THEN missing := missing || ' (backup file of the guest: H007_GUEST_FILE missing or empty)'; END IF;
    IF missing <> '' THEN RAISE EXCEPTION 'ABORT: required value(s) missing or empty:%. Nothing was changed.', missing; END IF;
    IF p_booking !~ '^[0-9]{1,18}$' OR p_guest !~ '^[0-9]{1,18}$' OR p_company !~ '^[0-9]{1,9}$' THEN RAISE EXCEPTION 'ABORT: booking_id, guest_id and id_company must be whole numbers.'; END IF;
    IF p_bfp !~ '^[0-9a-f]{32}$' OR p_gfp !~ '^[0-9a-f]{32}$' THEN RAISE EXCEPTION 'ABORT: booking_fp and guest_fp must be 32 hexadecimal characters (md5).'; END IF;
    v_b := p_booking::bigint; v_g := p_guest::bigint; v_c := p_company::integer;
    BEGIN
        jb := p_bjson::jsonb; jg := p_gjson::jsonb;
    EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'ABORT: a backup file is not valid JSON. Nothing was changed.';
    END;
    IF jsonb_typeof(jb) <> 'object' OR jsonb_typeof(jg) <> 'object' THEN RAISE EXCEPTION 'ABORT: a backup file must hold one JSON object (one row). Nothing was changed.'; END IF;
    IF (jb ->> 'id') IS DISTINCT FROM p_booking OR (jb ->> 'id_company') IS DISTINCT FROM p_company OR (jb ->> 'guest_id') IS DISTINCT FROM p_guest THEN
        RAISE EXCEPTION 'ABORT: the booking backup does not carry the ids and the tenant given as variables. Nothing was changed.'; END IF;
    IF (jg ->> 'id') IS DISTINCT FROM p_guest OR (jg ->> 'id_company') IS DISTINCT FROM p_company THEN
        RAISE EXCEPTION 'ABORT: the guest backup does not carry the id and the tenant given as variables. Nothing was changed.'; END IF;
    IF to_regclass('public.hotel_bookings') IS NULL OR to_regclass('public.hotel_guests') IS NULL THEN RAISE EXCEPTION 'ABORT: hotel_bookings or hotel_guests was not found.'; END IF;

    IF v_write THEN
        LOCK TABLE public.hotel_bookings, public.hotel_guests IN ACCESS EXCLUSIVE MODE;
    ELSE
        RAISE NOTICE 'H007 rollback dry run: no table lock is taken, so the checks below are a snapshot, not a guarantee.';
    END IF;

    -- presence by id alone (the primary key is global): a read-only guard
    SELECT count(*) INTO nb FROM public.hotel_bookings WHERE id = v_b;
    SELECT count(*) INTO ng FROM public.hotel_guests WHERE id = v_g;
    IF nb = 1 AND ng = 1 THEN
        SELECT count(*) INTO n FROM public.hotel_bookings b WHERE b.id = v_b AND b.id_company = v_c AND md5(b::text) = p_bfp;
        SELECT count(*) INTO nb FROM public.hotel_guests g WHERE g.id = v_g AND g.id_company = v_c AND md5(g::text) = p_gfp;
        IF n = 1 AND nb = 1 THEN
            PERFORM set_config('h007.result', 'noop', true);
            RAISE NOTICE 'H007 rollback: both rows already exist with the expected fingerprints; nothing to do.';
            RETURN;
        END IF;
        RAISE EXCEPTION 'ABORT: both ids exist but the rows are not the expected ones. Nothing was changed.';
    END IF;
    IF nb <> 0 OR ng <> 0 THEN RAISE EXCEPTION 'ABORT: one of the two ids already exists (partial state or an id reused). The owner must decide. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.companys WHERE id_company = v_c;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the tenant of the rows does not exist. Nothing was changed.'; END IF;

    fp0 := pg_temp.h007_fp(v_c, v_b, v_g);
    cb0 := coalesce((fp0 -> 'bookings_per_company' ->> v_c::text)::bigint, 0);
    cg0 := coalesce((fp0 -> 'guests_per_company' ->> v_c::text)::bigint, 0);
    RAISE NOTICE 'H007 rollback plan: re-insert 1 guest, then 1 booking, with their original ids; the tenant counts go % -> % (guests) and % -> % (bookings).', cg0, cg0 + 1, cb0, cb0 + 1;
    IF NOT v_write THEN
        PERFORM set_config('h007.result', 'dryrun', true);
        RAISE NOTICE 'H007 rollback dry run: preconditions hold. Nothing was changed.';
        RETURN;
    END IF;

    -- the guest first, then the booking; columns are matched BY NAME, so a different column order does not matter
    INSERT INTO public.hotel_guests OVERRIDING SYSTEM VALUE SELECT (jsonb_populate_record(NULL::public.hotel_guests, jg)).*;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the guest insert affected % rows (expected 1).', n; END IF;
    INSERT INTO public.hotel_bookings OVERRIDING SYSTEM VALUE SELECT (jsonb_populate_record(NULL::public.hotel_bookings, jb)).*;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the booking insert affected % rows (expected 1).', n; END IF;

    -- the restore is exact: the restored rows have the fingerprints of the originals
    SELECT count(*) INTO n FROM public.hotel_guests g WHERE g.id = v_g AND g.id_company = v_c AND md5(g::text) = p_gfp;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the restored guest does not match its fingerprint. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.hotel_bookings b WHERE b.id = v_b AND b.id_company = v_c AND md5(b::text) = p_bfp;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the restored booking does not match its fingerprint. Nothing was changed.'; END IF;

    fp1 := pg_temp.h007_fp(v_c, v_b, v_g);
    IF fp1 -> 'bookings_other' IS DISTINCT FROM fp0 -> 'bookings_other' THEN RAISE EXCEPTION 'ABORT: another hotel_bookings row changed during this transaction.'; END IF;
    IF fp1 -> 'guests_other' IS DISTINCT FROM fp0 -> 'guests_other' THEN RAISE EXCEPTION 'ABORT: another hotel_guests row changed during this transaction.'; END IF;
    exp_b := jsonb_set(fp0 -> 'bookings_per_company', ARRAY[v_c::text], to_jsonb(cb0 + 1));
    exp_g := jsonb_set(fp0 -> 'guests_per_company', ARRAY[v_c::text], to_jsonb(cg0 + 1));
    IF fp1 -> 'bookings_per_company' IS DISTINCT FROM exp_b THEN RAISE EXCEPTION 'ABORT: the booking counts per company are not the expected ones (+1 in the tenant only).'; END IF;
    IF fp1 -> 'guests_per_company' IS DISTINCT FROM exp_g THEN RAISE EXCEPTION 'ABORT: the guest counts per company are not the expected ones (+1 in the tenant only).'; END IF;
    PERFORM set_config('h007.result', 'restored', true);
    RAISE NOTICE 'H007 rollback: 1 guest and 1 booking re-inserted with their original ids; both match their fingerprints; all other rows are identical.';
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h007.result', true), '') AS h007_result \gset
SELECT (:'h007_result' = 'noop') AS h007_noop \gset
\if :h007_noop
ROLLBACK;
\echo 'H007 rollback: both rows already exist, nothing changed'
\elif :apply
COMMIT;
\echo '*** H007 ROLLBACK COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H007 ROLLBACK REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H007 ROLLBACK DRY RUN: rolled back, nothing changed ***'
\endif
\endif
