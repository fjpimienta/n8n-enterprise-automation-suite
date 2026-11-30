-- H007_tests.sql: tests for H007_remove_owner_test_rows.sql, H007_rollback.sql and H007_state_check.sql.
-- Run ONLY against a disposable database. It refuses to run unless the session carries an explicit sandbox setting (allowlist guard below), the same pattern as
-- H002_tests.sql to H006_tests.sql. Everything runs in ONE transaction and ends in ROLLBACK. It creates a STAND-IN of the two tables (minimal, synthetic data) INSIDE the
-- transaction; every id, name, note and amount below is synthetic. It writes two small private-style files under /tmp of the machine that runs psql and removes them at the end.
-- The scripts run in "embedded" mode (no BEGIN/COMMIT of their own), so the negative cases are run with ON_ERROR_STOP off and ON_ERROR_ROLLBACK on: an aborted script leaves
-- the data intact and the test then checks that its result marker is empty (an aborted run never sets it).
-- Not covered here (needs one psql run per mode; see H007_RUNBOOK.md, section 5): the dry run / rehearsal / apply end lines of the NON-embedded scripts and the exit code of a missing variable.
-- Run from this folder:  PGOPTIONS='-c h007.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H007_tests.sql
\set ON_ERROR_STOP on
\set ON_ERROR_ROLLBACK on
\set embedded on
\set apply false
\set rehearse false
BEGIN;

DO $$ BEGIN
    IF coalesce(current_setting('h007.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h007.sandbox=yes). These tests are for a disposable database only.';
    END IF;
    RAISE NOTICE 'PASS T-1: the explicit sandbox setting is present';
END $$;

CREATE FUNCTION pg_temp.check(label text, got text, expected text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
    IF got IS DISTINCT FROM expected THEN RAISE EXCEPTION 'FAIL %: expected %, got %', label, expected, got; END IF;
    RAISE NOTICE 'PASS %: %', label, got;
END $f$;

-- stand-in structure and synthetic data -----------------------------------------------------------------------------------------------------
SELECT (to_regclass('public.hotel_guests') IS NOT NULL OR to_regclass('public.hotel_bookings') IS NOT NULL) AS tables_exist \gset
\if :tables_exist
\echo 'REFUSING TO RUN: hotel_guests or hotel_bookings already exists; run this file only in an EMPTY disposable database.'
SELECT 1/0;
\endif
CREATE TABLE companys (id_company serial PRIMARY KEY, company_name varchar NOT NULL);
INSERT INTO companys (company_name) SELECT 'Synthetic company ' || g FROM generate_series(1, 12) g;
CREATE TABLE hotel_guests (id serial PRIMARY KEY, full_name varchar NOT NULL, notes text, phone varchar, vip_status boolean DEFAULT false, created_at timestamptz DEFAULT now(),
                           id_company integer NOT NULL REFERENCES companys(id_company));
CREATE TABLE hotel_bookings (id serial PRIMARY KEY, guest_id integer NOT NULL REFERENCES hotel_guests(id), check_in timestamptz, status varchar NOT NULL, total_amount numeric(12,2),
                             notes text, is_invoiced boolean DEFAULT false, created_at timestamptz DEFAULT now(), id_company integer NOT NULL REFERENCES companys(id_company));
INSERT INTO hotel_guests (full_name, notes, phone, id_company) SELECT 'Regular guest ' || g, 'note ' || g, '555-000' || g, 1 FROM generate_series(1, 20) g;
INSERT INTO hotel_guests (full_name, notes, id_company) VALUES ('Guest of company 3', 'x', 3), ('Guest of company 12 a', 'x', 12), ('Guest of company 12 b', 'x', 12);
INSERT INTO hotel_bookings (guest_id, check_in, status, total_amount, notes, id_company) SELECT g, now() + (g || ' days')::interval, 'confirmed', 100 * g, 'regular ' || g, 1 FROM generate_series(1, 20) g;
INSERT INTO hotel_bookings (guest_id, check_in, status, total_amount, notes, id_company) VALUES (21, now(), 'pending', 50, 'c3', 3), (22, now(), 'pending', 60, 'c12', 12);
-- the two "owner test rows": explicit ids (the sequences are NOT used), tenant 1
\set booking_id 900002
\set guest_id 900001
\set id_company 1
\set guest_name 'Synthetic Owner Test Guest'
\set guest_notes 'synthetic owner test notes, with a comma and an apostrophe''s'
\set booking_status pending
\set booking_total 1234.50
\set booking_notes_prefix 'SYNTHETIC-TEST:'
INSERT INTO hotel_guests (id, full_name, notes, phone, vip_status, id_company) VALUES (:guest_id, :'guest_name', :'guest_notes', '555-0000', true, :id_company);
INSERT INTO hotel_bookings (id, guest_id, check_in, status, total_amount, notes, id_company) VALUES (:booking_id, :guest_id, '2026-12-01 15:00:00+00', :'booking_status', :booking_total, :'booking_notes_prefix' || ' synthetic, with "quotes"', :id_company);
SELECT md5(b::text) AS booking_fp FROM hotel_bookings b WHERE b.id = :booking_id AND b.id_company = :id_company \gset
SELECT md5(g::text) AS guest_fp FROM hotel_guests g WHERE g.id = :guest_id AND g.id_company = :id_company \gset
\set booking_fp0 :booking_fp
\set guest_fp0 :guest_fp
SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) AS all_b_hash FROM hotel_bookings x \gset
SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) AS all_g_hash FROM hotel_guests x \gset
-- private-style backup files (one line each: the row as JSON)
\setenv H007_BOOKING_FILE /tmp/h007_test_booking.json
\setenv H007_GUEST_FILE /tmp/h007_test_guest.json
\pset tuples_only on
\pset format unaligned
\o /tmp/h007_test_booking.json
SELECT to_jsonb(b) FROM hotel_bookings b WHERE b.id = :booking_id AND b.id_company = :id_company;
\o /tmp/h007_test_guest.json
SELECT to_jsonb(g) FROM hotel_guests g WHERE g.id = :guest_id AND g.id_company = :id_company;
\o
\pset tuples_only off
\pset format aligned
SELECT last_value AS seq_guests_before FROM pg_sequences WHERE sequencename = 'hotel_guests_id_seq' \gset
SELECT last_value AS seq_bookings_before FROM pg_sequences WHERE sequencename = 'hotel_bookings_id_seq' \gset
SELECT (SELECT count(*) FROM hotel_bookings WHERE id_company = 1) AS b1_before, (SELECT count(*) FROM hotel_guests WHERE id_company = 1) AS g1_before,
       (SELECT count(*) FROM hotel_bookings WHERE id_company <> 1) AS b_other_before, (SELECT count(*) FROM hotel_guests WHERE id_company <> 1) AS g_other_before \gset
SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) AS other_b_hash FROM hotel_bookings x WHERE x.id <> :booking_id \gset
SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) AS other_g_hash FROM hotel_guests x WHERE x.id <> :guest_id \gset

-- S: state check before ------------------------------------------------------------------------------------------------------------------
\i H007_state_check.sql
SELECT pg_temp.check('S1 state check: before', :'state', 'before');

-- Part 1: dry run and rehearsal write nothing ---------------------------------------------------------------------------------------------
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('D1 dry run: result marker', current_setting('h007.result'), 'dryrun');
SELECT pg_temp.check('D1b dry run: both rows still there', (SELECT count(*) FROM hotel_bookings WHERE id = :booking_id)::text || '/' || (SELECT count(*) FROM hotel_guests WHERE id = :guest_id)::text, '1/1');
SAVEPOINT s_rehearsal;
\set rehearse true
\i H007_remove_owner_test_rows.sql
\set rehearse false
SELECT pg_temp.check('D2 rehearsal: the full path deleted both rows inside the transaction', (SELECT count(*) FROM hotel_bookings WHERE id = :booking_id)::text || '/' || (SELECT count(*) FROM hotel_guests WHERE id = :guest_id)::text, '0/0');
ROLLBACK TO SAVEPOINT s_rehearsal;
SELECT pg_temp.check('D2b after the ROLLBACK of the rehearsal both rows are back', (SELECT count(*) FROM hotel_bookings WHERE id = :booking_id)::text || '/' || (SELECT count(*) FROM hotel_guests WHERE id = :guest_id)::text, '1/1');
\set apply true
\set rehearse true
\set ON_ERROR_STOP off
\i H007_remove_owner_test_rows.sql
\set ON_ERROR_STOP on
\set apply false
\set rehearse false
SELECT pg_temp.check('D3 apply together with rehearse aborts', current_setting('h007.result'), '');

-- Part 2: negative cases (each must abort and leave both rows in place) -------------------------------------------------------------------------
\set apply true
\set ON_ERROR_STOP off
\set id_company 3
\i H007_remove_owner_test_rows.sql
\set id_company 1
SELECT pg_temp.check('N1 wrong tenant aborts (it does not look like "already applied")', current_setting('h007.result'), '');
\set guest_name 'Another name'
\i H007_remove_owner_test_rows.sql
\set guest_name 'Synthetic Owner Test Guest'
SELECT pg_temp.check('N2 wrong guest name aborts', current_setting('h007.result'), '');
\set guest_notes 'other notes'
\i H007_remove_owner_test_rows.sql
\set guest_notes 'synthetic owner test notes, with a comma and an apostrophe''s'
SELECT pg_temp.check('N3 wrong guest notes abort', current_setting('h007.result'), '');
\set booking_status confirmed
\i H007_remove_owner_test_rows.sql
\set booking_status pending
SELECT pg_temp.check('N4 wrong booking status aborts', current_setting('h007.result'), '');
\set booking_total 1234.51
\i H007_remove_owner_test_rows.sql
\set booking_total 1234.50
SELECT pg_temp.check('N5 wrong booking total aborts', current_setting('h007.result'), '');
\set booking_notes_prefix 'OTHER:'
\i H007_remove_owner_test_rows.sql
\set booking_notes_prefix 'SYNTHETIC-TEST:'
SELECT pg_temp.check('N6 wrong notes prefix aborts', current_setting('h007.result'), '');
\set guest_id 1
\i H007_remove_owner_test_rows.sql
\set guest_id 900001
SELECT pg_temp.check('N7 a booking that does not reference the expected guest aborts', current_setting('h007.result'), '');
\set booking_fp 0123456789abcdef0123456789abcdef
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('N8 a wrong booking fingerprint aborts', current_setting('h007.result'), '');
\set booking_fp :booking_fp0
\set guest_fp 0123456789abcdef0123456789abcdef
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('N8b a wrong guest fingerprint aborts', current_setting('h007.result'), '');
\set guest_fp :guest_fp0
\unset guest_notes
\i H007_remove_owner_test_rows.sql
\set guest_notes 'synthetic owner test notes, with a comma and an apostrophe''s'
SELECT pg_temp.check('N9 a missing variable aborts', current_setting('h007.result'), '');
\set booking_total ''
\i H007_remove_owner_test_rows.sql
\set booking_total 1234.50
SELECT pg_temp.check('N9b an empty variable aborts', current_setting('h007.result'), '');
\set ON_ERROR_STOP on
SELECT pg_temp.check('N9c after every refusal both rows are still there', (SELECT count(*) FROM hotel_bookings WHERE id = :booking_id)::text || '/' || (SELECT count(*) FROM hotel_guests WHERE id = :guest_id)::text, '1/1');
\set ON_ERROR_STOP off
-- a second booking of the same company references the guest
INSERT INTO hotel_bookings (guest_id, check_in, status, total_amount, notes, id_company) VALUES (:guest_id, now(), 'pending', 1, 'second', :id_company);
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('N10 a second booking of the same company referencing the guest aborts', current_setting('h007.result'), '');
DELETE FROM hotel_bookings WHERE guest_id = :guest_id AND id <> :booking_id AND id_company = :id_company;
-- a booking of ANOTHER company references the guest (read-only cross-company guard)
INSERT INTO hotel_bookings (guest_id, check_in, status, total_amount, notes, id_company) VALUES (:guest_id, now(), 'pending', 1, 'cross', 3);
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('N11 a booking of another company referencing the guest aborts', current_setting('h007.result'), '');
DELETE FROM hotel_bookings WHERE guest_id = :guest_id AND id <> :booking_id AND id_company = 3;
-- a foreign key is added to hotel_bookings
CREATE TABLE h007_child (id serial PRIMARY KEY, booking_id integer REFERENCES hotel_bookings(id));
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('N12 a foreign key that references hotel_bookings aborts', current_setting('h007.result'), '');
DROP TABLE h007_child;
-- a foreign key from another table references hotel_guests
CREATE TABLE h007_gchild (id serial PRIMARY KEY, guest_id integer REFERENCES hotel_guests(id));
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('N13 a foreign key of another table that references hotel_guests aborts', current_setting('h007.result'), '');
DROP TABLE h007_gchild;
-- a trigger on hotel_bookings
CREATE FUNCTION pg_temp.h007_noop() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN OLD; END $f$;
CREATE TRIGGER h007_t BEFORE DELETE ON hotel_bookings FOR EACH ROW EXECUTE FUNCTION pg_temp.h007_noop();
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('N14 a trigger on the table aborts', current_setting('h007.result'), '');
DROP TRIGGER h007_t ON hotel_bookings;
-- the private backup does not match the current row, or is missing
\pset tuples_only on
\pset format unaligned
\o /tmp/h007_test_guest_other.json
SELECT to_jsonb(g) FROM hotel_guests g WHERE g.id = 1;
\o
\pset tuples_only off
\pset format aligned
\setenv H007_GUEST_FILE /tmp/h007_test_guest_other.json
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('N15 a backup file that is not the current row aborts', current_setting('h007.result'), '');
\setenv H007_GUEST_FILE /tmp/h007_test_does_not_exist.json
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('N16 a missing backup file aborts', current_setting('h007.result'), '');
\setenv H007_GUEST_FILE /tmp/h007_test_guest.json
\setenv H007_BOOKING_FILE /tmp/h007_test_booking.json
-- only one row exists (partial)
DELETE FROM hotel_bookings WHERE id = :booking_id AND id_company = :id_company;
\i H007_remove_owner_test_rows.sql
SELECT pg_temp.check('N17 a partial state (guest without the booking) aborts', current_setting('h007.result'), '');
\i H007_state_check.sql
SELECT pg_temp.check('S2 state check: partial', :'state', 'partial');
INSERT INTO hotel_bookings OVERRIDING SYSTEM VALUE SELECT (jsonb_populate_record(NULL::hotel_bookings, :'booking_json'::jsonb)).*;
\set ON_ERROR_STOP on
SELECT pg_temp.check('N17b the booking is back for the next steps', (SELECT md5(b::text) FROM hotel_bookings b WHERE b.id = :booking_id), :'booking_fp');
\set id_company 3
\i H007_state_check.sql
\set id_company 1
SELECT pg_temp.check('S3 state check: an id under another tenant is "unexpected"', :'state', 'unexpected');

-- the negative cases above inserted and deleted helper bookings, which moves the sequence: take the baseline of the sequences again, right before the apply
SELECT last_value AS seq_guests_before FROM pg_sequences WHERE sequencename = 'hotel_guests_id_seq' \gset
SELECT last_value AS seq_bookings_before FROM pg_sequences WHERE sequencename = 'hotel_bookings_id_seq' \gset
-- Part 3: the happy path --------------------------------------------------------------------------------------------------------------------
\set apply true
\i H007_remove_owner_test_rows.sql
\set apply false
SELECT pg_temp.check('H1 apply deleted the two rows', current_setting('h007.result'), 'deleted');
SELECT pg_temp.check('H1b both rows are gone', (SELECT count(*) FROM hotel_bookings WHERE id = :booking_id)::text || '/' || (SELECT count(*) FROM hotel_guests WHERE id = :guest_id)::text, '0/0');
SELECT pg_temp.check('H2 tenant 1 bookings went down by exactly one', (SELECT count(*) FROM hotel_bookings WHERE id_company = 1)::text, (:b1_before - 1)::text);
SELECT pg_temp.check('H2b tenant 1 guests went down by exactly one', (SELECT count(*) FROM hotel_guests WHERE id_company = 1)::text, (:g1_before - 1)::text);
SELECT pg_temp.check('H3 the other tenants are untouched (bookings + guests)', ((SELECT count(*) FROM hotel_bookings WHERE id_company <> 1) + (SELECT count(*) FROM hotel_guests WHERE id_company <> 1))::text, (:b_other_before + :g_other_before)::text);
SELECT pg_temp.check('H4 every other booking row is identical', (SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) FROM hotel_bookings x), :'other_b_hash');
SELECT pg_temp.check('H4b every other guest row is identical', (SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) FROM hotel_guests x), :'other_g_hash');
SELECT pg_temp.check('H5 no sequence was touched (guests)', (SELECT last_value::text FROM pg_sequences WHERE sequencename = 'hotel_guests_id_seq'), :'seq_guests_before');
SELECT pg_temp.check('H5b no sequence was touched (bookings)', (SELECT last_value::text FROM pg_sequences WHERE sequencename = 'hotel_bookings_id_seq'), :'seq_bookings_before');
\i H007_state_check.sql
SELECT pg_temp.check('S4 state check: applied', :'state', 'applied');
-- idempotent
\set apply true
\i H007_remove_owner_test_rows.sql
\set apply false
SELECT pg_temp.check('I1 a second apply is a no-op', current_setting('h007.result'), 'noop');
SELECT pg_temp.check('I1b a second apply changed nothing', (SELECT count(*) FROM hotel_guests WHERE id_company = 1)::text, (:g1_before - 1)::text);
\set id_company 3
\set ON_ERROR_STOP off
\set apply true
\i H007_remove_owner_test_rows.sql
\set apply false
\set ON_ERROR_STOP on
\set id_company 1
SELECT pg_temp.check('I2 after the apply the ids exist nowhere, so any tenant is a no-op (nothing is ever deleted)', current_setting('h007.result'), 'noop');

-- Part 4: the rollback (state now: both rows deleted) -------------------------------------------------------------------------------------------
\set ON_ERROR_STOP off
\set apply true
\setenv H007_GUEST_FILE /tmp/h007_test_does_not_exist.json
\i H007_rollback.sql
\setenv H007_GUEST_FILE /tmp/h007_test_guest.json
SELECT pg_temp.check('R1 rollback with a missing backup file aborts', current_setting('h007.result'), '');
\set guest_id 5
\i H007_rollback.sql
\set guest_id 900001
SELECT pg_temp.check('R2 rollback with ids that differ from the backup aborts', current_setting('h007.result'), '');
\set guest_fp 0123456789abcdef0123456789abcdef
\i H007_rollback.sql
\set guest_fp :guest_fp0
SELECT pg_temp.check('R3 rollback with a wrong fingerprint aborts', current_setting('h007.result'), '');
\set ON_ERROR_STOP on
SELECT pg_temp.check('R3b ...and leaves nothing behind (the insert was undone)', (SELECT count(*) FROM hotel_bookings WHERE id = :booking_id)::text || '/' || (SELECT count(*) FROM hotel_guests WHERE id = :guest_id)::text, '0/0');
\i H007_rollback.sql
\set apply false
SELECT pg_temp.check('R4 rollback restored the rows', current_setting('h007.result'), 'restored');
SELECT pg_temp.check('R4b the restored booking is byte-identical (same fingerprint)', (SELECT md5(b::text) FROM hotel_bookings b WHERE b.id = :booking_id AND b.id_company = :id_company), :'booking_fp0');
SELECT pg_temp.check('R4c the restored guest is byte-identical (same fingerprint)', (SELECT md5(g::text) FROM hotel_guests g WHERE g.id = :guest_id AND g.id_company = :id_company), :'guest_fp0');
SELECT pg_temp.check('R4d both tables are identical to the start (hash of every row)', (SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) FROM hotel_bookings x) || (SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) FROM hotel_guests x), :'all_b_hash' || :'all_g_hash');
SELECT pg_temp.check('R4e the original ids were used and no sequence moved', (SELECT last_value::text FROM pg_sequences WHERE sequencename = 'hotel_guests_id_seq') || '/' || (SELECT last_value::text FROM pg_sequences WHERE sequencename = 'hotel_bookings_id_seq'), :'seq_guests_before' || '/' || :'seq_bookings_before');
\i H007_state_check.sql
SELECT pg_temp.check('S5 state check: rolled_back is the same as before', :'state', 'before');
\set apply true
\i H007_rollback.sql
\set apply false
SELECT pg_temp.check('R5 a second rollback is a no-op', current_setting('h007.result'), 'noop');
-- the rollback refuses a partial state: the booking is deleted by hand while the guest stays
DELETE FROM hotel_bookings WHERE id = :booking_id AND id_company = :id_company;
\set ON_ERROR_STOP off
\set apply true
\i H007_rollback.sql
\set apply false
\set ON_ERROR_STOP on
SELECT pg_temp.check('R6 rollback with only one id present aborts', current_setting('h007.result'), '');
SELECT pg_temp.check('R6b ...and changed nothing', (SELECT count(*) FROM hotel_bookings WHERE id = :booking_id)::text || '/' || (SELECT count(*) FROM hotel_guests WHERE id = :guest_id)::text, '0/1');
-- a full cycle at the end: apply, then rollback, ends identical to the start
\i H007_state_check.sql
SELECT pg_temp.check('S6 state check: partial', :'state', 'partial');
INSERT INTO hotel_bookings OVERRIDING SYSTEM VALUE SELECT (jsonb_populate_record(NULL::hotel_bookings, :'booking_json'::jsonb)).*;
\set apply true
\i H007_remove_owner_test_rows.sql
\i H007_rollback.sql
\set apply false
SELECT pg_temp.check('C1 apply then rollback ends identical to the start (hash of every row of both tables)', (SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) FROM hotel_bookings x) || (SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) FROM hotel_guests x), :'all_b_hash' || :'all_g_hash');
\! rm -f /tmp/h007_test_booking.json /tmp/h007_test_guest.json /tmp/h007_test_guest_other.json
\echo '*** H007 TESTS FINISHED (everything above PASSED; nothing is kept) ***'
ROLLBACK;
