-- H018_rollback.sql: switches the payment corrections OFF without deleting anything. The gateway stops accepting reason and corrected_total, so a correction arrives without an
-- amount and the database refuses it. Ordinary payments are not affected. The columns, the triggers and every correction already made stay (they are part of the cash history).
-- To switch it on again: -v enable=true.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v apply=true] [-v enable=true] -f H018_rollback.sql      (default: dry run, ends in ROLLBACK)
\if :{?embedded}
\else
\set ON_ERROR_STOP on
\endif
\if :{?apply}
\else
\set apply false
\endif
\if :{?enable}
\else
\set enable false
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
UPDATE public.crud_models
   SET allowed_fields = CASE WHEN :'enable'::boolean THEN '["id_company", "booking_id", "paid_at", "amount", "method", "reason", "corrected_total"]'::jsonb
                             ELSE '["id_company", "booking_id", "paid_at", "amount", "method"]'::jsonb END
 WHERE model_name = 'hotel_booking_payments'
   AND EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname = 'trg_hotel_h018_correction_before');
SELECT model_name, allowed_fields FROM public.crud_models WHERE model_name = 'hotel_booking_payments';
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** H018 ROLLBACK COMMITTED: only allowed_fields of hotel_booking_payments changed ***'
\else
ROLLBACK;
\echo '*** H018 ROLLBACK DRY RUN: nothing changed ***'
\endif
\endif
