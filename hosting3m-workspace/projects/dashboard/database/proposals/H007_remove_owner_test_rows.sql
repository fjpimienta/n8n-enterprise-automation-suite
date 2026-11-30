-- H007_remove_owner_test_rows.sql  (PROPOSAL: not applied anywhere)
-- Deletes EXACTLY TWO rows that the owner created by hand as tests in the real hotel tenant: ONE hotel_bookings row and the hotel_guests row it references. Nothing else.
-- No identifying value is in this file: every value comes from a psql variable (below). The repository contains no row value; the owner keeps the values and the backup of
-- the two rows OUTSIDE the repository (see H007_RUNBOOK.md).
--
-- VARIABLES (all ten are REQUIRED; a missing or empty one aborts the script and changes nothing)
--   booking_id, guest_id, id_company                      the two row ids and the tenant (every WHERE clause that selects or deletes a row carries id_company)
--   guest_name, guest_notes                               expected hotel_guests.full_name and hotel_guests.notes (exact)
--   booking_status, booking_total, booking_notes_prefix   expected hotel_bookings.status, total_amount (numeric) and the beginning of hotel_bookings.notes
--   booking_fp, guest_fp                                  md5(row::text) of each row, computed by the owner with the read-only query of the runbook
-- ENVIRONMENT (also required): H007_BOOKING_FILE and H007_GUEST_FILE, the paths of the two private backup files (one line each: the row as JSON, see the runbook).
--   The script refuses to run unless each file holds EXACTLY the current row, so a valid backup is proven before anything is deleted.
--
-- PRECONDITIONS (re-checked INSIDE the transaction, fail-closed: abort, change nothing)
--   both tables, and the columns the checks read (id, id_company, guest_id, status, total_amount, notes / id, id_company, full_name, notes), exist;
--   the booking exists with that id AND that id_company AND references that guest_id AND matches status, total and notes prefix; the guest exists with that id AND that id_company
--   AND matches name and notes; each row matches its fingerprint; each private backup file equals the current row; no OTHER booking of the same company references the guest
--   (and, as a read-only guard that looks across companies on purpose, no booking of ANY company); no foreign key in pg_constraint references hotel_bookings (re-read here);
--   no foreign key from another table than hotel_bookings references hotel_guests; no trigger and no rewrite rule on either table.
--   If NEITHER row exists the script says "already applied" and ends without any change (idempotent); if only one exists it aborts.
-- ACTION: DELETE the booking, then the guest, each by id AND id_company AND (booking) guest_id, each with GET DIAGNOSTICS row count = 1 or abort. Never a cascade, never a bulk delete.
-- CHECK BEFORE THE END: a fingerprint of everything OUTSIDE the two rows (a hash of all other rows of both tables and the row counts per company) is compared with the one taken
--   just before the deletes; the only difference allowed is -1 booking and -1 guest in the tenant of the variable id_company.
--
-- Modes (psql variables)
--   (default)        DRY RUN: checks every precondition and reports. It takes NO table lock, so its checks are a snapshot, not a guarantee. Writes nothing.
--   rehearse=true    REHEARSAL: takes the locks, runs the FULL path including the deletes, then ends in ROLLBACK.
--   apply=true       APPLY: the same path, then COMMIT. Cannot be combined with rehearse=true.
-- One transaction, SET LOCAL lock_timeout = '5s' and statement_timeout = '30s'. Lock order: hotel_bookings, hotel_guests (ACCESS EXCLUSIVE, one statement), before any row is read.
-- Rollback: H007_rollback.sql (re-inserts the two rows from the private backup files, original ids). State: H007_state_check.sql. Tests: H007_tests.sql (throwaway database only).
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
\if :{?guest_name}
\else
\set guest_name ''
\endif
\if :{?guest_notes}
\else
\set guest_notes ''
\endif
\if :{?booking_status}
\else
\set booking_status ''
\endif
\if :{?booking_total}
\else
\set booking_total ''
\endif
\if :{?booking_notes_prefix}
\else
\set booking_notes_prefix ''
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
SELECT set_config('h007.apply', :'apply', true) AS apply, set_config('h007.rehearse', :'rehearse', true) AS rehearse,
       set_config('h007.result', '', true) AS result,
       set_config('h007.booking_id', :'booking_id', true) AS booking_id, set_config('h007.guest_id', :'guest_id', true) AS guest_id,
       set_config('h007.id_company', :'id_company', true) AS id_company, set_config('h007.guest_name', :'guest_name', true) AS guest_name,
       set_config('h007.guest_notes', :'guest_notes', true) AS guest_notes, set_config('h007.booking_status', :'booking_status', true) AS booking_status,
       set_config('h007.booking_total', :'booking_total', true) AS booking_total, set_config('h007.booking_notes_prefix', :'booking_notes_prefix', true) AS booking_notes_prefix,
       set_config('h007.booking_fp', :'booking_fp', true) AS booking_fp, set_config('h007.guest_fp', :'guest_fp', true) AS guest_fp,
       set_config('h007.booking_json', :'booking_json', true) AS booking_json, set_config('h007.guest_json', :'guest_json', true) AS guest_json \gset h007_cfg_

-- fingerprint of everything OUTSIDE the two rows: hash of all other rows and the row counts per company, of both tables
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
    p_gname    text := current_setting('h007.guest_name');
    p_gnotes   text := current_setting('h007.guest_notes');
    p_status   text := current_setting('h007.booking_status');
    p_total    text := current_setting('h007.booking_total');
    p_prefix   text := current_setting('h007.booking_notes_prefix');
    p_bfp      text := current_setting('h007.booking_fp');
    p_gfp      text := current_setting('h007.guest_fp');
    p_bjson    text := current_setting('h007.booking_json');
    p_gjson    text := current_setting('h007.guest_json');
    v_b bigint; v_g bigint; v_c integer; v_total numeric;
    missing text := '';
    n bigint; nb bigint; ng bigint; rc bigint;
    fp0 jsonb; fp1 jsonb; exp_b jsonb; exp_g jsonb; cb0 bigint; cg0 bigint; names text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    v_write := v_apply OR v_rehearse;
    -- every variable is required ---------------------------------------------------------------------------------------------------------
    IF p_booking = '' THEN missing := missing || ' booking_id'; END IF;
    IF p_guest = '' THEN missing := missing || ' guest_id'; END IF;
    IF p_company = '' THEN missing := missing || ' id_company'; END IF;
    IF p_gname = '' THEN missing := missing || ' guest_name'; END IF;
    IF p_gnotes = '' THEN missing := missing || ' guest_notes'; END IF;
    IF p_status = '' THEN missing := missing || ' booking_status'; END IF;
    IF p_total = '' THEN missing := missing || ' booking_total'; END IF;
    IF p_prefix = '' THEN missing := missing || ' booking_notes_prefix'; END IF;
    IF p_bfp = '' THEN missing := missing || ' booking_fp'; END IF;
    IF p_gfp = '' THEN missing := missing || ' guest_fp'; END IF;
    IF missing <> '' THEN RAISE EXCEPTION 'ABORT: required value(s) missing or empty:%. Nothing was changed.', missing; END IF;
    IF p_booking !~ '^[0-9]{1,18}$' OR p_guest !~ '^[0-9]{1,18}$' OR p_company !~ '^[0-9]{1,9}$' THEN RAISE EXCEPTION 'ABORT: booking_id, guest_id and id_company must be whole numbers.'; END IF;
    IF p_total !~ '^-?[0-9]+(\.[0-9]+)?$' THEN RAISE EXCEPTION 'ABORT: booking_total must be a number.'; END IF;
    IF p_bfp !~ '^[0-9a-f]{32}$' OR p_gfp !~ '^[0-9a-f]{32}$' THEN RAISE EXCEPTION 'ABORT: booking_fp and guest_fp must be 32 hexadecimal characters (md5).'; END IF;
    v_b := p_booking::bigint; v_g := p_guest::bigint; v_c := p_company::integer; v_total := p_total::numeric;

    -- structure -----------------------------------------------------------------------------------------------------------------------------
    IF to_regclass('public.hotel_bookings') IS NULL OR to_regclass('public.hotel_guests') IS NULL THEN RAISE EXCEPTION 'ABORT: hotel_bookings or hotel_guests was not found.'; END IF;
    SELECT count(*) INTO n FROM pg_attribute WHERE attrelid = 'public.hotel_bookings'::regclass AND NOT attisdropped AND attname IN ('id','id_company','guest_id','status','total_amount','notes');
    IF n <> 6 THEN RAISE EXCEPTION 'ABORT: hotel_bookings does not have all of id, id_company, guest_id, status, total_amount, notes (found %).', n; END IF;
    SELECT count(*) INTO n FROM pg_attribute WHERE attrelid = 'public.hotel_guests'::regclass AND NOT attisdropped AND attname IN ('id','id_company','full_name','notes');
    IF n <> 4 THEN RAISE EXCEPTION 'ABORT: hotel_guests does not have all of id, id_company, full_name, notes (found %).', n; END IF;

    -- locks (write modes only), alphabetical order, in ONE statement, before any row is read -------------------------------------------------
    IF v_write THEN
        LOCK TABLE public.hotel_bookings, public.hotel_guests IN ACCESS EXCLUSIVE MODE;
    ELSE
        RAISE NOTICE 'H007 dry run: no table lock is taken, so the checks below are a snapshot, not a guarantee.';
    END IF;

    -- foreign keys, triggers and rules: re-read every time ---------------------------------------------------------------------------------
    SELECT count(*), string_agg(conname, ', ') INTO n, names FROM pg_constraint WHERE contype = 'f' AND confrelid = 'public.hotel_bookings'::regclass;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % foreign key(s) reference hotel_bookings (%). The owner must decide. Nothing was changed.', n, names; END IF;
    SELECT count(*), string_agg(conname, ', ') INTO n, names FROM pg_constraint WHERE contype = 'f' AND confrelid = 'public.hotel_guests'::regclass AND conrelid <> 'public.hotel_bookings'::regclass;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % foreign key(s) of tables other than hotel_bookings reference hotel_guests (%). The owner must decide. Nothing was changed.', n, names; END IF;
    SELECT count(*) INTO n FROM pg_trigger WHERE tgrelid IN ('public.hotel_bookings'::regclass, 'public.hotel_guests'::regclass) AND NOT tgisinternal;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % trigger(s) exist on hotel_bookings or hotel_guests; a delete could have side effects. Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM pg_rewrite WHERE ev_class IN ('public.hotel_bookings'::regclass, 'public.hotel_guests'::regclass);
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % rewrite rule(s) exist on hotel_bookings or hotel_guests. Nothing was changed.', n; END IF;

    -- presence ------------------------------------------------------------------------------------------------------------------------------
    SELECT count(*) INTO nb FROM public.hotel_bookings b WHERE b.id = v_b AND b.id_company = v_c;
    SELECT count(*) INTO ng FROM public.hotel_guests g WHERE g.id = v_g AND g.id_company = v_c;
    IF nb = 0 AND ng = 0 THEN
        -- a wrong tenant must not look like "already applied": a read-only guard by id alone (it only counts)
        SELECT (SELECT count(*) FROM public.hotel_bookings b WHERE b.id = v_b) + (SELECT count(*) FROM public.hotel_guests g WHERE g.id = v_g) INTO n;
        IF n <> 0 THEN RAISE EXCEPTION 'ABORT: the ids exist but not in the tenant of id_company (wrong tenant?). Nothing was changed.'; END IF;
        PERFORM set_config('h007.result', 'noop', true);
        RAISE NOTICE 'H007: neither row exists for this tenant: already applied, nothing to do.';
        RETURN;
    END IF;
    IF nb <> 1 OR ng <> 1 THEN RAISE EXCEPTION 'ABORT: partial state (booking rows found: %, guest rows found: %). Nothing was changed.', nb, ng; END IF;
    IF p_bjson = '' OR p_gjson = '' THEN RAISE EXCEPTION 'ABORT: the private backup file of the booking (H007_BOOKING_FILE) or of the guest (H007_GUEST_FILE) is missing or empty. Nothing was changed.'; END IF;

    -- the booking ---------------------------------------------------------------------------------------------------------------------------
    SELECT count(*) INTO n FROM public.hotel_bookings b WHERE b.id = v_b AND b.id_company = v_c AND b.guest_id = v_g;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the booking does not reference the expected guest. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.hotel_bookings b WHERE b.id = v_b AND b.id_company = v_c AND b.status::text = p_status;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the booking status does not match. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.hotel_bookings b WHERE b.id = v_b AND b.id_company = v_c AND b.total_amount::numeric = v_total;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the booking total does not match. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.hotel_bookings b WHERE b.id = v_b AND b.id_company = v_c AND left(coalesce(b.notes, ''), length(p_prefix)) = p_prefix;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the booking notes do not start with the expected prefix. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.hotel_bookings b WHERE b.id = v_b AND b.id_company = v_c AND md5(b::text) = p_bfp;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the booking row does not match its fingerprint. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.hotel_bookings b WHERE b.id = v_b AND b.id_company = v_c AND to_jsonb(b) = p_bjson::jsonb;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the private backup file of the booking is not exactly the current row. Nothing was changed.'; END IF;

    -- the guest -----------------------------------------------------------------------------------------------------------------------------
    SELECT count(*) INTO n FROM public.hotel_guests g WHERE g.id = v_g AND g.id_company = v_c AND g.full_name = p_gname;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the guest name does not match. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.hotel_guests g WHERE g.id = v_g AND g.id_company = v_c AND g.notes = p_gnotes;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the guest notes do not match. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.hotel_guests g WHERE g.id = v_g AND g.id_company = v_c AND md5(g::text) = p_gfp;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the guest row does not match its fingerprint. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.hotel_guests g WHERE g.id = v_g AND g.id_company = v_c AND to_jsonb(g) = p_gjson::jsonb;
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the private backup file of the guest is not exactly the current row. Nothing was changed.'; END IF;

    -- nobody else uses the guest ------------------------------------------------------------------------------------------------------------
    SELECT count(*) INTO n FROM public.hotel_bookings b WHERE b.id_company = v_c AND b.guest_id = v_g AND b.id <> v_b;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % other booking(s) of the same company reference the guest. Nothing was changed.', n; END IF;
    -- read-only guard that looks ACROSS companies on purpose (it only counts; no row is selected for change by it)
    SELECT count(*) INTO n FROM public.hotel_bookings b WHERE b.guest_id = v_g AND b.id <> v_b;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % booking(s) of any company other than the one to delete reference the guest. Nothing was changed.', n; END IF;

    fp0 := pg_temp.h007_fp(v_c, v_b, v_g);
    cb0 := coalesce((fp0 -> 'bookings_per_company' ->> v_c::text)::bigint, 0);
    cg0 := coalesce((fp0 -> 'guests_per_company' ->> v_c::text)::bigint, 0);
    RAISE NOTICE 'H007 plan: delete 1 booking and 1 guest of the tenant; its bookings go % -> %, its guests % -> %; every other tenant and every other row stays identical.', cb0, cb0 - 1, cg0, cg0 - 1;
    IF NOT v_write THEN
        PERFORM set_config('h007.result', 'dryrun', true);
        RAISE NOTICE 'H007 dry run: preconditions hold. Nothing was changed.';
        RETURN;
    END IF;

    -- action: booking first, then guest; exactly one row each ---------------------------------------------------------------------------
    DELETE FROM public.hotel_bookings WHERE id = v_b AND id_company = v_c AND guest_id = v_g;
    GET DIAGNOSTICS rc = ROW_COUNT;
    IF rc <> 1 THEN RAISE EXCEPTION 'ABORT: the booking delete affected % rows (expected 1).', rc; END IF;
    DELETE FROM public.hotel_guests WHERE id = v_g AND id_company = v_c;
    GET DIAGNOSTICS rc = ROW_COUNT;
    IF rc <> 1 THEN RAISE EXCEPTION 'ABORT: the guest delete affected % rows (expected 1).', rc; END IF;

    -- everything outside the two rows is identical; the tenant's counts went down by exactly one each ----------------------------------------
    fp1 := pg_temp.h007_fp(v_c, v_b, v_g);
    IF fp1 -> 'bookings_other' IS DISTINCT FROM fp0 -> 'bookings_other' THEN RAISE EXCEPTION 'ABORT: another hotel_bookings row changed during this transaction.'; END IF;
    IF fp1 -> 'guests_other' IS DISTINCT FROM fp0 -> 'guests_other' THEN RAISE EXCEPTION 'ABORT: another hotel_guests row changed during this transaction.'; END IF;
    exp_b := CASE WHEN cb0 - 1 = 0 THEN (fp0 -> 'bookings_per_company') - v_c::text ELSE jsonb_set(fp0 -> 'bookings_per_company', ARRAY[v_c::text], to_jsonb(cb0 - 1)) END;
    exp_g := CASE WHEN cg0 - 1 = 0 THEN (fp0 -> 'guests_per_company') - v_c::text ELSE jsonb_set(fp0 -> 'guests_per_company', ARRAY[v_c::text], to_jsonb(cg0 - 1)) END;
    IF fp1 -> 'bookings_per_company' IS DISTINCT FROM exp_b THEN RAISE EXCEPTION 'ABORT: the booking counts per company are not the expected ones (-1 in the tenant only).'; END IF;
    IF fp1 -> 'guests_per_company' IS DISTINCT FROM exp_g THEN RAISE EXCEPTION 'ABORT: the guest counts per company are not the expected ones (-1 in the tenant only).'; END IF;
    PERFORM set_config('h007.result', 'deleted', true);
    RAISE NOTICE 'H007: 1 booking and 1 guest deleted; the tenant counts went % -> % (bookings) and % -> % (guests); all other rows and tenants are identical (fingerprints equal).', cb0, cb0 - 1, cg0, cg0 - 1;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h007.result', true), '') AS h007_result \gset
SELECT (:'h007_result' = 'noop') AS h007_noop \gset
\if :h007_noop
ROLLBACK;
\echo 'H007: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H007 COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H007 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H007 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
