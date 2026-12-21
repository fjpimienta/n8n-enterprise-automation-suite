> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

# Runbook: remove Plesk dumps, `.env` and `fs` from the n8n container

**Change:** `infrastructure/docker-compose.yml`, service `n8n` only.

- Removes the bind mount `/var/lib/psa/dumps:/var/lib/psa/dumps` (Plesk backups of every site on the server).
- Removes the bind mount `./.env:/home/node/.env` (every secret of the stack).
- Changes `NODE_FUNCTION_ALLOW_BUILTIN` from `crypto,fs` to `crypto`.

**Why:** together, these let any Code node (and anyone who can edit a workflow) read the Plesk backups and the `.env`
file, which bypasses `N8N_BLOCK_ENV_VARS_INCLUDE`. No workflow in this repository uses either path or `require('fs')`.

**Database:** no change. **Frontend:** no change and no dependency; the frontend does not need this to be deployed
first or last. **Other services:** not recreated.

**Risk:** a workflow that exists only in production and reads files with `fs`, or reads `/var/lib/psa/dumps` or
`/home/node/.env`, would fail after the change. Part 1 checks this before anything is touched.

**Rollback:** restore the backed-up compose file (Part 2, step 1) and recreate only `n8n` (Part 2, step 5).

## Part 1. Check production (read-only)

Run on the VPS from the compose folder (`n8n.hosting3m.com/n8n-compose/infrastructure`).

1. Find workflows that use the paths or `fs`, in saved and published versions. The expected output is `0` and `0`.

   ```sh
   docker exec n8n-enterprise-db sh -c 'psql -U "$POSTGRES_USER" -d n8n_db -X -A -t' <<'SQL'
   SELECT count(*) FROM workflow_entity
    WHERE nodes::text ~ '(psa/dumps|/home/node/\.env|require\(\s*.(node:)?fs.\s*\))';
   SELECT count(*) FROM workflow_history
    WHERE nodes::text ~ '(psa/dumps|/home/node/\.env|require\(\s*.(node:)?fs.\s*\))';
   SQL
   ```

   If either count is not `0`, stop. List the names with `SELECT id, name FROM workflow_entity WHERE ...` and decide
   per workflow before continuing.

2. Compare the running compose file with the repository. Production has drifted before (until 2026-12-21 the n8n memory
   limit was 1.5 GB on the VPS and 1280 MB in the repository).

   ```sh
   git fetch origin develop
   git diff --no-index docker-compose.yml <(git show origin/develop:infrastructure/docker-compose.yml)
   ```

   The only differences must be the three lines of this change plus known production values. If there are others,
   do not copy the repository file: apply only these three edits to the production file by hand.

## Part 2. Apply (n8n only)

1. Back up the current file: `cp -p docker-compose.yml docker-compose.yml.pre-mounts-$(date +%Y%m%d)` and
   `chmod 600` the copy.
2. Edit `docker-compose.yml`: remove the two volume lines and change `crypto,fs` to `crypto`.
3. Validate the file: `docker compose config --quiet && echo OK`.
4. Confirm the diff against the backup shows only those three lines: `diff docker-compose.yml.pre-mounts-* docker-compose.yml`.
5. Recreate only n8n, without rebuilding: `docker compose up -d --no-build --no-deps --force-recreate n8n`.

## Part 3. Verify

1. The mounts are gone. The expected output does not contain `psa/dumps` or `.env`:
   `docker inspect n8n-enterprise-core --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{"\n"}}{{end}}'`
2. The allowlist changed: `docker exec n8n-enterprise-core printenv NODE_FUNCTION_ALLOW_BUILTIN` prints `crypto`.
3. n8n is healthy: `curl -fsS http://127.0.0.1:5678/healthz` returns `{"status":"ok"}`.
4. Behaviour: log in to a dashboard (`agro-erp` or `hotel-erp`) and open a list served by the CRUD gateway. Then open
   the latest executions in n8n and confirm there are no new errors.
5. Watch `docker logs --since 30m n8n-enterprise-core` and the Global Error Handler alerts for one hour.

## Follow-up (not in this change)

The *Read/Write Files from Disk* node can still read any path inside the container that n8n can access. Consider
`N8N_RESTRICT_FILE_ACCESS_TO=/files` after checking which paths production workflows use.
