# Rollback of the `jwt-service` and `upload-file` hardening

> ⛔ **DO NOT RUN THIS IF EVERYTHING WENT WELL.** It undoes [`SERVICE_HARDENING_RUNBOOK.md`](SERVICE_HARDENING_RUNBOOK.md).
> Use it only if a part of that runbook printed `STOP` and asked for it, or if login or files stopped working afterwards.
> Run only the block of the service that failed.

Both blocks run as root on the server and use the copies in `/root/backups/hardening-1432`. They ask you to type
`ROLLBACK`; anything else changes nothing.

## `jwt-service` only [servidor]

```sh
bash -c '
set -eu
read -r -p "Type ROLLBACK to undo jwt-service: " A </dev/tty; [ "$A" = ROLLBACK ] || { echo "Nothing was changed"; exit 0; }
ROOT=/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose
W=/root/backups/hardening-1432
cd "$ROOT"
cat "$W/old/jwt.Dockerfile" > microservices/jwt-service/Dockerfile
cat "$W/old/index.js" > microservices/jwt-service/index.js
cat "$W/old/main-compose.yml" > infrastructure/docker-compose.yml
docker image tag n8n-jwt-service-rollback:pre-hardening "$(cat "$W/jwt.image")"
cd infrastructure
docker compose up -d --no-build --no-deps --force-recreate jwt-service
sleep 40; docker inspect -f "{{.State.Health.Status}}" n8n-jwt-service
'
```

## `upload-file` only [servidor]

```sh
bash -c '
set -eu
read -r -p "Type ROLLBACK to undo upload-file: " A </dev/tty; [ "$A" = ROLLBACK ] || { echo "Nothing was changed"; exit 0; }
ROOT=/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose
W=/root/backups/hardening-1432
cd "$ROOT/infrastructure/upload-file"
cat "$W/old/upload.Dockerfile" > Dockerfile
cat "$W/old/server.js" > app/server.js
cat "$W/old/upload-compose.yml" > docker-compose.yml
docker image tag upload-file-rollback:pre-hardening "$(cat "$W/upload.image")"
chown -R "$(cat "$W/uploads.owner")" app/uploads
docker compose up -d --no-build --force-recreate upload-file
sleep 40; docker inspect -f "{{.State.Health.Status}}" upload-file
'
```

Expected: `healthy`. The per-file owners from before the change are in `/root/backups/hardening-1432/uploads.owners-full`,
in case the folder had more than one.
