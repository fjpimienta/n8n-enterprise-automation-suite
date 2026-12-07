-- H008_expenses_room_same_company_fk.sql  (PROPOSAL, BATCH 3: not applied anywhere)
-- Binds hotel_expenses.room_id to a room of the SAME company. Today hotel_expenses.room_id has no foreign key at all (H005 left it out on purpose), so nothing stops an
-- expense from pointing to a room of another company or to a room that does not exist. H008 adds ONE composite foreign key, in two phases:
--   phase=add       ALTER TABLE hotel_expenses ADD CONSTRAINT hotel_expenses_room_same_company_fkey FOREIGN KEY (room_id, id_company)
--                   REFERENCES hotel_rooms (id, id_company) NOT VALID   (MATCH SIMPLE, NO ACTION, like the eight composite keys of H005).
--                   From then on every INSERT, and every UPDATE that changes room_id or id_company, is checked; the rows that already exist are not.
--   phase=validate  ALTER TABLE hotel_expenses VALIDATE CONSTRAINT hotel_expenses_room_same_company_fkey   (checks the rows that already exist).
-- No unique constraint is created: the target UNIQUE (id, id_company) of hotel_rooms (hotel_rooms_id_id_company_key) is the one H005 created and must already exist.
-- The existing columns, indexes (idx_expenses_room stays) and data are untouched; no DROP, no DELETE, no TRUNCATE.
--
-- WHAT CHANGES FOR WRITERS (intended): a room_id of another company, or of a room that does not exist, is refused with SQLSTATE 23503 and the name of this constraint
-- (it contains "_same_company_fkey", like the H005 ones). A NULL room_id still passes (MATCH SIMPLE): expenses that are not tied to a room stay valid. Physically deleting a
-- room that still has expenses now fails (NO ACTION); the application only deactivates rooms.
--
-- EXPECTED PRE-STATE (production, verified by the owner; every item is re-checked INSIDE the transaction, fail-closed):
--   hotel_expenses.id, hotel_expenses.id_company, hotel_rooms.id and hotel_rooms.id_company are integer NOT NULL; hotel_expenses.room_id is integer and nullable;
--   hotel_expenses.room_id has no foreign key; hotel_rooms_id_id_company_key is UNIQUE (id, id_company) and validated; the name hotel_expenses_room_same_company_fkey is free;
--   neither table has a (non internal) trigger; no expense has a room_id without a room, and none points to a room of another company (both counts are 0).
--
-- Modes (psql variables; phase is REQUIRED)
--   (default)        DRY RUN: checks every precondition and prints the counts. Takes no table lock and writes nothing.
--   rehearse=true    REHEARSAL: takes the lock (phase=add) and runs the FULL path inside the transaction, then ends in ROLLBACK.
--   apply=true       APPLY: the same path, then COMMIT. Cannot be combined with rehearse=true (the script aborts).
-- Safety
--   * ONE transaction per run, SET LOCAL lock_timeout = '5s' and statement_timeout = '30s': if a table is busy the script gives up instead of waiting.
--   * phase=add, when it writes: LOCK TABLE public.hotel_expenses, public.hotel_rooms IN SHARE ROW EXCLUSIVE MODE (alphabetical order, ONE statement), taken BEFORE any
--     precondition is read. ADD FOREIGN KEY needs SHARE ROW EXCLUSIVE on both tables anyway; it blocks writes to them for a moment, never reads.
--   * phase=validate takes NO explicit lock: VALIDATE CONSTRAINT takes SHARE UPDATE EXCLUSIVE on hotel_expenses and ROW SHARE on hotel_rooms, so normal reads and writes continue.
--   * Idempotent: if the constraint already exists as expected, phase=add says "already applied" and phase=validate (when it is already valid) says "already validated"; nothing changes.
--   * Data is never touched: an aggregate md5 over every row of both tables is taken after the lock and compared before the end of the transaction.
--   * CLOCK RULE: do not apply within a minute of :00, :15, :30 or :45 (the scheduled pre-reservation cleaner runs then).
-- Rollback: H008_rollback.sql (drops only this named constraint, never a row; do it BEFORE H005_rollback.sql, which drops the unique constraint this key depends on).
-- State: H008_state_check.sql. Procedure: H008_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 -v phase=add|validate [-v rehearse=true | -v apply=true] -f H008_expenses_room_same_company_fk.sql
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
\if :{?rehearse}
\else
\set rehearse false
\endif
\if :{?phase}
\else
\set phase ''
\endif
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h008.apply', :'apply', true) AS apply, set_config('h008.rehearse', :'rehearse', true) AS rehearse,
       set_config('h008.phase', :'phase', true) AS phase, set_config('h008.noop', '', true) AS noop \gset h008_cfg_

-- aggregate fingerprint of every row of both tables (data is never touched by this script)
CREATE OR REPLACE FUNCTION pg_temp.h008_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text; b text;
BEGIN
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO a FROM public.hotel_expenses x;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO b FROM public.hotel_rooms x;
    RETURN md5(a || '|' || b);
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h008.apply')::boolean;
    v_rehearse boolean := current_setting('h008.rehearse')::boolean;
    v_phase    text := current_setting('h008.phase');
    v_write    boolean;
    v_fk       constant text := 'hotel_expenses_room_same_company_fkey';
    v_uq       constant text := 'hotel_rooms_id_id_company_key';
    v_def      constant text := 'FOREIGN KEY (room_id, id_company) REFERENCES hotel_rooms(id, id_company)';   -- the definition, without NOT VALID
    n          bigint;
    v_att      smallint;
    v_found    boolean := false;
    v_contype  "char";
    v_valid    boolean;
    v_cdef     text;
    v_others   text;
    v_orphan   bigint;
    v_other    bigint;
    v_null     bigint;
    fp0        text;
    fp1        text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    IF v_phase NOT IN ('add', 'validate') THEN RAISE EXCEPTION 'ABORT: -v phase=add or -v phase=validate is required (got "%"). Nothing was changed.', v_phase; END IF;
    v_write := v_apply OR v_rehearse;

    IF to_regclass('public.hotel_expenses') IS NULL OR to_regclass('public.hotel_rooms') IS NULL THEN
        RAISE EXCEPTION 'ABORT: hotel_expenses or hotel_rooms does not exist. Nothing was changed.';
    END IF;

    -- phase=add takes the lock FIRST (alphabetical order, one statement), then reads every precondition
    IF v_phase = 'add' AND v_write THEN
        LOCK TABLE public.hotel_expenses, public.hotel_rooms IN SHARE ROW EXCLUSIVE MODE;
    END IF;

    -- column types and nullability (fail-closed)
    SELECT count(*) INTO n FROM pg_attribute a
     WHERE a.attrelid = 'public.hotel_expenses'::regclass AND NOT a.attisdropped
       AND ((a.attname IN ('id', 'id_company') AND format_type(a.atttypid, a.atttypmod) = 'integer' AND a.attnotnull)
         OR (a.attname = 'room_id' AND format_type(a.atttypid, a.atttypmod) = 'integer' AND NOT a.attnotnull));
    IF n <> 3 THEN RAISE EXCEPTION 'ABORT: hotel_expenses.id and id_company must be integer NOT NULL and room_id integer nullable (matching columns: % of 3). Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM pg_attribute a
     WHERE a.attrelid = 'public.hotel_rooms'::regclass AND NOT a.attisdropped
       AND a.attname IN ('id', 'id_company') AND format_type(a.atttypid, a.atttypmod) = 'integer' AND a.attnotnull;
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: hotel_rooms.id and id_company must be integer NOT NULL (matching columns: % of 2). Nothing was changed.', n; END IF;

    -- the target unique constraint (created by H005) exists as expected and is validated
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.hotel_rooms'::regclass AND conname = v_uq AND contype = 'u'
                    AND convalidated AND pg_get_constraintdef(oid) = 'UNIQUE (id, id_company)') THEN
        RAISE EXCEPTION 'ABORT: % is missing on hotel_rooms or is not UNIQUE (id, id_company) and validated (apply H005 first). Nothing was changed.', v_uq;
    END IF;

    -- no (non internal) trigger on either table
    SELECT count(*) INTO n FROM pg_trigger WHERE tgrelid = ANY (ARRAY['public.hotel_expenses', 'public.hotel_rooms']::regclass[]) AND NOT tgisinternal;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % trigger(s) on hotel_expenses or hotel_rooms. Review them first. Nothing was changed.', n; END IF;

    -- this constraint: absent, or exactly as expected
    SELECT attnum INTO v_att FROM pg_attribute WHERE attrelid = 'public.hotel_expenses'::regclass AND attname = 'room_id' AND NOT attisdropped;
    SELECT true, c.contype, c.convalidated, pg_get_constraintdef(c.oid) INTO v_found, v_contype, v_valid, v_cdef
      FROM pg_constraint c WHERE c.conrelid = 'public.hotel_expenses'::regclass AND c.conname = v_fk;
    v_found := coalesce(v_found, false);
    IF v_found AND (v_contype <> 'f' OR replace(v_cdef, ' NOT VALID', '') <> v_def OR (v_valid AND v_cdef LIKE '% NOT VALID') OR (NOT v_valid AND v_cdef NOT LIKE '% NOT VALID')) THEN
        RAISE EXCEPTION 'ABORT: the name % exists but it is not the expected foreign key (found: %). Review it. Nothing was changed.', v_fk, v_cdef;
    END IF;

    -- any OTHER foreign key on hotel_expenses.room_id
    SELECT string_agg(c.conname, ', ' ORDER BY c.conname) INTO v_others FROM pg_constraint c
     WHERE c.conrelid = 'public.hotel_expenses'::regclass AND c.contype = 'f' AND c.conkey @> ARRAY[v_att]::smallint[] AND c.conname <> v_fk;
    IF v_others IS NOT NULL THEN
        RAISE EXCEPTION 'ABORT: hotel_expenses.room_id already has another foreign key (%). Review it. Nothing was changed.', v_others;
    END IF;

    -- the three counts (aggregates only)
    SELECT count(*) FILTER (WHERE e.room_id IS NOT NULL AND r.id IS NULL),
           count(*) FILTER (WHERE r.id IS NOT NULL AND r.id_company <> e.id_company),
           count(*) FILTER (WHERE e.room_id IS NULL)
      INTO v_orphan, v_other, v_null
      FROM public.hotel_expenses e LEFT JOIN public.hotel_rooms r ON r.id = e.room_id;
    RAISE NOTICE 'H008 counts: expenses with a room_id that has no room = %, expenses whose room belongs to another company = %, expenses without a room_id = % (informational).', v_orphan, v_other, v_null;

    fp0 := pg_temp.h008_fp();

    IF v_phase = 'add' THEN
        IF v_found THEN
            PERFORM set_config('h008.noop', 'true', true);
            RAISE NOTICE 'H008 phase=add: already applied (% exists as expected, %). Nothing was changed.', v_fk, CASE WHEN v_valid THEN 'validated' ELSE 'not validated yet' END;
            RETURN;
        END IF;
        IF v_orphan <> 0 OR v_other <> 0 THEN
            RAISE EXCEPTION 'ABORT: % expense(s) have a room_id without a room and % point to a room of another company; both must be 0. Nothing was changed.', v_orphan, v_other;
        END IF;
        IF NOT v_write THEN
            RAISE NOTICE 'H008 phase=add dry run: every precondition holds; % would be added NOT VALID. No lock was taken.', v_fk;
            RETURN;
        END IF;
        ALTER TABLE public.hotel_expenses ADD CONSTRAINT hotel_expenses_room_same_company_fkey
            FOREIGN KEY (room_id, id_company) REFERENCES public.hotel_rooms (id, id_company) NOT VALID;
        -- verify: exists, not validated, exact definition; fingerprint unchanged
        SELECT c.convalidated, pg_get_constraintdef(c.oid) INTO v_valid, v_cdef FROM pg_constraint c
         WHERE c.conrelid = 'public.hotel_expenses'::regclass AND c.conname = v_fk AND c.contype = 'f';
        IF v_cdef IS NULL OR v_valid OR v_cdef <> v_def || ' NOT VALID' THEN
            RAISE EXCEPTION 'ABORT: the constraint was not created as expected (found: %). Nothing was changed.', coalesce(v_cdef, 'nothing');
        END IF;
        fp1 := pg_temp.h008_fp();
        IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of hotel_expenses or hotel_rooms changed during this transaction (fingerprint differs).'; END IF;
        RAISE NOTICE 'H008 phase=add: % added NOT VALID; the fingerprint of every row of both tables is unchanged.', v_fk;
    ELSE
        IF NOT v_found THEN
            RAISE EXCEPTION 'ABORT: % does not exist: run phase=add first. Nothing was changed.', v_fk;
        END IF;
        IF v_valid THEN
            PERFORM set_config('h008.noop', 'true', true);
            RAISE NOTICE 'H008 phase=validate: already validated (% is valid). Nothing was changed.', v_fk;
            RETURN;
        END IF;
        IF v_orphan <> 0 OR v_other <> 0 THEN
            RAISE EXCEPTION 'ABORT: % expense(s) have a room_id without a room and % point to a room of another company; both must be 0 before validating. Nothing was changed.', v_orphan, v_other;
        END IF;
        IF NOT v_write THEN
            RAISE NOTICE 'H008 phase=validate dry run: every precondition holds; % would be validated (lighter lock, no table is blocked).', v_fk;
            RETURN;
        END IF;
        ALTER TABLE public.hotel_expenses VALIDATE CONSTRAINT hotel_expenses_room_same_company_fkey;
        SELECT c.convalidated, pg_get_constraintdef(c.oid) INTO v_valid, v_cdef FROM pg_constraint c
         WHERE c.conrelid = 'public.hotel_expenses'::regclass AND c.conname = v_fk AND c.contype = 'f';
        IF NOT coalesce(v_valid, false) OR v_cdef IS DISTINCT FROM v_def THEN
            RAISE EXCEPTION 'ABORT: the constraint is not valid with the expected definition after VALIDATE (found: %). Nothing was changed.', coalesce(v_cdef, 'nothing');
        END IF;
        fp1 := pg_temp.h008_fp();
        IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of hotel_expenses or hotel_rooms changed during this transaction (fingerprint differs).'; END IF;
        RAISE NOTICE 'H008 phase=validate: % validated; the fingerprint of every row of both tables is unchanged.', v_fk;
    END IF;
END $$;

SELECT conname, convalidated, pg_get_constraintdef(oid) AS definition
  FROM pg_constraint
 WHERE conrelid = 'public.hotel_expenses'::regclass AND conname = 'hotel_expenses_room_same_company_fkey';

-- @@FINALIZE
SELECT coalesce(current_setting('h008.noop', true), '') = 'true' AS h008_noop \gset
\if :h008_noop
ROLLBACK;
\echo 'H008: nothing to do, nothing changed'
\elif :apply
COMMIT;
\echo '*** H008 COMMITTED - verify with H008_state_check.sql ***'
\elif :rehearse
ROLLBACK;
\echo '*** H008 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H008 DRY RUN: rolled back, nothing changed ***'
\endif
