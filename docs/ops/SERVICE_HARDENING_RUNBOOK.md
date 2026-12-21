# Runbook: run `jwt-service` and `upload-file` unprivileged and read-only

**Frontend:** no change and no dependency. **Database and n8n:** no change. **Other services:** not touched.

| Service | Change |
| --- | --- |
| `jwt-service` (`n8n-jwt-service`) | Runs as `node` (uid 1000) instead of root; read-only root filesystem, `/tmp` as tmpfs, all capabilities dropped, `no-new-privileges`. The bind mounts of `index.js` and `package.json` are removed: the code now lives in the image. Secrets and password hashes are compared in constant time. |
| `upload-file` (`upload-file`) | Same container hardening. Rejects uploads whose extension a browser or server could execute (`.html`, `.svg`, `.js`, `.php`, `.exe`, …) with HTTP 415. Serves files with `X-Content-Type-Options: nosniff` and a sandboxing `Content-Security-Policy`. The internal secret is compared in constant time. Upload errors return JSON (413 for files over 25 MB) instead of an HTML page. |

**Risk:** low. The login and token checks behave the same; only their timing changes. The upload allowlist is
permissive on purpose: images, PDF, audio, video, office files, XML and ZIP are still accepted, so the WhatsApp media
workflow (`04-omnichannel-social/v4`) and other callers keep working. The one host change is the owner of the upload
folder (Part 2, step 1), which is reverted by `chown` back to the recorded owner.

**Downtime:** a few seconds per service while it is recreated. Logins fail in the `jwt-service` window; uploads and file
reads fail in the `upload-file` window.

**Precondition:** this PR is merged to `develop`. The VPS checkout has drifted from the repository, so this runbook
downloads **only the changed files** from GitHub and checks them. Do not run `git pull` or `deploy.sh` on the VPS for this
change.

Expected SHA-256 prefixes (first 12 characters):

| File | Before (`develop` without this PR) | After |
| --- | --- | --- |
| `microservices/jwt-service/Dockerfile` | `1643bd29e728` | `9c046d6e5480` |
| `microservices/jwt-service/index.js` | `aed77a22a01e` | `78682423f09d` |
| `infrastructure/upload-file/Dockerfile` | `a5df34efd95b` | `9d9098b53160` |
| `infrastructure/upload-file/app/server.js` | `839608b81bb2` | `9ab80293ba59` |
| `infrastructure/upload-file/docker-compose.yml` | `59e3fd30268b` | `d8d4d94e2d58` |

## Part 0. Read-only checks (no downtime)

On the VPS:

```sh
DIR=/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose/infrastructure
ROOT=$DIR/..
cd "$ROOT"
for f in microservices/jwt-service/Dockerfile microservices/jwt-service/index.js \
         infrastructure/upload-file/Dockerfile infrastructure/upload-file/app/server.js \
         infrastructure/upload-file/docker-compose.yml; do
  printf '%s %s\n' "$(sha256sum < "$f" | cut -c1-12)" "$f"
done
docker ps --format '{{.Names}} {{.Status}}' | grep -E 'jwt|upload'
stat -c '%u:%g %a %n' infrastructure/upload-file/app/uploads | tee /root/backups/uploads-owner-pre-hardening.txt
```

Expected: every file shows its "Before" prefix, and both containers are `healthy`. If a file shows another prefix, stop and
compare it with `develop`: the server has a version this runbook does not describe. The `Dockerfile` of `jwt-service` may
differ only if the VPS still has an older one; in that case compare by hand before continuing.

## Part 1. `jwt-service`

1. Rollback tag and file backups:

   ```sh
   cd "$ROOT"
   docker image tag "$(docker inspect -f '{{.Image}}' n8n-jwt-service)" infrastructure-jwt-service:pre-hardening-$(date +%Y%m%d)
   cp -p microservices/jwt-service/Dockerfile microservices/jwt-service/Dockerfile.pre-hardening
   cp -p microservices/jwt-service/index.js microservices/jwt-service/index.js.pre-hardening
   cp -p infrastructure/docker-compose.yml infrastructure/docker-compose.yml.pre-hardening-$(date +%Y%m%d)
   chmod 600 infrastructure/docker-compose.yml.pre-hardening-*
   ```

2. Download the two files from `develop` and check them:

   ```sh
   RAW=https://raw.githubusercontent.com/fjpimienta/n8n-enterprise-automation-suite/develop
   for f in microservices/jwt-service/Dockerfile microservices/jwt-service/index.js; do
     curl -fsSL "$RAW/$f" -o "$f.new" && printf '%s %s\n' "$(sha256sum < "$f.new" | cut -c1-12)" "$f.new"
   done
   ```

   Both must show their "After" prefix. Then move them into place:
   `for f in microservices/jwt-service/Dockerfile microservices/jwt-service/index.js; do mv "$f.new" "$f"; done`.

3. Edit the `jwt-service` block in `infrastructure/docker-compose.yml`: delete the `volumes:` key and its two lines
   (`index.js` and `package.json`), and add under `networks:`:

   ```yaml
       read_only: true
       tmpfs:
         - /tmp
       cap_drop:
         - ALL
       security_opt:
         - no-new-privileges:true
   ```

   Validate: `cd "$DIR" && docker compose config --quiet && echo OK`.

4. Build and recreate:

   ```sh
   cd "$DIR"
   docker compose build jwt-service
   docker compose up -d --no-build --no-deps --force-recreate jwt-service
   sleep 15; docker inspect -f '{{.State.Health.Status}}' n8n-jwt-service
   docker exec n8n-jwt-service id -u                  # 1000
   docker exec n8n-jwt-service sha256sum index.js     # starts with 78682423f09d
   docker logs --since 2m n8n-jwt-service 2>&1 | tail -5
   ```

   Expected: `healthy`, uid `1000`, the "After" checksum, and no errors in the log.

5. Do a real login in `agro-erp` and in `hotel-erp`. **Only if it works, continue.**

## Part 2. `upload-file`

1. Give the upload folder to uid 1000 (the image now runs as `node`):

   ```sh
   cd "$ROOT"
   chown -R 1000:1000 infrastructure/upload-file/app/uploads
   ```

2. Rollback tag, backups and download:

   ```sh
   docker image tag "$(docker inspect -f '{{.Image}}' upload-file)" infrastructure-upload-file:pre-hardening-$(date +%Y%m%d)
   for f in infrastructure/upload-file/Dockerfile infrastructure/upload-file/app/server.js infrastructure/upload-file/docker-compose.yml; do
     cp -p "$f" "$f.pre-hardening"
     curl -fsSL "$RAW/$f" -o "$f.new" && printf '%s %s\n' "$(sha256sum < "$f.new" | cut -c1-12)" "$f.new"
   done
   ```

   All three must show their "After" prefix. Then:
   `for f in infrastructure/upload-file/Dockerfile infrastructure/upload-file/app/server.js infrastructure/upload-file/docker-compose.yml; do mv "$f.new" "$f"; done`.

3. Build and recreate (the service has its own compose file):

   ```sh
   cd "$DIR/upload-file"
   docker compose build
   docker compose up -d --no-build --force-recreate
   sleep 15; docker inspect -f '{{.State.Health.Status}}' upload-file
   docker exec upload-file id -u                      # 1000
   ```

4. Behaviour checks from the VPS (`<INTERNAL_SECRET>` is read from the container, never typed or pasted):

   ```sh
   S=$(docker exec upload-file printenv INTERNAL_SECRET)
   echo prueba > /tmp/prueba.txt; echo '<svg/>' > /tmp/prueba.svg
   curl -s -w ' %{http_code}\n' -H "x-internal-secret: $S" -F file=@/tmp/prueba.txt http://127.0.0.1:3005/upload
   curl -s -w ' %{http_code}\n' -H "x-internal-secret: $S" -F file=@/tmp/prueba.svg http://127.0.0.1:3005/upload
   unset S; rm -f /tmp/prueba.txt /tmp/prueba.svg
   ```

   Expected: the text file returns `SUCCESS` with HTTP 200 and the SVG returns HTTP 415. Delete the test file with
   `rm infrastructure/upload-file/app/uploads/<filename>` using the `filename` from the first answer.

5. Open an existing file through the application that uses the Media Server and confirm it still loads.

## Rollback

- **`jwt-service`:** restore `infrastructure/docker-compose.yml.pre-hardening-<date>` and the two `*.pre-hardening`
  files, then `docker image tag infrastructure-jwt-service:pre-hardening-<date> infrastructure-jwt-service:latest` and
  `docker compose up -d --no-build --no-deps --force-recreate jwt-service`.
- **`upload-file`:** restore the three `*.pre-hardening` files, tag `infrastructure-upload-file:pre-hardening-<date>` as
  `latest`, recreate with `docker compose up -d --no-build --force-recreate` from `$DIR/upload-file`, and give the folder
  back its recorded owner: `chown -R <uid>:<gid> infrastructure/upload-file/app/uploads`, with the values saved in
  `/root/backups/uploads-owner-pre-hardening.txt`.
- Keep the rollback tags and `*.pre-hardening` files for a week, then delete them.
