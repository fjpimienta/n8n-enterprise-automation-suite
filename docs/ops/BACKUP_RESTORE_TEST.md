# Backup restore test: production PostgreSQL

Purpose: prove that a production backup of `hosting3m_db` can actually be restored, and measure how long it takes. **Production is never written to.** The restore happens in a disposable container with no volumes, on a machine that is not the VPS (your laptop).

Target: container `n8n-enterprise-db` (image `ankane/pgvector`, PostgreSQL 15.4), database `hosting3m_db`, user `n8n_user`. Same rehearsal approach as `H010_RUNBOOK.md` step 3 (disposable container) and `workflows/09-MCP-Agent-Cattle/v6/repro-phase5/rehearsal/README.md` (fresh restored database, never the local daily mirror).

Frequency: after every change to the backup job, and at least once per quarter. Record each run in the table at the end.

> The daily local mirror (`backup_postgres_vps_to_local.sh`) is **not** a valid restore test: it can keep objects the dump does not contain. Always restore into a fresh container.

> **Automated version for the scheduled, GPG-encrypted backups:** [`restore_test/restore_test.sh`](restore_test/restore_test.sh) picks the newest `hosting3m_db_*.dump.gpg` from `~/backups/hosting3m/auto`, verifies its SHA256, decrypts it into a private temp dir, restores it into a disposable container (`purpose=restore-test`, no network, no ports) and compares it with production read-only. Use `--skip-prod` for the local half only. The manual steps below remain valid for a fresh dump.

> **n8n backups (`n8n_db` + `n8n_config`):** [`restore_test/restore_test_n8n.sh`](restore_test/restore_test_n8n.sh) does the same for the n8n side: it restores `n8n_db` into a disposable container, compares workflows, credentials (ids and types only), webhooks, users, projects and executions with production using counts and hashes (read-only), checks that the `.env` key and `n8n_data/config` agree, and proves with n8n's own cipher class (no n8n process, no network) that the restored credentials decrypt with that key. See the header of the script for options and exit codes.

## 0. Preconditions

- Docker on the laptop; `ssh vps` works; at least 3x the dump size in free disk.
- Pin the same image as production. Read it first (read-only): `ssh vps "docker inspect n8n-enterprise-db --format '{{.Config.Image}} {{.Image}}'"` and `ssh vps "docker exec n8n-enterprise-db postgres --version"`. Use that exact tag below instead of `latest` if it differs.
- Never use production credentials in the disposable container: it gets its own throwaway password.

## 1. Take a fresh dump (read-only on production)

`pg_dump` only reads. Run it on the VPS and keep the file outside the repo with mode 600.

```bash
STAMP=$(date +%F_%H%M)
ssh vps "umask 077; docker exec n8n-enterprise-db pg_dump -U n8n_user -Fc hosting3m_db > /root/backups/hosting3m_db_restoretest_${STAMP}.dump && ls -l /root/backups/hosting3m_db_restoretest_${STAMP}.dump"
mkdir -p ~/restore-test && chmod 700 ~/restore-test
scp vps:/root/backups/hosting3m_db_restoretest_${STAMP}.dump ~/restore-test/ && chmod 600 ~/restore-test/*.dump
```

To test the **scheduled** backup instead of a fresh dump, copy the newest file from the real backup location in place of the dump above and note its timestamp in the log; that is the stronger test.

## 2. Capture production fingerprints (read-only)

Row counts of the main tables and a few business totals, taken as close to the dump time as possible. Counts may differ slightly if the system is in use; compare with that tolerance in mind.

```bash
ssh vps "docker exec -i n8n-enterprise-db psql -U n8n_user -d hosting3m_db -X -A -F'|' -v ON_ERROR_STOP=1" <<'SQL' | tee ~/restore-test/prod_fingerprint_${STAMP}.txt
SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY relname;
SELECT 'companies', count(*) FROM public.companys;
SELECT 'schema_objects', count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace;
SELECT 'functions', count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace;
SQL
```

`n_live_tup` is an estimate. For exact counts of key tables use `SELECT count(*)` (for example `hotel_bookings`, `hotel_guests`, `crud_models`, `users`).

## 3. Start a disposable PostgreSQL

No volume, no published port beyond localhost, removed at the end.

```bash
docker run -d --name restore-test-db --rm \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 16)" -e POSTGRES_USER=n8n_user -e POSTGRES_DB=postgres \
  -p 127.0.0.1:55432:5432 ankane/pgvector:latest
until docker exec restore-test-db pg_isready -U n8n_user; do sleep 1; done
```

## 4. Check the file, then restore

```bash
DUMP=~/restore-test/hosting3m_db_restoretest_${STAMP}.dump
docker cp "$DUMP" restore-test-db:/tmp/restore.dump
# 4a. The archive is readable and has the expected number of entries
docker exec restore-test-db pg_restore --list /tmp/restore.dump | wc -l
# 4b. Restore into a fresh database; time it
docker exec restore-test-db psql -U n8n_user -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE hosting3m_restore_test"
time docker exec restore-test-db pg_restore -U n8n_user -d hosting3m_restore_test --no-owner --no-privileges --exit-on-error /tmp/restore.dump
```

If `pg_restore` fails on `CREATE EXTENSION vector`, the image is not the production one: fix the image, do not remove the extension from the dump. Without `--exit-on-error`, read every error printed and explain it in the log.

## 5. Validate

```bash
docker exec -i restore-test-db psql -U n8n_user -d hosting3m_restore_test -X -A -F'|' -v ON_ERROR_STOP=1 <<'SQL' | tee ~/restore-test/restored_fingerprint_${STAMP}.txt
ANALYZE;
SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY relname;
SELECT 'companies', count(*) FROM public.companys;
SELECT 'schema_objects', count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace;
SELECT 'functions', count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace;
SQL
diff <(sort ~/restore-test/prod_fingerprint_${STAMP}.txt) <(sort ~/restore-test/restored_fingerprint_${STAMP}.txt) && echo "FINGERPRINTS MATCH"
```

Pass criteria:
1. `pg_restore` finished with no errors (or every error explained).
2. Schema object and function counts equal production exactly.
3. Row counts equal production (small tolerance only for tables that changed between dump and fingerprint; explain any difference).
4. Business sanity check: for the hotel, `H010_state_check.sql` (read-only) runs against the restored database and reports the state expected in production (`-v company=1 -v expect=applied`, once H010 is applied). Drift view `vw_booking_payment_drift` returns 0 rows.
5. Tenant check: `SELECT id_company, count(*) FROM hotel_bookings GROUP BY 1` returns the same split as production.

## 6. Tear down and clean up

```bash
docker stop restore-test-db        # --rm removes the container and its data
shred -u ~/restore-test/*.dump 2>/dev/null || rm -f ~/restore-test/*.dump   # dumps hold real guest data
```

Delete the server-side copy only after you have checked it is not the only copy of a scheduled backup: `ssh vps "ls -l /root/backups/hosting3m_db_restoretest_*"` and remove only the `restoretest` file you created. Do not use wildcards on the backup directory.

## 7. Run log

| Date | Dump source | Dump size | Restore time | Result | Notes / differences |
|---|---|---|---|---|---|
| 2026-12-26 | Daily job run by hand (`hosting3m_db_20261227T031818Z`), pulled to the laptop | 0.9 MB encrypted | 52.9 s (71.9 s for the whole script) | **PASS** | `restore_test.sh` exit 0: every historical row of the checked hotel tables identical to production, normalized schema identical, 0 suspicious. `n8n_db` was not tested |

## What this test does not prove

- That the n8n workflows and credentials are recoverable (they live in the n8n database `n8n_db` and the n8n encryption key; test that separately with the same steps on `n8n_db`).
- That files in the Media Server volume (`upload-file`, guest ID photos) are backed up: they travel in `uploads_<ts>.tar.gz.gpg` since 2026-12-26; compare its file count with the server's folder (91 = 91 on 2026-12-26).
- That the passphrase prompt is visible: if gpg says "timeout" ("Vida máxima" in Spanish), decrypt once with `gpg --pinentry-mode loopback` in the same terminal and run the script again.
- Restore time on the VPS itself: measure on the laptop, expect the VPS to differ.
