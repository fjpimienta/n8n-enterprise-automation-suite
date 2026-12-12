-- H011_backfill_booking_payments.sql  (PROPOSAL: not applied anywhere)
-- Backfills hotel_booking_payments (created by H010) from the existing bookings of ONE company, so every amount already collected is counted once, on one day.
-- It only INSERTS. It never updates or deletes a row, never touches hotel_bookings.amount_paid, and is idempotent: each booking receives only the DIFFERENCE between its collected amount and the sum of its payments, so it can be re-run as a catch-up after the frontend deploy.
--
-- Which bookings: id_company = :company (REQUIRED, no default; the production hotel is company 1; the H001 test tenant is excluded simply because it is another id),
-- status not 'cancelled' (cancelled money is treated as refunded, as the app does today) and payment_status 'paid' or 'partial'.
-- Amount (the collection rule of the app): paid -> amount_paid when > 0, otherwise total_amount; partial -> amount_paid. Rows with amount 0 are skipped.
-- Method: payment_method of the booking; NULL or empty (old data, all of it was cash) -> 'cash'. Any other value than cash/transfer/credit_card aborts (fail-closed).
-- Date (EVERY row is APPROXIMATED; only payments recorded by the app after this change are RECORDED):
--   check-in day already past or today  -> paid_at = check-in day (Mexico City; midnight UTC keeps its UTC day), date_source = APPROXIMATED_CHECK_IN. This keeps every
--                                          period that was already reported unchanged.
--   check-in day in the future          -> paid_at = day of created_at, date_source = APPROXIMATED_CREATED_AT (best estimate of when the advance was received).
--
-- Modes: (default) DRY RUN (computes and prints the counts, writes nothing, takes no lock) | rehearse=true (full path, ROLLBACK) | apply=true (full path, COMMIT).
-- Safety: ONE transaction, lock_timeout 5s, statement_timeout 30s, LOCK TABLE hotel_booking_payments, hotel_bookings IN SHARE ROW EXCLUSIVE MODE when it writes.
-- Verified inside the transaction (fail-closed): every inserted row belongs to :company and is approximated; the sum inserted equals the expected total; the view
-- vw_booking_payment_drift has 0 rows for :company; hotel_bookings, hotel_expenses and hotel_capital_injections are byte-identical (md5 fingerprint); payments of
-- other companies are unchanged. CLOCK RULE: do not apply within a minute of :00, :15, :30 or :45.
-- Rollback: H010_rollback.sql (disables the models; rows are kept, never deleted). Procedure: H010_RUNBOOK.md. Tests: H010_tests.sql.
-- Usage:  psql -X -v ON_ERROR_STOP=1 -v company=1 [-v rehearse=true | -v apply=true] -f H011_backfill_booking_payments.sql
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
\if :{?company}
\else
\set company ''
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h011.apply', :'apply', true) AS apply, set_config('h011.rehearse', :'rehearse', true) AS rehearse,
       set_config('h011.company', :'company', true) AS company, set_config('h011.noop', 'false', true) AS noop;

CREATE OR REPLACE FUNCTION pg_temp.h011_fp() RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text; b text; c text;
BEGIN
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO a FROM public.hotel_bookings x;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO b FROM public.hotel_expenses x;
    SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) INTO c FROM public.hotel_capital_injections x;
    RETURN md5(a || '|' || b || '|' || c);
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h011.apply')::boolean;
    v_rehearse boolean := current_setting('h011.rehearse')::boolean;
    v_company  text := current_setting('h011.company');
    v_co       integer;
    v_write    boolean;
    n          bigint;
    v_total    numeric;
    v_ins      bigint;
    v_ins_sum  numeric;
    v_other0   bigint;
    v_other1   bigint;
    v_unmapped bigint;
    fp0        text;
    fp1        text;
    r          record;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    IF v_company !~ '^[0-9]+$' OR v_company::integer < 1 THEN RAISE EXCEPTION 'ABORT: -v company=<id_company> is required (got "%"). Nothing was changed.', v_company; END IF;
    v_co := v_company::integer;
    v_write := v_apply OR v_rehearse;

    IF to_regclass('public.hotel_booking_payments') IS NULL OR to_regclass('public.vw_booking_payment_drift') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H010 is not applied (hotel_booking_payments or vw_booking_payment_drift is missing). Nothing was changed.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.companys WHERE id_company = v_co) THEN RAISE EXCEPTION 'ABORT: company % does not exist. Nothing was changed.', v_co; END IF;
    IF v_write THEN LOCK TABLE public.hotel_booking_payments, public.hotel_bookings IN SHARE ROW EXCLUSIVE MODE; END IF;

    -- unknown payment methods on collectable bookings abort (fail-closed)
    SELECT count(*) INTO v_unmapped FROM public.hotel_bookings b
     WHERE b.id_company = v_co AND lower(btrim(coalesce(b.status, ''))) <> 'cancelled' AND lower(btrim(coalesce(b.payment_status, ''))) IN ('paid', 'partial')
       AND btrim(coalesce(b.payment_method, '')) <> '' AND lower(btrim(b.payment_method)) NOT IN ('cash', 'transfer', 'credit_card');
    IF v_unmapped <> 0 THEN RAISE EXCEPTION 'ABORT: % collectable booking(s) have a payment_method other than cash/transfer/credit_card. Review them first. Nothing was changed.', v_unmapped; END IF;

    fp0 := pg_temp.h011_fp();
    SELECT count(*) INTO v_other0 FROM public.hotel_booking_payments WHERE id_company <> v_co;

    DROP TABLE IF EXISTS pg_temp.h011_cand;
    CREATE TEMP TABLE h011_cand ON COMMIT DROP AS
    WITH base AS (
        SELECT b.id AS booking_id, b.id_company,
               CASE WHEN (b.check_in AT TIME ZONE 'UTC')::time = time '00:00' THEN (b.check_in AT TIME ZONE 'UTC')::date
                    ELSE (b.check_in AT TIME ZONE 'America/Mexico_City')::date END AS check_day,
               -- created_at is timestamp WITHOUT time zone stored in UTC: label it UTC first, then convert to Mexico City, then take the day
               ((b.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City')::date AS created_day,
               (CASE WHEN lower(btrim(coalesce(b.payment_status, ''))) = 'paid' THEN CASE WHEN coalesce(b.amount_paid, 0) > 0 THEN b.amount_paid ELSE coalesce(b.total_amount, 0) END
                    ELSE coalesce(b.amount_paid, 0) END)
               - coalesce((SELECT sum(p.amount) FROM public.hotel_booking_payments p WHERE p.booking_id = b.id AND p.id_company = b.id_company), 0) AS amount,
               CASE WHEN btrim(coalesce(b.payment_method, '')) = '' THEN 'cash' ELSE lower(btrim(b.payment_method)) END AS method
          FROM public.hotel_bookings b
         WHERE b.id_company = v_co AND lower(btrim(coalesce(b.status, ''))) <> 'cancelled' AND lower(btrim(coalesce(b.payment_status, ''))) IN ('paid', 'partial'))
    SELECT booking_id, id_company, round(amount, 2) AS amount, method,
           CASE WHEN check_day > (now() AT TIME ZONE 'America/Mexico_City')::date THEN least(created_day, check_day) ELSE check_day END AS paid_at,
           CASE WHEN check_day > (now() AT TIME ZONE 'America/Mexico_City')::date THEN 'APPROXIMATED_CREATED_AT' ELSE 'APPROXIMATED_CHECK_IN' END AS date_source
      FROM base WHERE round(amount, 2) <> 0;

    -- Catch-up rule: a candidate is the DIFFERENCE between what the booking says was collected and the sum of its payments, so a booking that
    -- already has payments (written by the new frontend, or by an earlier run) only receives what is missing. A negative difference cannot be
    -- backfilled (payments immutable): it aborts for manual review.
    SELECT count(*) INTO v_unmapped FROM h011_cand WHERE amount < 0;
    IF v_unmapped <> 0 THEN RAISE EXCEPTION 'ABORT: % booking(s) have MORE payments than collected amount. Review them manually. Nothing was changed.', v_unmapped; END IF;

    SELECT count(*), coalesce(sum(amount), 0) INTO n, v_total FROM h011_cand;
    FOR r IN SELECT date_source, method, count(*) AS bookings, sum(amount) AS total FROM h011_cand GROUP BY 1, 2 ORDER BY 1, 2 LOOP
        RAISE NOTICE 'H011 candidate: % / % -> % booking(s), total %', r.date_source, r.method, r.bookings, r.total;
    END LOOP;
    RAISE NOTICE 'H011 company %: % payment(s) to create, total %.', v_co, n, v_total;
    IF n = 0 THEN
        PERFORM set_config('h011.noop', 'true', true);
        RAISE NOTICE 'H011: nothing to backfill (already applied or nothing collected). Nothing was changed.';
        RETURN;
    END IF;
    IF NOT v_write THEN
        RAISE NOTICE 'H011 dry run: would insert % approximated payment(s). No lock was taken.', n;
        RETURN;
    END IF;

    WITH ins AS (
        INSERT INTO public.hotel_booking_payments (id_company, booking_id, paid_at, amount, method, date_source, created_by)
        SELECT id_company, booking_id, paid_at, amount, method, date_source, NULL FROM h011_cand
        RETURNING amount)
    SELECT count(*), coalesce(sum(amount), 0) INTO v_ins, v_ins_sum FROM ins;
    IF v_ins <> n OR v_ins_sum <> v_total THEN RAISE EXCEPTION 'ABORT: inserted % row(s) / % (expected % / %). Nothing was changed.', v_ins, v_ins_sum, n, v_total; END IF;
    SELECT count(*) INTO v_other1 FROM public.hotel_booking_payments WHERE id_company <> v_co;
    IF v_other1 <> v_other0 THEN RAISE EXCEPTION 'ABORT: payments of another company changed. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM public.vw_booking_payment_drift WHERE id_company = v_co;
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % booking(s) still differ from the sum of their payments after the backfill. Nothing was changed.', n; END IF;
    fp1 := pg_temp.h011_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: hotel_bookings, hotel_expenses or hotel_capital_injections changed (fingerprint differs).'; END IF;
    RAISE NOTICE 'H011: % payment(s) inserted (all approximated); the view shows 0 differences; the source tables are unchanged.', v_ins;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h011.noop', true), '') = 'true' AS h011_noop \gset
\if :h011_noop
ROLLBACK;
\echo 'H011: nothing to do, nothing changed'
\elif :apply
COMMIT;
\echo '*** H011 COMMITTED - verify with H010_state_check.sql ***'
\elif :rehearse
ROLLBACK;
\echo '*** H011 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H011 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
