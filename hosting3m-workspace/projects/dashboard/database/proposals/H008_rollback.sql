-- H008_rollback.sql  (PROPOSAL, not applied anywhere)
-- Drops ONLY the constraint hotel_expenses_room_same_company_fkey (the composite foreign key of H008, valid or not valid). Never touches a row, a column, an index,
-- another constraint or the unique constraint hotel_rooms_id_id_company_key. After it, hotel_expenses.room_id has no foreign key again, as before H008.
-- ORDER: run this BEFORE H005_rollback.sql. The key depends on the unique constraint hotel_rooms_id_id_company_key that H005 created, so H005_rollback.sql cannot drop
-- that constraint while this key exists.
--
-- PRECONDITIONS (checked INSIDE the transaction, fail-closed):
--   * hotel_expenses and hotel_rooms exist;
--   * the constraint is absent ("already rolled back": nothing is changed) or it is a foreign key whose definition is exactly
--     FOREIGN KEY (room_id, id_company) REFERENCES hotel_rooms(id, id_company), with or without NOT VALID; any other constraint of that name aborts.
-- ACTION: ALTER TABLE public.hotel_expenses DROP CONSTRAINT hotel_expenses_room_same_company_fkey (no CASCADE).
-- CHECK BEFORE THE END: the constraint is gone and the aggregate md5 over every row of both tables is the one taken before the drop.
--
-- Modes (psql variables)
--   (default)   DRY RUN: checks the preconditions and reports. Takes no lock and writes nothing.
--   apply=true  APPLY: takes the lock, drops the constraint, checks, COMMIT.
-- One transaction, SET LOCAL lock_timeout = '5s' and statement_timeout = '30s'. When applying it first takes LOCK TABLE public.hotel_expenses, public.hotel_rooms IN ACCESS
-- EXCLUSIVE MODE (alphabetical order, one statement), the strongest level, because DROP CONSTRAINT needs an exclusive lock on the table (and the foreign key also locks
-- the referenced table); this is the same lock level as the H005 scripts. CLOCK RULE: do not apply within a minute of :00, :15, :30 or :45.
-- Usage:  psql -X -v ON_ERROR_STOP=1 [-v apply=true] -f H008_rollback.sql
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h008.apply', :'apply', true) AS apply, set_config('h008.noop', '', true) AS noop \gset h008_cfg_

CREATE OR REPLACE FUNCTION pg_temp.h008_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text; b text;
BEGIN
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO a FROM public.hotel_expenses x;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO b FROM public.hotel_rooms x;
    RETURN md5(a || '|' || b);
END $f$;

DO $$
DECLARE
    v_apply   boolean := current_setting('h008.apply')::boolean;
    v_fk      constant text := 'hotel_expenses_room_same_company_fkey';
    v_def     constant text := 'FOREIGN KEY (room_id, id_company) REFERENCES hotel_rooms(id, id_company)';
    v_found   boolean := false;
    v_contype "char";
    v_cdef    text;
    fp0       text;
    fp1       text;
BEGIN
    IF to_regclass('public.hotel_expenses') IS NULL OR to_regclass('public.hotel_rooms') IS NULL THEN
        RAISE EXCEPTION 'ABORT: hotel_expenses or hotel_rooms does not exist. Nothing was changed.';
    END IF;
    IF v_apply THEN
        LOCK TABLE public.hotel_expenses, public.hotel_rooms IN ACCESS EXCLUSIVE MODE;
    END IF;

    SELECT true, c.contype, pg_get_constraintdef(c.oid) INTO v_found, v_contype, v_cdef
      FROM pg_constraint c WHERE c.conrelid = 'public.hotel_expenses'::regclass AND c.conname = v_fk;
    v_found := coalesce(v_found, false);
    IF NOT v_found THEN
        PERFORM set_config('h008.noop', 'true', true);
        RAISE NOTICE 'H008 rollback: already rolled back (% does not exist). Nothing was changed.', v_fk;
        RETURN;
    END IF;
    IF v_contype <> 'f' OR replace(v_cdef, ' NOT VALID', '') <> v_def THEN
        RAISE EXCEPTION 'ABORT: the name % exists but it is not the expected foreign key (found: %). It is not dropped. Review it. Nothing was changed.', v_fk, v_cdef;
    END IF;

    fp0 := pg_temp.h008_fp();
    IF NOT v_apply THEN
        RAISE NOTICE 'H008 rollback dry run: every precondition holds; % (%) would be dropped. No lock was taken.', v_fk, v_cdef;
        RETURN;
    END IF;

    ALTER TABLE public.hotel_expenses DROP CONSTRAINT hotel_expenses_room_same_company_fkey;

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.hotel_expenses'::regclass AND conname = v_fk) THEN
        RAISE EXCEPTION 'ABORT: the constraint still exists after the drop. Nothing was changed.';
    END IF;
    fp1 := pg_temp.h008_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: the data of hotel_expenses or hotel_rooms changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H008 rollback: % dropped; the fingerprint of every row of both tables is unchanged.', v_fk;
END $$;

-- @@FINALIZE
SELECT coalesce(current_setting('h008.noop', true), '') = 'true' AS h008_noop \gset
\if :h008_noop
ROLLBACK;
\echo 'H008 rollback: already rolled back, nothing changed'
\elif :apply
COMMIT;
\echo '*** H008 ROLLBACK COMMITTED - verify with H008_state_check.sql -v expect=rolled_back ***'
\else
ROLLBACK;
\echo '*** H008 ROLLBACK DRY RUN: nothing changed ***'
\endif
