-- H018_payment_corrections.sql  (PROPOSAL: not applied anywhere)
-- An ADMIN corrects what a booking has paid, with a reason. ADDITIVE: two nullable columns, two triggers with their functions, and two more allowed fields in the EXISTING
-- gateway model hotel_booking_payments. No existing row is changed, no new model: neither n8n nor Cloudflare changes.
--   A correction is one more row of hotel_booking_payments. The client sends booking_id, paid_at, method, reason and corrected_total ("how much was really collected in total").
--   It never decides the amount: the BEFORE trigger writes amount = corrected_total - what the cash records already add up to (whatever the client sent is replaced).
--   The AFTER trigger brings hotel_bookings in line in the SAME transaction: amount_paid = corrected_total, payment_status from the total, and pending -> confirmed when money
--   exists (as a payment does today). A confirmed or checked-out booking never goes back. The two H013 audit triggers record both rows with the verified user.
-- Cases: booking marked paid without money  -> corrected_total 0, amount 0: no cash moves, only the booking changes.
--        money received but never recorded   -> positive amount, dated the day it was received.
--        recorded twice, or a wrong amount   -> negative amount; that method cannot go below zero.
-- Rules in the database: verified actor, ADMIN only, same company, booking of that company and not cancelled, 0 <= corrected_total <= total of the booking, reason of 5 to 300
--   characters, no future date, and something must change. The H014 guard still refuses dates inside a closed month. Codes start with PAYFIX_; the v5 gateway shows its generic
--   message for them, so the screen checks the same rules first.
-- An amount of 0 is stored with method 'transfer', so the shift cut (H017) does not list it as a cash payment.
-- Ordinary payments (no reason and no corrected_total) behave exactly as before; an amount of 0 is still refused for them.
-- The CHECK amount <> 0 is replaced by amount <> 0 OR reason IS NOT NULL. No table, column or row is dropped or deleted.
-- Order: H010, H013, H014 and H015 applied, then H018. H017 is optional.
-- Modes (psql variables): (default) DRY RUN, writes nothing | rehearse=true: full path, then ROLLBACK | apply=true: full path, then COMMIT.
-- Safety: ONE transaction, lock_timeout 5s, statement_timeout 30s. CLOCK RULE: do not apply within a minute of :00, :15, :30, :45.
-- Rollback: H018_rollback.sql. State: H018_state_check.sql. Tests: H018_tests.sql. Procedure: H018_RUNBOOK.md.
-- Usage:  psql -X -v ON_ERROR_STOP=1 [-v rehearse=true | -v apply=true] -f H018_payment_corrections.sql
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
SELECT set_config('h018.apply', :'apply', true) AS apply, set_config('h018.rehearse', :'rehearse', true) AS rehearse, set_config('h018.noop', 'false', true) AS noop;

-- Bookings, payments (without the two new columns) and every other crud_models row
CREATE OR REPLACE FUNCTION pg_temp.h018_fp() RETURNS text LANGUAGE sql AS $f$
    SELECT md5(coalesce(string_agg(s.x, '#' ORDER BY s.x), '')) FROM (
        SELECT 'b' || t::text AS x FROM public.hotel_bookings t
        UNION ALL SELECT 'p' || (to_jsonb(t) - 'reason' - 'corrected_total')::text FROM public.hotel_booking_payments t
        UNION ALL SELECT 'm' || t::text FROM public.crud_models t WHERE t.model_name <> 'hotel_booking_payments') s;
$f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h018.apply')::boolean;
    v_rehearse boolean := current_setting('h018.rehearse')::boolean;
    v_base     constant jsonb := '["id_company", "booking_id", "paid_at", "amount", "method"]';
    v_full     constant jsonb := '["id_company", "booking_id", "paid_at", "amount", "method", "reason", "corrected_total"]';
    v_fields   jsonb;
    n int; cols int; fns int; trg int;
    fp0 text; fp1 text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    IF to_regclass('public.hotel_booking_payments') IS NULL OR to_regclass('public.hotel_bookings') IS NULL OR to_regclass('public.crud_models') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H010 is not applied. Nothing was changed.';
    END IF;
    IF to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NULL OR to_regclass('public.vw_booking_payments_effective') IS NULL THEN
        RAISE EXCEPTION 'ABORT: H013 or H015 is not applied. Nothing was changed.';
    END IF;
    SELECT count(*) INTO n FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'O'
       AND ((tgname = 'trg_hotel_audit' AND tgrelid IN ('public.hotel_booking_payments'::regclass, 'public.hotel_bookings'::regclass))
         OR (tgname = 'trg_hotel_period_guard' AND tgrelid = 'public.hotel_booking_payments'::regclass));
    IF n <> 3 THEN RAISE EXCEPTION 'ABORT: the audit triggers (H013) or the closed-month guard (H014) are missing or disabled (found %/3). Nothing was changed.', n; END IF;

    SELECT count(*) INTO n FROM public.crud_models WHERE model_name = 'hotel_booking_payments';
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: expected one hotel_booking_payments model, found %. Nothing was changed.', n; END IF;
    SELECT allowed_fields INTO v_fields FROM public.crud_models WHERE model_name = 'hotel_booking_payments';
    SELECT count(*) INTO cols FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hotel_booking_payments' AND column_name IN ('reason', 'corrected_total');
    fns := (to_regprocedure('public.hotel_h018_correction_before()') IS NOT NULL)::int + (to_regprocedure('public.hotel_h018_correction_after()') IS NOT NULL)::int;
    SELECT count(*) INTO trg FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h018_%';

    IF cols = 2 AND fns = 2 AND trg = 2 AND v_fields = v_full THEN
        PERFORM set_config('h018.noop', 'true', true);
        RAISE NOTICE 'H018: already applied. Nothing was changed.';
        RETURN;
    END IF;
    IF cols = 2 AND fns = 2 AND trg = 2 AND v_fields = v_base THEN
        RAISE EXCEPTION 'ABORT: H018 is installed but switched off. Use H018_rollback.sql with -v enable=true. Nothing was changed.';
    END IF;
    IF cols <> 0 OR fns <> 0 OR trg <> 0 THEN
        RAISE EXCEPTION 'ABORT: H018 is partially present (columns %/2, functions %/2, triggers %/2). Review it. Nothing was changed.', cols, fns, trg;
    END IF;
    IF v_fields IS DISTINCT FROM v_base THEN RAISE EXCEPTION 'ABORT: the allowed fields of hotel_booking_payments are not the ones H010 wrote. Nothing was changed.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.hotel_booking_payments'::regclass AND conname = 'hotel_booking_payments_amount_chk') THEN
        RAISE EXCEPTION 'ABORT: the constraint hotel_booking_payments_amount_chk is missing. Nothing was changed.';
    END IF;
    IF NOT (v_apply OR v_rehearse) THEN
        RAISE NOTICE 'H018 dry run: every precondition holds; it would only create the objects.';
        RETURN;
    END IF;

    LOCK TABLE public.hotel_booking_payments IN ACCESS EXCLUSIVE MODE;
    LOCK TABLE public.hotel_bookings IN SHARE MODE;
    fp0 := pg_temp.h018_fp();

    ALTER TABLE public.hotel_booking_payments
        ADD COLUMN reason text,
        ADD COLUMN corrected_total numeric(12,2),
        DROP CONSTRAINT hotel_booking_payments_amount_chk,
        ADD CONSTRAINT hotel_booking_payments_amount_chk CHECK (amount <> 0 OR reason IS NOT NULL),
        ADD CONSTRAINT hotel_booking_payments_correction_chk CHECK (
            (reason IS NULL AND corrected_total IS NULL)
            OR (reason IS NOT NULL AND corrected_total IS NOT NULL AND corrected_total >= 0 AND length(btrim(reason)) BETWEEN 5 AND 300));

    CREATE FUNCTION public.hotel_h018_correction_before() RETURNS trigger LANGUAGE plpgsql AS $f$
    DECLARE
        v_email text := nullif(btrim(coalesce(current_setting('hotel.actor_email', true), '')), '');
        v_role  text := nullif(btrim(coalesce(current_setting('hotel.actor_role', true), '')), '');
        v_comp  text := nullif(btrim(coalesce(current_setting('hotel.actor_company', true), '')), '');
        b       record;
        v_sum   numeric; v_method numeric; v_status text;
    BEGIN
        IF NEW.reason IS NULL AND NEW.corrected_total IS NULL THEN RETURN NEW; END IF;   -- an ordinary payment
        IF v_email IS NULL OR v_role IS NULL OR v_comp IS NULL THEN RAISE EXCEPTION 'PAYFIX_ACTOR_REQUIRED: a correction needs a verified actor' USING ERRCODE = '42501'; END IF;
        IF v_role <> 'ADMIN' THEN RAISE EXCEPTION 'PAYFIX_ADMIN_ONLY: only the ADMIN role can correct a payment' USING ERRCODE = '42501'; END IF;
        IF v_comp <> NEW.id_company::text THEN RAISE EXCEPTION 'PAYFIX_COMPANY_MISMATCH: the acting company differs from the row company' USING ERRCODE = '42501'; END IF;
        NEW.reason := btrim(coalesce(NEW.reason, ''));
        IF length(NEW.reason) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'PAYFIX_REASON_REQUIRED: the reason needs 5 to 300 characters' USING ERRCODE = '22023'; END IF;
        IF NEW.corrected_total IS NULL OR NEW.corrected_total = 'NaN' OR NEW.corrected_total < 0 THEN
            RAISE EXCEPTION 'PAYFIX_TOTAL_INVALID: the collected total must be zero or more' USING ERRCODE = '22023';
        END IF;
        IF NEW.paid_at IS NULL OR NEW.paid_at > (now() AT TIME ZONE 'America/Mexico_City')::date THEN
            RAISE EXCEPTION 'PAYFIX_DATE_INVALID: the date is missing or in the future' USING ERRCODE = '22023';
        END IF;

        PERFORM set_config('lock_timeout', '5s', true);
        -- The booking row is locked before the payments are added up: two corrections of one booking run one after the other.
        SELECT x.id, lower(btrim(coalesce(x.status, ''))) AS status, lower(btrim(coalesce(x.payment_status, ''))) AS payment_status,
               coalesce(x.total_amount, 0)::numeric AS total, coalesce(x.amount_paid, 0)::numeric AS paid
          INTO b FROM public.hotel_bookings x WHERE x.id = NEW.booking_id AND x.id_company = NEW.id_company FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'PAYFIX_BOOKING_NOT_FOUND: no such booking in this company' USING ERRCODE = '22023'; END IF;
        IF b.status = 'cancelled' THEN RAISE EXCEPTION 'PAYFIX_BOOKING_CANCELLED: a cancelled booking is not corrected' USING ERRCODE = '22023'; END IF;
        IF NEW.corrected_total > b.total THEN RAISE EXCEPTION 'PAYFIX_TOTAL_INVALID: more than the total of the booking' USING ERRCODE = '22023'; END IF;

        SELECT coalesce(sum(p.amount), 0) INTO v_sum FROM public.hotel_booking_payments p WHERE p.booking_id = NEW.booking_id AND p.id_company = NEW.id_company;
        NEW.amount := NEW.corrected_total - v_sum;
        IF NEW.amount = 0 THEN
            v_status := CASE WHEN NEW.corrected_total > 0 AND NEW.corrected_total >= b.total THEN 'paid' WHEN NEW.corrected_total > 0 THEN 'partial' ELSE 'pending' END;
            IF b.paid = NEW.corrected_total AND b.payment_status = v_status THEN
                RAISE EXCEPTION 'PAYFIX_NOTHING_TO_CORRECT: the booking and its payments already say so' USING ERRCODE = '22023';
            END IF;
            NEW.method := 'transfer';
        ELSIF NEW.amount < 0 THEN
            SELECT coalesce(sum(p.amount), 0) INTO v_method FROM public.vw_booking_payments_effective p
             WHERE p.booking_id = NEW.booking_id AND p.id_company = NEW.id_company AND p.effective_method = NEW.method;
            IF v_method + NEW.amount < 0 THEN RAISE EXCEPTION 'PAYFIX_METHOD_SHORT: this booking has less than that recorded with that method' USING ERRCODE = '22023'; END IF;
        END IF;
        RETURN NEW;
    END $f$;

    CREATE FUNCTION public.hotel_h018_correction_after() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
        UPDATE public.hotel_bookings b
           SET amount_paid = NEW.corrected_total,
               payment_status = CASE WHEN NEW.corrected_total > 0 AND NEW.corrected_total >= b.total_amount THEN 'paid' WHEN NEW.corrected_total > 0 THEN 'partial' ELSE 'pending' END,
               status = CASE WHEN NEW.corrected_total > 0 AND lower(btrim(coalesce(b.status, ''))) = 'pending' THEN 'confirmed' ELSE b.status END
         WHERE b.id = NEW.booking_id AND b.id_company = NEW.id_company;
        IF NOT FOUND THEN RAISE EXCEPTION 'PAYFIX_BOOKING_NOT_FOUND: the booking could not be updated' USING ERRCODE = '22023'; END IF;
        RETURN NULL;
    END $f$;

    -- By name, the BEFORE trigger runs ahead of trg_hotel_period_guard, and the AFTER trigger behind trg_hotel_audit (the payment is logged first, then the booking).
    CREATE TRIGGER trg_hotel_h018_correction_before BEFORE INSERT ON public.hotel_booking_payments FOR EACH ROW EXECUTE FUNCTION public.hotel_h018_correction_before();
    CREATE TRIGGER trg_hotel_h018_correction_after AFTER INSERT ON public.hotel_booking_payments FOR EACH ROW WHEN (NEW.corrected_total IS NOT NULL)
        EXECUTE FUNCTION public.hotel_h018_correction_after();

    UPDATE public.crud_models SET allowed_fields = v_full WHERE model_name = 'hotel_booking_payments';

    -- verify
    SELECT count(*) INTO n FROM public.crud_models WHERE model_name = 'hotel_booking_payments' AND allowed_fields = v_full AND NOT (allowed_ops && ARRAY['UPDATE', 'DELETE']);
    IF n <> 1 THEN RAISE EXCEPTION 'ABORT: the payments model must take the two new fields and stay without UPDATE and DELETE. Nothing was changed.'; END IF;
    SELECT count(*) INTO n FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg_hotel_h018_%';
    IF n <> 2 THEN RAISE EXCEPTION 'ABORT: expected 2 H018 triggers, found %. Nothing was changed.', n; END IF;
    fp1 := pg_temp.h018_fp();
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: bookings, payments or other crud_models rows changed during this transaction (fingerprint differs).'; END IF;
    RAISE NOTICE 'H018: objects created; the fingerprint of bookings, payments and the other crud_models rows is unchanged.';
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h018.noop', true), '') = 'true' AS h018_noop \gset
\if :h018_noop
ROLLBACK;
\echo 'H018: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H018 COMMITTED - verify with H018_state_check.sql ***'
\elif :rehearse
ROLLBACK;
\echo '*** H018 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H018 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
