-- 131_rollback.sql: puts back the code of sp_offline_capture (130) and update_current_weight() saved by the migration. Nothing is deleted: the records,
-- the ledger and the backup table stay, and the kind check stays wide because recorded livestock rows need it.
-- Livestock records still on a device are refused and stay there. Turn the livestock forms off first (order in 131_RUNBOOK.md).
-- Usage: psql -X -v ON_ERROR_STOP=1 -f 131_rollback.sql                (dry run: ROLLBACK)
--        psql -X -v ON_ERROR_STOP=1 -v apply=true -f 131_rollback.sql  (COMMIT)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '10s';
DO $$
DECLARE
    v record;
BEGIN
    IF to_regclass('public.offline_livestock_backup_131') IS NULL THEN RAISE EXCEPTION 'ABORT: 131 was never applied here.'; END IF;
    IF (SELECT count(*) FROM public.offline_livestock_backup_131 WHERE object_name IN ('sp_offline_capture', 'update_current_weight')) <> 2 THEN
        RAISE EXCEPTION 'ABORT: the saved code is incomplete. Nothing was changed.';
    END IF;
    FOR v IN SELECT b.object_name, b.definition, p.prosrc FROM public.offline_livestock_backup_131 b
               JOIN pg_proc p ON p.proname = b.object_name AND p.pronamespace = 'public'::regnamespace LOOP
        IF v.prosrc NOT LIKE '%131:offline-livestock%' THEN
            RAISE EXCEPTION 'ABORT: % changed after 131. Nothing was changed.', v.object_name;
        END IF;
        EXECUTE v.definition;
    END LOOP;
END $$;
DO $$ BEGIN RAISE NOTICE '131 rollback: OK'; END $$;
\if :{?embedded}
\else
\if :apply
COMMIT;
\echo '*** 131 ROLLBACK COMMITTED ***'
\else
ROLLBACK;
\echo '*** DRY RUN: 131 rollback reverted ***'
\endif
\endif
