# Runbook: run `jwt-service` and `upload-file` unprivileged and read-only

**Frontend:** no change and no dependency. **Database and n8n:** no change. **Other services:** not touched.

| Service | Change |
| --- | --- |
| `jwt-service` (`n8n-jwt-service`) | Runs as `node` (uid 1000) instead of root; read-only root filesystem, `/tmp` as tmpfs, all capabilities dropped, `no-new-privileges`. The bind mounts of `index.js` and `package.json` are removed: the code now lives in the image. Secrets and password hashes are compared in constant time. |
| `upload-file` (`upload-file`) | Same container hardening. Rejects uploads whose extension a browser or server could execute (`.html`, `.svg`, `.js`, `.php`, `.exe`, …) with HTTP 415. Serves files with `X-Content-Type-Options: nosniff` and a sandboxing `Content-Security-Policy`. The internal secret is compared in constant time. Upload errors return JSON (413 for files over 25 MB) instead of an HTML page. |

**Risk:** low. Login and token checks behave the same. The upload filter only blocks executable or script extensions, so
images, PDF, audio, video, office files, XML and ZIP keep working. The one other host change is the owner of the upload
folder.

**Downtime:** a few seconds per service while it is recreated (Parts 3B and 4B). Logins fail in the first window; uploads
and file reads fail in the second.

**Rollback:** in its own file, [`SERVICE_HARDENING_ROLLBACK.md`](SERVICE_HARDENING_ROLLBACK.md). Do **not** run it if
Part 5 is OK.

## State of the VPS this runbook expects

Reported by the owner's terminal output on 2026-12-21, after the semver 7.8.6 rebuild. Part 2 checks all of it again.

| File | On the VPS now | After |
| --- | --- | --- |
| `microservices/jwt-service/Dockerfile` | `5ff3d63cd962` (Node 22) | `d78a419373b1` (this PR's file, kept on Node 22) |
| `microservices/jwt-service/index.js` | `751a68c7fa0d` (the repository file minus one comment) | `78682423f09d` |
| `microservices/jwt-service/package.json` | `714fae274b62` | no change |
| `microservices/jwt-service/package-lock.json` | `cc6e7a8c39d9` (semver 7.8.6) | no change |
| `infrastructure/upload-file/Dockerfile` | `a5df34efd95b` | `9d9098b53160` |
| `infrastructure/upload-file/app/server.js` | `839608b81bb2` | `9ab80293ba59` |
| `infrastructure/upload-file/app/package.json` | `1a413e6518b6` | no change |
| `infrastructure/upload-file/app/package-lock.json` | `36e891ee0b70` (semver 7.8.6) | no change |

- **`jwt-service` stays on Node 22.** The repository `Dockerfile` says `node:24-alpine`; moving the VPS to Node 24 is a
  separate change. Part 2 rewrites that one line and checks the result.
- **The two compose files are edited, not replaced**, because `infrastructure/docker-compose.yml` on the VPS is not a
  version from this repository. A script edits only the service block and then compares the configuration Docker reads
  before and after: anything other than the hardening keys stops the procedure.

Do not run `git pull` or `deploy.sh` on the VPS for this change. Each block is safe to paste whole; if one prints `STOP`,
do not continue with the next one.

## Part 1. Merge to `develop` [laptop]

Needs `gh` signed in.

```sh
export GH_REPO=fjpimienta/n8n-enterprise-automation-suite
gh pr checks 1432 --required --watch && gh pr merge 1432 --merge
```

## Part 2. Checks and downloads, no change to the services [servidor]

As root. Everything it writes goes to `/root/backups/hardening-1432`.

```sh
(
set -eu
umask 077
ROOT=/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose
W=/root/backups/hardening-1432
RAW=https://raw.githubusercontent.com/fjpimienta/n8n-enterprise-automation-suite/develop
cd "$ROOT"
[ ! -e "$W/started" ] || { echo "STOP: Part 3 already ran; do not repeat Part 2"; exit 1; }
mkdir -p "$W/new"; rm -f "$W/ready"; BAD=0
h() { [ -f "$1" ] && sha256sum < "$1" | cut -c1-12 || echo missing; }
same() { if [ "$2" = "$3" ]; then echo "ok        $1"; else echo "DIFFERENT $1: found $2, expected $3"; BAD=1; fi; }
check() { same "$1" "$(h "$1")" "$2"; }

check microservices/jwt-service/Dockerfile 5ff3d63cd962
check microservices/jwt-service/.dockerignore b8d1c957ee54
check microservices/jwt-service/index.js 751a68c7fa0d
check microservices/jwt-service/package.json 714fae274b62
check microservices/jwt-service/package-lock.json cc6e7a8c39d9
check infrastructure/upload-file/Dockerfile a5df34efd95b
check infrastructure/upload-file/.dockerignore ec0bbb406609
check infrastructure/upload-file/app/server.js 839608b81bb2
check infrastructure/upload-file/app/package.json 1a413e6518b6
check infrastructure/upload-file/app/package-lock.json 36e891ee0b70
for c in n8n-jwt-service upload-file; do
  same "$c health" "$(docker inspect -f '{{.State.Health.Status}}' "$c")" healthy
  same "$c semver" "$(docker exec "$c" node -p "require('semver/package.json').version")" 7.8.6
  same "$c Node major" "$(docker exec "$c" node -p 'process.versions.node.split(".")[0]')" 22
done
same "upload folder" "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Source}}{{end}}{{end}}' upload-file)" \
  "$(readlink -f infrastructure/upload-file/app/uploads)"

# download <repository file> <name in $W/new> <expected prefix>
download() { curl -fsSL "$RAW/$1" -o "$W/new/$2"; same "download $1" "$(h "$W/new/$2")" "$3"; }
download microservices/jwt-service/index.js index.js 78682423f09d
download microservices/jwt-service/Dockerfile jwt.Dockerfile 9c046d6e5480
sed -i 's/^FROM node:24-alpine$/FROM node:22-alpine/' "$W/new/jwt.Dockerfile"
same "jwt-service Dockerfile on Node 22" "$(h "$W/new/jwt.Dockerfile")" d78a419373b1
download infrastructure/upload-file/Dockerfile upload.Dockerfile 9d9098b53160
download infrastructure/upload-file/app/server.js server.js 9ab80293ba59

cat > "$W/compose.py" <<'PY'
"""Harden one service in a compose file and prove that nothing else changes. Never prints values."""
import json, os, re, subprocess, sys

src, out, service, container = sys.argv[1:5]
CODE = re.compile(r"""^\s*-\s*["']?[^:#]+:/usr/src/app/(index\.js|package\.json|package-lock\.json)\b""")
HARDEN = ["read_only: true", "tmpfs:", "  - /tmp", "cap_drop:", "  - ALL", "security_opt:", "  - no-new-privileges:true"]
KEYS = {"read_only", "tmpfs", "cap_drop", "security_opt"}

def stop(message):
    sys.exit("DIFFERENT " + message)

def docker(*cmd):
    done = subprocess.run(("docker",) + cmd, capture_output=True, text=True)
    if done.returncode:
        stop(f"docker {cmd[0]} failed for {service}; nothing was changed")
    return json.loads(done.stdout)

lines = open(src).read().split("\n")
starts = [i for i, line in enumerate(lines) if re.match(rf"^  {re.escape(service)}:\s*(#.*)?$", line)]
if len(starts) != 1:
    stop(f"{service}: expected one block, found {len(starts)}")
start = starts[0]
end = next((i for i in range(start + 1, len(lines)) if re.match(r"^ {0,2}[^\s#]", lines[i])), len(lines))
block = lines[start + 1:end]
present = [k for k in KEYS if any(re.match(rf"^    {k}:", line) for line in block)]
if present:
    stop(f"{service}: already has {', '.join(sorted(present))}")

if service == "jwt-service":
    block = [line for line in block if not CODE.match(line)]
    for i, line in enumerate(block):
        if re.match(r"^    volumes:\s*(#.*)?$", line):
            rest = [x for x in block[i + 1:] if x.strip() and not x.strip().startswith("#")]
            if not rest or not re.match(r"^(    -|     +)", rest[0]):
                del block[i]
            break

at = next((i for i, line in enumerate(block) if re.match(r"^    container_name:", line)), None)
if at is None:
    stop(f"{service}: no container_name line")
block[at + 1:at + 1] = ["    " + line for line in HARDEN]
open(out, "w").write("\n".join(lines[:start + 1] + block + lines[end:]))

folder = os.path.dirname(os.path.abspath(src))
def config(path):
    return docker("compose", "--project-directory", folder, "-f", path, "config", "--format", "json")
old, new = config(src), config(out)
a, b = old["services"].pop(service), new["services"].pop(service)
if old != new:
    stop(f"{service}: the edit would touch other services")
if service == "jwt-service":
    code = lambda v: v.get("target", "").startswith("/usr/src/app")
    a_volumes, b_volumes = a.pop("volumes", None) or [], b.pop("volumes", None) or []
    if any(code(v) for v in b_volumes) or [v for v in a_volumes if not code(v)] != b_volumes:
        stop("jwt-service: unexpected volumes after the edit")
for key in KEYS:
    b.pop(key, None)
if a != b:
    stop(f"{service}: unexpected changes in {', '.join(sorted(k for k in a.keys() | b.keys() if a.get(k) != b.get(k)))}")

running = dict(e.split("=", 1) for e in docker("inspect", container)[0]["Config"]["Env"] if "=" in e)
wanted = a.get("environment") or {}
changed = sorted(k for k, v in wanted.items() if ("" if v is None else str(v)) != running.get(k, ""))
if changed:
    stop(f"{service}: recreating it would change these variables: {', '.join(changed)}")
print(f"ok        {service}: compose edit and variables")
PY
python3 -I "$W/compose.py" infrastructure/docker-compose.yml "$W/new/main-compose.yml" jwt-service n8n-jwt-service || BAD=1
python3 -I "$W/compose.py" infrastructure/upload-file/docker-compose.yml "$W/new/upload-compose.yml" upload-file upload-file || BAD=1

[ "$BAD" = 0 ] || { echo "STOP: nothing was changed. Send this output."; exit 1; }
sha256sum infrastructure/docker-compose.yml infrastructure/upload-file/docker-compose.yml > "$W/compose.before"
touch "$W/ready"
echo "READY: continue with Part 3A"
)
```

Expected: only `ok` lines and `READY` at the end. If there is any `DIFFERENT` line, it ends with `STOP` and no service or
file of the services was changed.

## Part 3A. `jwt-service`: back up, copy and build, no downtime [servidor]

```sh
(
set -eu
ROOT=/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose
W=/root/backups/hardening-1432
cd "$ROOT"
[ -e "$W/ready" ] || { echo "STOP: Part 2 has not finished with READY"; exit 1; }
[ ! -e "$W/jwt-copied" ] || { echo "STOP: Part 3A already ran"; exit 1; }
sha256sum --quiet -c "$W/compose.before" || { echo "STOP: a compose file changed after Part 2"; exit 1; }
trap 'echo "STOP: Part 3A failed. The running service was not touched. Send this output."' ERR
IMG=$(docker inspect -f '{{.Config.Image}}' n8n-jwt-service)
echo "$IMG" > "$W/jwt.image"
docker image tag "$(docker inspect -f '{{.Image}}' n8n-jwt-service)" n8n-jwt-service-rollback:pre-hardening
mkdir -p "$W/old"
cp -p microservices/jwt-service/Dockerfile "$W/old/jwt.Dockerfile"
cp -p microservices/jwt-service/index.js "$W/old/index.js"
cp -p infrastructure/docker-compose.yml "$W/old/main-compose.yml"
touch "$W/started" "$W/jwt-copied"
# "cat >" keeps the owner and permissions of each file
cat "$W/new/jwt.Dockerfile" > microservices/jwt-service/Dockerfile
cat "$W/new/index.js" > microservices/jwt-service/index.js
cat "$W/new/main-compose.yml" > infrastructure/docker-compose.yml
cd infrastructure
docker compose build jwt-service
docker run --rm --read-only --cap-drop ALL --entrypoint sh "$IMG" -c '
  set -e
  [ "$(id -u)" = 1000 ]; node --check index.js
  node -e "require(\"jsonwebtoken\"); require(\"express\"); require(\"pg\")"
  echo "uid $(id -u), Node $(node -v), semver $(node -p "require(\"semver/package.json\").version")"
  sha256sum index.js | cut -c1-12'
touch "$W/jwt-built"
echo "BUILT: continue with Part 3B"
)
```

Expected at the end: `uid 1000, Node v22…, semver 7.8.6`, then `78682423f09d` and `BUILT`.

## Part 3B. `jwt-service`: recreate, a few seconds without login [servidor]

```sh
(
set -eu
ROOT=/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose
W=/root/backups/hardening-1432
cd "$ROOT/infrastructure"
[ -e "$W/jwt-built" ] || { echo "STOP: Part 3A has not finished with BUILT"; exit 1; }
trap 'echo "STOP: Part 3B failed. Use the jwt-service block of SERVICE_HARDENING_ROLLBACK.md"' ERR
docker compose up -d --no-build --no-deps --force-recreate jwt-service
for i in $(seq 1 30); do
  S=$(docker inspect -f '{{.State.Health.Status}}' n8n-jwt-service); [ "$S" != healthy ] || break; sleep 3
done
docker logs --since 2m n8n-jwt-service 2>&1 | tail -5
[ "$S" = healthy ]
[ "$(docker exec n8n-jwt-service id -u)" = 1000 ]
[ "$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}} {{len .Mounts}}' n8n-jwt-service)" = "true 0" ]
CODE=$(docker exec n8n-jwt-service node -e '
  fetch("http://127.0.0.1:4000/verify-token", { method: "POST", headers: { internal_secret: "wrong" } })
    .then(r => console.log(r.status))')
[ "$CODE" = 403 ]
touch "$W/jwt-done"
echo "OK: jwt-service healthy, uid 1000, read-only, wrong secret rejected with 403"
)
```

Now sign in to agro-erp and to hotel-erp. **Continue only if both work.**

## Part 4A. `upload-file`: back up, copy and build, no downtime [servidor]

```sh
(
set -eu
ROOT=/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose
W=/root/backups/hardening-1432
cd "$ROOT"
[ -e "$W/jwt-done" ] || { echo "STOP: Part 3B has not finished with OK"; exit 1; }
[ ! -e "$W/upload-copied" ] || { echo "STOP: Part 4A already ran"; exit 1; }
trap 'echo "STOP: Part 4A failed. The running service was not touched. Send this output."' ERR
U=infrastructure/upload-file
IMG=$(docker inspect -f '{{.Config.Image}}' upload-file)
echo "$IMG" > "$W/upload.image"
docker image tag "$(docker inspect -f '{{.Image}}' upload-file)" upload-file-rollback:pre-hardening
cp -p "$U/Dockerfile" "$W/old/upload.Dockerfile"
cp -p "$U/app/server.js" "$W/old/server.js"
cp -p "$U/docker-compose.yml" "$W/old/upload-compose.yml"
stat -c '%u:%g' "$U/app/uploads" > "$W/uploads.owner"
find "$U/app/uploads" -printf '%U:%G %m %P\n' > "$W/uploads.owners-full"
touch "$W/upload-copied"
cat "$W/new/upload.Dockerfile" > "$U/Dockerfile"
cat "$W/new/server.js" > "$U/app/server.js"
cat "$W/new/upload-compose.yml" > "$U/docker-compose.yml"
cd "$U"
docker compose build upload-file
docker run --rm --read-only --cap-drop ALL --entrypoint sh "$IMG" -c '
  set -e
  [ "$(id -u)" = 1000 ]; node --check server.js
  node -e "require(\"jsonwebtoken\"); require(\"express\"); require(\"multer\")"
  echo "uid $(id -u), Node $(node -v), semver $(node -p "require(\"semver/package.json\").version")"
  sha256sum server.js | cut -c1-12'
touch "$W/upload-built"
echo "Owners in the upload folder before the change:"
cut -d' ' -f1 "$W/uploads.owners-full" | sort | uniq -c
echo "BUILT: continue with Part 4B"
)
```

Expected at the end: `uid 1000, Node v22…, semver 7.8.6`, then `9ab80293ba59`, the current owners of the folder and
`BUILT`.

## Part 4B. `upload-file`: recreate and test, a few seconds without files [servidor]

It gives the upload folder to uid 1000, recreates the service, uploads a small text file, reads it back, checks that an
SVG is rejected and deletes the test file. The secret is read from the container and never shown.

```sh
(
set -eu
ROOT=/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose
W=/root/backups/hardening-1432
cd "$ROOT/infrastructure/upload-file"
[ -e "$W/upload-built" ] || { echo "STOP: Part 4A has not finished with BUILT"; exit 1; }
trap 'echo "STOP: Part 4B failed. Use the upload-file block of SERVICE_HARDENING_ROLLBACK.md"' ERR
chown -R 1000:1000 app/uploads
docker compose up -d --no-build --force-recreate upload-file
for i in $(seq 1 30); do
  S=$(docker inspect -f '{{.State.Health.Status}}' upload-file); [ "$S" != healthy ] || break; sleep 3
done
docker logs --since 2m upload-file 2>&1 | tail -5
[ "$S" = healthy ]
[ "$(docker exec upload-file id -u)" = 1000 ]
[ "$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' upload-file)" = true ]
docker exec -i upload-file node - <<'JS'
const fs = require('fs');
const base = 'http://127.0.0.1:3000';
const headers = { 'x-internal-secret': process.env.INTERNAL_SECRET };
const send = (name, h) => {
  const body = new FormData();
  body.append('file', new Blob(['hardening test']), name);
  return fetch(`${base}/upload`, { method: 'POST', headers: h, body });
};
const expect = (label, got, want) => {
  console.log(`${got === want ? 'ok       ' : 'DIFFERENT'} ${label}: ${got}`);
  if (got !== want) process.exitCode = 1;
};
(async () => {
  expect('upload without secret', (await send('test.txt', {})).status, 401);
  expect('upload of an SVG', (await send('test.svg', headers)).status, 415);
  const res = await send('test.txt', headers);
  expect('upload of a text file', res.status, 200);
  const { filename } = await res.json();
  const read = await fetch(`${base}/uploads/${filename}`, { headers });
  expect('read it back', await read.text(), 'hardening test');
  expect('nosniff header', read.headers.get('x-content-type-options'), 'nosniff');
  fs.unlinkSync(`/app/uploads/${filename}`);
})().catch((err) => { console.error(err.message); process.exit(1); });
JS
touch "$W/upload-done"
echo "OK: upload-file healthy, uid 1000, read-only, upload and read work"
)
```

Now open an existing file from agro-erp and upload a test one. **If both work, go to Part 5.**

## Part 5. Final check [servidor]

```sh
for c in n8n-jwt-service upload-file; do
  echo "$c: $(docker inspect -f '{{.State.Health.Status}}, read-only {{.HostConfig.ReadonlyRootfs}}, restarts {{.RestartCount}}' "$c"), uid $(docker exec "$c" id -u), Node $(docker exec "$c" node -v)"
done
```

Expected for both: `healthy, read-only true, restarts 0, uid 1000, Node v22…`. **The procedure ends here.** Keep the
`pre-hardening` image tags and `/root/backups/hardening-1432` for a week.
