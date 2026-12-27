# Daily encrypted backup (VPS)

Versioned copy of the job that runs on the VPS. Until 2026-12-20 it existed only on the server.

| File here | Installed on the VPS as |
| --- | --- |
| `hosting3m-backup.sh` | `/usr/local/sbin/hosting3m-backup.sh` (root, `0700`) |
| `hosting3m-backup-pull.sh` | not on the VPS: owner's laptop, `~/.local/bin/`, run by the systemd user timer `hosting3m-backup-pull` |
| `hosting3m-backup.cron` | `/etc/cron.d/hosting3m-backup` (03:30 server time) |

**Output**, in `/root/backups/auto` (pulled by the owner's laptop): `n8n_db_<ts>.dump.gpg`, `hosting3m_db_<ts>.dump.gpg`,
`n8n_config_<ts>.tar.gz.gpg` (`.env`, compose, `Dockerfile.n8n`, `custom`, `postgres/initdb`, `n8n_data`),
`cfdi_<ts>.tar.gz.gpg` (since 2026-12-20), `uploads_<ts>.tar.gz.gpg` (Media Server files, including guest ID photos) and `SHA256SUMS_<ts>`. Files older than `KEEP_DAYS` (7) are removed.

**Encryption:** GPG to a public key only; the private key is not on the server. **Alerts:** Healthchecks `start`,
success and `fail` pings; the URL is read from `/root/.hosting3m-monitor.env` (`HC_BACKUP_URL`), never stored here.

**Restore tests:** [`../BACKUP_RESTORE_TEST.md`](../BACKUP_RESTORE_TEST.md) and
[`../restore_test/restore_test_n8n.sh`](../restore_test/restore_test_n8n.sh).
For CFDI: `gpg -d cfdi_<ts>.tar.gz.gpg | tar -tzf - | wc -l` must list the files of `infrastructure/data/cfdi`.

> ⚠️ **Out of sync (checked 2026-12-21):** the installed script and cron entry on the VPS do not match the copies here
> (SHA-256 prefixes: script `5a319c30b157` on the VPS vs `c9bb584538bc` here; cron `23b966a6f785` vs `6995f8ad9c94`).
> Diff of 2026-12-21: only comments differ, and `CFDI_PARENT` is set in another place with the same value (the default of
> `COMPOSE_DIR` is the path the VPS copy writes out). They are functionally equivalent; installing this copy with the steps
> below makes the checksums match.

For uploads: `gpg -d uploads_<ts>.tar.gz.gpg | tar -tzf - | wc -l` must list the files of the `upload-file` container's folder.

**Off-server copy (laptop):** `hosting3m-backup-pull.sh` pulls with a key that the VPS restricts to
`rrsync -ro /root/backups/auto`, so `/` means the backup folder. On 2026-12-26 ssh used the unrestricted admin key instead,
because it was loaded in the agent and agent keys are tried first, and the job started to copy the whole server disk. The
script now ignores the agent and copies only `*.gpg` and `SHA256SUMS_*` files. Keep both barriers. It keeps 30 days and
fails when the newest backup is older than 26 hours; its log is `~/backups/hosting3m/pull.log`.

**Changing the job:** back up the installed script, copy this file over it, run `bash -n`, then run it once by hand
(`nice -n 19 ionice -c2 -n7 /usr/local/sbin/hosting3m-backup.sh; echo $?`) and check the new files and their lines in
`SHA256SUMS_<ts>`. Keep this copy and the installed one identical (`diff` them after every change).
