-- H017_rollback.sql: switches the shift cuts OFF without deleting anything. Sets allowed_ops = '{}' on the two models, so the gateway stops serving them and the screen says
-- that the cut is not enabled. The table, its rows, the function, the view and the triggers stay (the history is evidence, and nothing else uses them).
-- To switch it on again: H017_rollback.sql with -v enable=true.
-- Usage: psql -X -v ON_ERROR_STOP=1 [-v apply=true] [-v enable=true] -f H017_rollback.sql      (default: dry run, ends in ROLLBACK)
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
   SET allowed_ops = CASE WHEN NOT :'enable'::boolean THEN '{}'::text[] WHEN model_name = 'hotel_shift_cuts' THEN ARRAY['SELECT', 'INSERT', 'GETALL', 'GETONE'] ELSE ARRAY['SELECT', 'GETALL'] END
 WHERE model_name IN ('hotel_shift_cuts', 'hotel_shift_open');
SELECT model_name, allowed_ops FROM public.crud_models WHERE model_name IN ('hotel_shift_cuts', 'hotel_shift_open') ORDER BY 1;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** H017 ROLLBACK COMMITTED: only allowed_ops of the two models changed ***'
\else
ROLLBACK;
\echo '*** H017 ROLLBACK DRY RUN: nothing changed ***'
\endif
\endif
