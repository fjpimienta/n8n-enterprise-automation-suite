> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

# Runbook: pinned pgvector image, healthchecks and CPU limits

**Frontend:** no change and no dependency. **Workflows:** no change.

| Service | Change |
| --- | --- |
| `postgres` (`n8n-enterprise-db`) | `ankane/pgvector:latest` → `pgvector/pgvector:0.8.7-pg15-bookworm` pinned by digest (same major 15, same Debian release); tuning flags; memory 256 → 384 MB; `cpus: 1.0`; `pg_isready` healthcheck |
| `n8n` | `cpus: 1.5`; `/healthz` healthcheck; executions kept 7 days instead of 14 and at most 20 000 |
| `jwt-service` | `cpus: 0.25`; TCP healthcheck; `pg` pool 20 → 5 connections |
| `upload-file` | memory 128 MB, `cpus: 0.25`, healthcheck, log rotation |

**Risk:** the PostgreSQL minor version and the pgvector library change (15.4 → latest 15.x; pgvector 0.5.x → 0.8.7).
Both keep the on-disk format. The extension's SQL version is **not** updated in this runbook, so going back to the old
image stays a plain image swap.

**Downtime:** n8n is stopped for 2 to 5 minutes (Part 1). Webhooks and the CRUD gateway fail during that window. Run it
outside working hours.

**Production has drifted from the repository before.** Diff of 2026-12-21: the repository now carries the VPS values for n8n
(1536 MB, `--max-old-space-size=960`, concurrency 20, graceful shutdown 40 s, `stop_grace_period: 50s`); the remaining
differences are comments and the formatting of the postgres `command` (the `fea` profile was added on the VPS the same day). Still compare before every change and
do not copy the repository file over the VPS file without that diff.

## Part 0. Preparation (no downtime, read-only)

Run on the VPS from `n8n.hosting3m.com/n8n-compose/infrastructure`.

1. Confirm the latest hourly encrypted backup is from the last hour: `ls -1t /root/backups/auto | head -2`.
2. Record the "before" fingerprints:

   ```sh
   docker inspect n8n-enterprise-db --format '{{.Config.Image}} {{.Image}}' | tee /root/backups/pre-pgvector.txt
   docker exec n8n-enterprise-db sh -c 'ldd --version | head -1; . /etc/os-release; echo $PRETTY_NAME' | tee -a /root/backups/pre-pgvector.txt
   docker exec n8n-enterprise-db sh -c 'for d in $(psql -U "$POSTGRES_USER" -d postgres -XAtc "select datname from pg_database where datallowconn and not datistemplate"); do
     psql -U "$POSTGRES_USER" -d "$d" -XAtc "select current_database(), version(), (select extversion from pg_extension where extname = '"'"'vector'"'"')"; done' | tee -a /root/backups/pre-pgvector.txt
   ```

3. Pull the new image and compare the C library. **Both lines must show the same glibc version** (Debian bookworm). If
   they differ, stop: text indexes would need a `REINDEX`.

   ```sh
   IMG='pgvector/pgvector:0.8.7-pg15-bookworm@sha256:e0b617fffc06dd37323ee99873c7a8683f19f1dce34633670262b0113ce32638'
   docker pull "$IMG"
   docker run --rm --entrypoint sh "$IMG" -c 'ldd --version | head -1'
   sed -n 2p /root/backups/pre-pgvector.txt    # glibc line of the current image, saved in step 2
   ```

4. Tag the current images for rollback:
   `docker image tag "$(docker inspect -f '{{.Image}}' n8n-enterprise-db)" ankane/pgvector:pre-pin-$(date +%Y%m%d)`.
5. Back up the compose files: `cp -p docker-compose.yml docker-compose.yml.pre-limits-$(date +%Y%m%d)` and the same
   for `upload-file/docker-compose.yml`; `chmod 600` the copies.

## Part 1. Database (short downtime)

1. Stop n8n so no execution is cut mid-way: `docker compose stop n8n`.
2. Cold copy of the data directory (627 MB, about a minute):

   ```sh
   docker compose stop postgres
   tar -C /opt/n8n/data -czf /root/backups/postgres_db_backup-pre-pin-$(date +%Y%m%d).tar.gz postgres_db_backup
   ```

   ⚠️ `/opt/n8n/data/postgres_db_backup` is the **live** data directory despite its name. Never delete it.
3. Edit the `postgres` service in `docker-compose.yml`: `image`, `command`, `healthcheck`, `stop_grace_period` and
   `deploy` as in this PR. Validate with `docker compose config --quiet && echo OK`.
4. Start it: `docker compose up -d --no-build --no-deps --force-recreate postgres`, then wait for `healthy`:
   `docker inspect -f '{{.State.Health.Status}}' n8n-enterprise-db`.
5. "After" fingerprints: repeat Part 0, step 2 into `/root/backups/post-pgvector.txt`. The database list and the
   `vector` extension versions must be identical; only `version()` changes (15.x).
6. Check the settings: `docker exec n8n-enterprise-db sh -c 'psql -U "$POSTGRES_USER" -d postgres -XAtc "show shared_buffers; show max_connections"'`
   prints `96MB` and `60`.

**Only if 1 is OK, continue.**

## Part 2. n8n, jwt-service and upload-file

1. Edit the `n8n` service: `EXECUTIONS_DATA_MAX_AGE=168`, `EXECUTIONS_DATA_PRUNE_MAX_COUNT=20000`, `healthcheck`, and
   `cpus: '1.5'` under `deploy.resources.limits`. Keep the production memory value.
2. `docker compose up -d --no-build --no-deps --force-recreate n8n`; wait for `healthy` (start period 60 s).
3. Edit `jwt-service` (`healthcheck`, `cpus`). `index.js` is bind-mounted, so `git pull` of this change is enough for the
   pool size; confirm with `grep -n 'max: 5' ../microservices/jwt-service/index.js`. Then
   `docker compose up -d --no-build --no-deps --force-recreate jwt-service`.
4. Edit `upload-file/docker-compose.yml` and run `docker compose -f upload-file/docker-compose.yml up -d --no-build --force-recreate`.
5. `docker ps --format 'table {{.Names}}\t{{.Status}}'`: every changed service shows `(healthy)`.

## Part 3. Behaviour checks

1. A real login in `agro-erp` and in `hotel-erp` (exercises `jwt-service` and PostgreSQL).
2. Open a list served by the CRUD gateway and save one harmless edit on a test company.
3. Upload and open a file through the Media Server.
4. In n8n, open the latest executions: no new errors. Watch the Global Error Handler alerts for one hour.

## Rollback

- **PostgreSQL** (the extension was not updated, so the old image reads the same files):
  restore the `postgres` block from the compose backup, then
  `docker compose up -d --no-build --no-deps --force-recreate postgres`. If the data directory itself is damaged,
  stop the service and restore the cold copy from Part 1, step 2, into `/opt/n8n/data/postgres_db_backup`.
- **n8n, jwt-service, upload-file:** restore the compose backups and recreate the service. For the pool size, revert
  the commit and recreate `jwt-service`.

## Later (separate change, not now)

After a week without incidents, `ALTER EXTENSION vector UPDATE;` in each database that has it. From then on, rolling
back needs the cold copy, so take a new one first.
