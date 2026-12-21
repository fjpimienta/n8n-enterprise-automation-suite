# Runbook: rebuild `cfdi-service` with the escaped-`&` RFC fix (#1342)

**Frontend:** no change and no dependency. **Database and n8n:** no change. **Other services:** not touched.

| Item | Value |
| --- | --- |
| Change | The parser decodes `&amp;` in the `Emisor`/`Receptor` `Rfc` before validating it (`lib/cfdi-parser/index.js`) |
| Container | `n8n-cfdi-service` (compose service `cfdi-service`, image `infrastructure-cfdi-service`) |
| File SHA-256 on `main` before the release | `e748157defc779e3870603f09d4d3c957e3874f9a3d6717cf5dac06c00075be5` |
| File SHA-256 after the release | `78b7b55ad8662abb1bddf4d87edfb712d0e938262509bda3fad471b4930aabac` |
| Downtime | A few seconds while the container is recreated; `/parse`, `/sat-status` and `/store` fail in that window |

**Precondition:** the release that contains #1342 is merged to `main`.

The VPS checkout has drifted from the repository (the compose file was edited by hand on 2026-12-21), so this runbook
copies **one file** and verifies its checksum. Do not run `git pull` or `deploy.sh` on the VPS for this change.

Paths on the VPS (`DIR` is the compose folder, `SVC` the build context of the service):

```sh
DIR=/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose/infrastructure
SVC=$DIR/../microservices/cfdi-service
```

## Part 0. Read-only checks (no downtime)

On the VPS:

```sh
sha256sum "$SVC/lib/cfdi-parser/index.js"
docker exec n8n-cfdi-service sha256sum /usr/src/app/lib/cfdi-parser/index.js
docker inspect n8n-cfdi-service --format '{{.Config.Image}} {{.State.Health.Status}}'
cd "$DIR" && docker compose config --services
```

Expected: both checksums are the "before" value (`e748157d…`), the container is `healthy`, and the service list does
**not** include `fea-signer-service`. If a checksum is different, stop: the server has a version this runbook does not
describe.

## Part 1. Copy the file (no downtime)

On your workstation, from the repository clone, after `git fetch origin main`:

```sh
git show origin/main:microservices/cfdi-service/lib/cfdi-parser/index.js > /tmp/cfdi-parser-index.js
sha256sum /tmp/cfdi-parser-index.js      # must be 78b7b55a…
scp /tmp/cfdi-parser-index.js vps:/tmp/cfdi-parser-index.js
```

On the VPS:

```sh
sha256sum /tmp/cfdi-parser-index.js      # must be 78b7b55a…
cp -p "$SVC/lib/cfdi-parser/index.js" "$SVC/lib/cfdi-parser/index.js.bak-pre-rfc-amp"
install -m 644 -o "$(stat -c %u "$SVC/lib/cfdi-parser/index.js")" -g "$(stat -c %g "$SVC/lib/cfdi-parser/index.js")" \
  /tmp/cfdi-parser-index.js "$SVC/lib/cfdi-parser/index.js"
sha256sum "$SVC/lib/cfdi-parser/index.js"   # must be 78b7b55a…
rm -f /tmp/cfdi-parser-index.js
```

## Part 2. Rebuild and recreate (seconds of downtime)

```sh
cd "$DIR"
docker tag infrastructure-cfdi-service:latest infrastructure-cfdi-service:pre-rfc-amp-$(date +%Y%m%d)
docker compose build cfdi-service
docker compose up -d --no-build --force-recreate --no-deps cfdi-service
```

## Part 3. Verification

```sh
sleep 40
docker inspect n8n-cfdi-service --format '{{.State.Health.Status}}'                       # healthy
docker exec n8n-cfdi-service sha256sum /usr/src/app/lib/cfdi-parser/index.js              # 78b7b55a…
docker exec n8n-cfdi-service grep -c "decodeText(attr(list\[0\], 'Rfc'))" /usr/src/app/lib/cfdi-parser/index.js   # 1
docker logs --since 5m n8n-cfdi-service | tail -5                                          # "cfdi-service listening"
```

The repository test (`npm test` in `microservices/cfdi-service`, run by CI) covers the escaped `&`. A live check with a
real invoice whose RFC contains `&` is optional and goes through the normal flow that calls the service.

## Rollback

```sh
cd "$DIR"
cp -p "$SVC/lib/cfdi-parser/index.js.bak-pre-rfc-amp" "$SVC/lib/cfdi-parser/index.js"
docker tag infrastructure-cfdi-service:pre-rfc-amp-<date> infrastructure-cfdi-service:latest
docker compose up -d --no-build --force-recreate --no-deps cfdi-service
```

Keep the rollback tag and the `.bak-pre-rfc-amp` file for several days, then remove them.
