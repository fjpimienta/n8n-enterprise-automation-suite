#!/usr/bin/env bash
# restore_test_n8n.sh -- proves that the newest encrypted n8n backups (n8n_db + n8n_config) are usable, measures RPO/RTO and compares with production.
#
#  * Production is only READ: every query is a SELECT inside BEGIN READ ONLY ... ROLLBACK (checked for write keywords before it is sent) and returns
#    ids, types, timestamps, counts and md5 hashes only: never credentials_entity.data, passwords, MFA secrets, webhook paths or execution data.
#    Nothing is written to the VPS.
#  * Everything runs in disposable local containers labelled purpose=restore-test, with NO network and NO published ports. Anything else is refused.
#  * Decrypted files live in a chmod 700 temp dir and are shredded on exit (also on failure). Keys and passphrases are never printed: gpg-agent handles
#    the passphrase, and the n8n encryption key is only ever compared as length + short sha256, or copied into the no-network n8n container.
#
# usage: restore_test_n8n.sh [--backup-dir DIR] [--stamp YYYYMMDDTHHMMSSZ] [--skip-prod] [--prod-cmd CMD] [--image PG_IMG] [--n8n-image N8N_IMG]
#                            [--skip-creds] [--known-bad ID,ID] [--margin SECONDS] [--report-dir DIR]
#   --known-bad  credential ids already known not to decrypt (orphans): listed, but they no longer make the run fail
#   --prod-cmd   command that reads SQL on stdin and prints unaligned rows (default: ssh to the VPS and psql -d n8n_db inside n8n-enterprise-db). Also PROD_PSQL.
# exit codes: 0 ok, 1 suspicious difference / key mismatch / credentials that do not decrypt, 2 usage or environment, 3 refused (not disposable), 4 backup/restore failure
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HELPER=(python3 -I "$HERE/rt_n8n.py")
BACKUP_DIR="$HOME/backups/hosting3m/auto"; STAMP_ARG=""; SKIP_PROD=0; SKIP_CREDS=0; KNOWN_BAD=""; MARGIN=120; REPORT_DIR="$HOME/restore-test"
IMAGE="ankane/pgvector@sha256:956744bd14e9cbdf639c61c2a2a7c7c2c48a9c8cdd42f7de4ac034f4e96b90f8"          # PostgreSQL 15.4 + pgvector (n8n_db uses the vector extension)
N8N_IMAGE="n8nio/n8n@sha256:846f0248604d82d989e30457277da9004cdf8a69ad7b6a27ae2ad811841cf25d"            # n8nio/n8n:2.29.0 = FROM of infrastructure/Dockerfile.n8n
KEY_ID="${KEY_ID:-DDDE8DFB9508B2B2}"
DEFAULT_PROD='ssh -o BatchMode=yes -o ConnectTimeout=15 vps docker exec -i n8n-enterprise-db psql -U n8n_user -d n8n_db -X -q -A -t -v ON_ERROR_STOP=1'
PROD_CMD="${PROD_PSQL:-$DEFAULT_PROD}"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --backup-dir) BACKUP_DIR="$2"; shift 2;; --stamp) STAMP_ARG="$2"; shift 2;; --skip-prod) SKIP_PROD=1; shift;; --skip-creds) SKIP_CREDS=1; shift;; --known-bad) KNOWN_BAD="$2"; shift 2;;
    --prod-cmd) PROD_CMD="$2"; shift 2;; --image) IMAGE="$2"; shift 2;; --n8n-image) N8N_IMAGE="$2"; shift 2;;
    --margin) MARGIN="$2"; shift 2;; --report-dir) REPORT_DIR="$2"; shift 2;;
    -h|--help) sed -n '2,15p' "$0"; exit 0;; *) echo "unknown option: $1" >&2; exit 2;;
  esac
done
[[ "$MARGIN" =~ ^[0-9]+$ ]] || { echo "margin must be a number" >&2; exit 2; }
[[ -z "$KNOWN_BAD" || "$KNOWN_BAD" =~ ^[A-Za-z0-9,]+$ ]] || { echo "--known-bad must be a comma list of credential ids" >&2; exit 2; }
[[ -z "$STAMP_ARG" || "$STAMP_ARG" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || { echo "--stamp must look like 20261213T093003Z" >&2; exit 2; }
for tool in gpg docker sha256sum python3 shred tar; do command -v "$tool" >/dev/null || { echo "missing tool: $tool" >&2; exit 2; }; done
[[ $SKIP_PROD = 1 ]] || command -v "${PROD_CMD%% *}" >/dev/null || { echo "missing tool for the production command: ${PROD_CMD%% *}" >&2; exit 2; }

TMP=""; DB=restore_test; PGC=""; N8NC=""; RC=0
# ---- safety: only disposable containers may be used or removed ------------------------------------------------------------------------------------------
assert_disposable() {
  local c="$1" label ports mounts net
  label="$(docker inspect -f '{{ index .Config.Labels "purpose" }}' "$c" 2>/dev/null || true)"
  [[ "$label" == "restore-test" ]] || { echo "REFUSED: '$c' is not labelled purpose=restore-test" >&2; return 3; }
  ports="$(docker inspect -f '{{ json .HostConfig.PortBindings }}' "$c")"
  [[ "$ports" == "{}" || "$ports" == "null" ]] || { echo "REFUSED: '$c' publishes ports ($ports)" >&2; return 3; }
  mounts="$(docker inspect -f '{{ range .Mounts }}{{ .Type }} {{ end }}' "$c")"
  [[ "$mounts" != *bind* ]] || { echo "REFUSED: '$c' has a bind mount" >&2; return 3; }
  net="$(docker inspect -f '{{ .HostConfig.NetworkMode }}' "$c")"
  [[ "$net" == "none" ]] || { echo "REFUSED: '$c' has a network ($net)" >&2; return 3; }
}
cleanup() {
  local rc=$?
  set +e
  for c in "$PGC" "$N8NC"; do
    if [[ -n "$c" ]] && assert_disposable "$c" 2>/dev/null; then docker rm -fv "$c" >/dev/null 2>&1; fi
  done
  if [[ -n "$TMP" && "$TMP" == */restore-test-n8n.* && -d "$TMP" ]]; then
    find "$TMP" -type f -exec shred -u {} + 2>/dev/null
    rm -rf --one-file-system "$TMP"
  fi
  echo "cleanup: containers removed, extracted/decrypted files shredded and temp dir deleted (exit $rc)"
  exit $rc
}
trap cleanup EXIT
trap 'exit 130' INT TERM
now() { printf '%s' "${EPOCHREALTIME/./}"; }
secs() { awk -v a="$1" -v b="$2" 'BEGIN { printf "%.1f", (b - a) / 1000000 }'; }
psql_restore() { docker exec -i "$PGC" psql -U postgres -d "$DB" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
WRITE_WORDS='\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|call|do|vacuum|reindex|cluster|refresh|lock|set[[:space:]]+session|reset)\b'
run_prod() {   # $1 = sql file, $2 = output file. Refuses anything that is not a SELECT in a read-only transaction.
  if grep -v '^--' "$1" | sed -E "s/'[^']*'//g" | grep -Eiq "$WRITE_WORDS"; then echo "REFUSED: the production SQL contains a write keyword; nothing was sent" >&2; exit 3; fi
  if ! { head -1 "$1" | grep -q '^BEGIN READ ONLY;' && tail -1 "$1" | grep -q '^ROLLBACK;'; }; then echo "REFUSED: SQL is not wrapped in BEGIN READ ONLY ... ROLLBACK" >&2; exit 3; fi
  # shellcheck disable=SC2086
  $PROD_CMD < "$1" > "$2"
}
keyinfo() { printf 'present, %s chars, sha256 %s' "${#1}" "$(printf '%s' "$1" | sha256sum | cut -c1-8)"; }   # never the value

T_START=$(now)
# ---- 1. pick the newest stamp that has BOTH files, verify checksums -------------------------------------------------------------------------------------
if [[ -n "$STAMP_ARG" ]]; then STAMP="$STAMP_ARG"; else
  STAMP="$(ls -1 "$BACKUP_DIR"/n8n_db_[0-9]*.dump.gpg 2>/dev/null | sed -E 's/.*n8n_db_([0-9]{8}T[0-9]{6}Z)\.dump\.gpg$/\1/' | while read -r s; do [[ -f "$BACKUP_DIR/n8n_config_$s.tar.gz.gpg" ]] && echo "$s"; done | sort | tail -1)"
fi
[[ "$STAMP" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || { echo "no n8n_db_<ts>.dump.gpg with its n8n_config_<ts>.tar.gz.gpg in $BACKUP_DIR" >&2; exit 4; }
F_DB="$BACKUP_DIR/n8n_db_$STAMP.dump.gpg"; F_CFG="$BACKUP_DIR/n8n_config_$STAMP.tar.gz.gpg"; SUMS="$BACKUP_DIR/SHA256SUMS_$STAMP"
[[ -f "$F_DB" && -f "$F_CFG" && -f "$SUMS" ]] || { echo "missing n8n_db / n8n_config / SHA256SUMS for $STAMP: refusing to use unverified backups" >&2; exit 4; }
for f in "$F_DB" "$F_CFG"; do
  b="$(basename "$f")"; line="$(grep -F "  $b" "$SUMS" || true)"
  [[ -n "$line" ]] || { echo "$b is not listed in $(basename "$SUMS")" >&2; exit 4; }
  ( cd "$BACKUP_DIR" && printf '%s\n' "$line" | sha256sum -c - >/dev/null ) || { echo "SHA256 MISMATCH for $b: do not use this backup" >&2; exit 4; }
done
echo "== 1. backups selected and verified"
echo "  n8n_db     : $(basename "$F_DB") ($(stat -c %s "$F_DB") bytes)  sha256 OK"
echo "  n8n_config : $(basename "$F_CFG") ($(stat -c %s "$F_CFG") bytes)  sha256 OK"
gpg --list-secret-keys "$KEY_ID" >/dev/null 2>&1 || { echo "secret key $KEY_ID is not in this keyring" >&2; exit 4; }
TMP="$(mktemp -d "${TMPDIR:-/tmp}/restore-test-n8n.XXXXXX")"; chmod 700 "$TMP"

# ---- 2. n8n_config: names, then extraction and key checks (values never printed) -------------------------------------------------------------------------
gpg --yes --output "$TMP/cfg.tgz" --decrypt "$F_CFG" 2>"$TMP/gpg.err" || { echo "decryption of n8n_config failed" >&2; exit 4; }
chmod 600 "$TMP/cfg.tgz"
tar tzf "$TMP/cfg.tgz" > "$TMP/cfg.names" || { echo "n8n_config is not a valid tar.gz" >&2; exit 4; }
if grep -Eq '(^/|(^|/)\.\.(/|$))' "$TMP/cfg.names"; then echo "REFUSED: the archive has absolute or parent-relative paths; not extracting" >&2; exit 3; fi
echo "== 2. n8n_config archive: $(wc -l < "$TMP/cfg.names") entries (names only; top level and one level below):"
sed -E 's#^\./##; s#/$##' "$TMP/cfg.names" | awk -F/ 'NF>=1 && $1!="" { k=$1; if (NF>=2 && ($1=="n8n_data" || $1=="postgres")) k=$1"/"$2; n[k]++ } END { for (k in n) printf "    %-34s %d entr%s\n", k, n[k], (n[k]==1?"y":"ies") }' | sort
mkdir "$TMP/cfg"; chmod 700 "$TMP/cfg"
tar xzf "$TMP/cfg.tgz" -C "$TMP/cfg" --no-same-owner --no-same-permissions
shred -u "$TMP/cfg.tgz"
CFG="$TMP/cfg"
ENV_KEY=""; CFG_KEY=""; COMPOSE_REF="no"
if [[ -f "$CFG/.env" ]]; then
  ENV_KEY="$(sed -n 's/^N8N_ENCRYPTION_KEY=//p' "$CFG/.env" | head -1)"
  ENV_KEY="${ENV_KEY%\"}"; ENV_KEY="${ENV_KEY#\"}"; ENV_KEY="${ENV_KEY%\'}"; ENV_KEY="${ENV_KEY#\'}"
  echo "  .env                          : exists ($(stat -c %s "$CFG/.env") bytes, mode $(stat -c %a "$CFG/.env"))"
else echo "  .env                          : MISSING"; RC=1; fi
if [[ -n "$ENV_KEY" ]]; then echo "  .env N8N_ENCRYPTION_KEY       : $(keyinfo "$ENV_KEY")"; else echo "  .env N8N_ENCRYPTION_KEY       : NOT DEFINED"; RC=1; fi
if [[ -f "$CFG/n8n_data/config" ]]; then
  CFG_KEY="$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1])).get("encryptionKey",""), end="")' "$CFG/n8n_data/config" 2>/dev/null || true)"
  echo "  n8n_data/config               : exists ($(stat -c %s "$CFG/n8n_data/config") bytes)"
else echo "  n8n_data/config               : MISSING"; RC=1; fi
if [[ -n "$CFG_KEY" ]]; then echo "  n8n_data/config encryptionKey : $(keyinfo "$CFG_KEY")"; else echo "  n8n_data/config encryptionKey : NOT FOUND"; RC=1; fi
if [[ -n "$ENV_KEY" && -n "$CFG_KEY" ]]; then
  if [[ "$ENV_KEY" == "$CFG_KEY" ]]; then echo "  both keys                     : AGREE"; else echo "  both keys                     : DIFFERENT -> SUSPICIOUS: n8n refuses to start when they differ"; RC=1; fi
fi
[[ -f "$CFG/docker-compose.yml" ]] && grep -Fq 'N8N_ENCRYPTION_KEY=${N8N_ENCRYPTION_KEY}' "$CFG/docker-compose.yml" && COMPOSE_REF="yes"
echo "  compose reads it from .env    : $COMPOSE_REF (a literal key inside docker-compose.yml would be a finding)"
for f in docker-compose.yml Dockerfile.n8n custom postgres/initdb n8n_data/workflows_backup.json n8n_data/nodes/package.json; do
  [[ -e "$CFG/$f" ]] && printf '  %-30s: exists\n' "$f" || { printf '  %-30s: MISSING\n' "$f"; }
done
NODES_N="$(grep -c '^n8n_data/nodes/node_modules/[^/]*/\?$' "$TMP/cfg.names" 2>/dev/null || true)"
echo "  community/custom node packages in n8n_data/nodes/node_modules: top-level entries ${NODES_N:-0}"
KEY_FOR_CHECK="${ENV_KEY:-$CFG_KEY}"

# ---- 3. n8n_db: decrypt, restore, fingerprints ---------------------------------------------------------------------------------------------------------
T0=$(now)
gpg --yes --output "$TMP/n8n_db.dump" --decrypt "$F_DB" 2>"$TMP/gpg.err" || { echo "decryption of n8n_db failed" >&2; exit 4; }
chmod 600 "$TMP/n8n_db.dump"
T_DECRYPT=$(secs "$T0" "$(now)")
PGC="restore-test-n8n-pg-$(date +%s)-$$"
docker run -d --name "$PGC" --label purpose=restore-test --network none -e POSTGRES_HOST_AUTH_METHOD=trust "$IMAGE" >/dev/null
assert_disposable "$PGC" || exit 3
for _ in $(seq 1 120); do docker logs "$PGC" 2>&1 | grep -q 'init process complete' && break; sleep 1; done
for _ in $(seq 1 60); do docker exec "$PGC" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$PGC" pg_isready -U postgres >/dev/null || { echo "postgres did not start" >&2; exit 4; }
docker cp "$TMP/n8n_db.dump" "$PGC:/tmp/restore.dump"; shred -u "$TMP/n8n_db.dump"
TOC="$(docker exec "$PGC" pg_restore --list /tmp/restore.dump)"
ARCHIVE_AT="$(sed -n 's/^; Archive created at //p' <<<"$TOC" | head -1)"
SRC_VER="$(sed -n 's/^;     Dumped from database version: //p' <<<"$TOC" | head -1)"
[[ -n "$ARCHIVE_AT" ]] || { echo "the archive has no creation time" >&2; exit 4; }
SNAP_EPOCH="$(date -u -d "$ARCHIVE_AT" +%s)"; CUTOFF_MS=$(( (SNAP_EPOCH - MARGIN) * 1000 ))
echo "== 3. n8n_db: decrypted in ${T_DECRYPT}s; archive created $ARCHIVE_AT (PostgreSQL $SRC_VER), cutoff = archive time minus ${MARGIN}s"
docker exec "$PGC" psql -U postgres -X -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $DB" >/dev/null
T0=$(now)
if ! docker exec "$PGC" pg_restore -U postgres -d "$DB" --no-owner --no-privileges --exit-on-error /tmp/restore.dump 2>"$TMP/restore.err"; then
  echo "pg_restore FAILED:" >&2; tail -5 "$TMP/restore.err" >&2; exit 4
fi
T_RESTORE=$(secs "$T0" "$(now)")
echo "  pg_restore finished with no errors in ${T_RESTORE}s"
"${HELPER[@]}" sql > "$TMP/fp.sql"
psql_restore < "$TMP/fp.sql" > "$TMP/restored.out"
"${HELPER[@]}" summary --restored "$TMP/restored.out"
if [[ $SKIP_PROD = 0 ]]; then
  run_prod "$TMP/fp.sql" "$TMP/prod.out"
  echo "  production: $(sed -n 's/^VERSION|//p' "$TMP/prod.out" | head -1 | cut -c1-60)"
  mkdir -p "$REPORT_DIR"; chmod 700 "$REPORT_DIR"
  REPORT="$REPORT_DIR/restore_test_n8n_${STAMP}_$(date +%Y%m%dT%H%M%S).txt"
  set +e
  "${HELPER[@]}" compare --restored "$TMP/restored.out" --prod "$TMP/prod.out" --cutoff-ms "$CUTOFF_MS" | tee "$REPORT"
  CRC=${PIPESTATUS[0]}
  set -e
  chmod 600 "$REPORT"
  [[ $CRC -eq 0 ]] || { [[ $CRC -eq 1 ]] && RC=1 || exit 4; }
else
  echo "  (production comparison skipped: --skip-prod)"
fi

# ---- 4. can the restored credentials be decrypted with the key from the restored config? --------------------------------------------------------------
# Method: a disposable container of the SAME n8n image as production (no network, no published ports, no mounts, no n8n process started) runs n8n's own
# CipherAes256CBC class (the exact code n8n uses to read credentials_entity.data) over the restored rows. It prints only OK/FAIL, id and type.
# A second run with a deliberately wrong key must give 0 OK: that proves the check can fail.
# Why not start n8n against the restored DB: n8n needs a network path to PostgreSQL, would register webhooks/triggers and could contact external services.
if [[ $SKIP_CREDS = 0 ]]; then
  echo "== 4. credentials decryption check (n8n's own cipher, no n8n process, no network)"
  if [[ -z "$KEY_FOR_CHECK" ]]; then echo "  skipped: no encryption key found in the restored config"; RC=1; else
    psql_restore -c "SELECT id || E'\t' || type || E'\t' || data FROM credentials_entity ORDER BY id" > "$TMP/creds.tsv"
    printf '%s' "$KEY_FOR_CHECK" > "$TMP/key.good"; printf 'x%s' "$KEY_FOR_CHECK" > "$TMP/key.bad"; chmod 600 "$TMP/creds.tsv" "$TMP/key.good" "$TMP/key.bad"
    cat > "$TMP/check.js" <<'JS'
// prints only OK/FAIL, credential id and type; never the decrypted content
const fs = require('fs');
const [, , cipherPath, keyFile, tsv] = process.argv;
const { CipherAes256CBC } = require(cipherPath);
const cipher = new CipherAes256CBC();
const key = fs.readFileSync(keyFile, 'utf8');
let ok = 0, n = 0;
for (const line of fs.readFileSync(tsv, 'utf8').split('\n')) {
  if (!line) continue;
  const [id, type, data] = line.split('\t');
  n++;
  let res = 'FAIL', why = '';
  try {
    if (!data) why = 'EMPTY';
    else if (Buffer.from(data, 'base64').subarray(0, 8).toString() !== 'Salted__') why = 'NOT_N8N_FORMAT';
    else {
      let text;
      try { text = cipher.decrypt(data, key); } catch (e) { why = 'WRONG_KEY_OR_CORRUPT'; }
      if (!why) { try { const o = JSON.parse(text); if (o && typeof o === 'object') { res = 'OK'; ok++; } else why = 'NOT_AN_OBJECT'; } catch (e) { why = 'DECRYPTED_BUT_NOT_JSON'; } }
    }
  } catch (e) { why = 'ERROR'; /* message dropped on purpose */ }
  console.log(`${res}\t${id}\t${type}\t${why}`);
}
console.log(`SUMMARY\t${ok}\t${n}`);
JS
    N8NC="restore-test-n8n-app-$(date +%s)-$$"
    docker create --name "$N8NC" --label purpose=restore-test --network none --security-opt no-new-privileges --entrypoint sleep "$N8N_IMAGE" 600 >/dev/null
    assert_disposable "$N8NC" || exit 3
    docker start "$N8NC" >/dev/null
    docker cp "$TMP/creds.tsv" "$N8NC:/tmp/creds.tsv"; docker cp "$TMP/key.good" "$N8NC:/tmp/key.good"; docker cp "$TMP/key.bad" "$N8NC:/tmp/key.bad"; docker cp "$TMP/check.js" "$N8NC:/tmp/check.js"
    shred -u "$TMP/creds.tsv" "$TMP/key.good" "$TMP/key.bad"
    echo "  image: $(docker inspect -f '{{ .Config.Image }}' "$N8NC") ($(docker exec "$N8NC" n8n --version 2>/dev/null | tail -1))"
    CIPHER="$(docker exec "$N8NC" sh -c 'find /usr/local/lib/node_modules/n8n/node_modules/.pnpm -path "*n8n-core*/dist/encryption/aes-256-cbc.js" 2>/dev/null | head -1')"
    [[ -n "$CIPHER" ]] || { echo "  n8n's cipher module was not found in the image; check not possible" >&2; exit 4; }
    docker exec "$N8NC" node /tmp/check.js "$CIPHER" /tmp/key.good /tmp/creds.tsv > "$TMP/cred.good" || { echo "  the check script failed" >&2; exit 4; }
    docker exec "$N8NC" node /tmp/check.js "$CIPHER" /tmp/key.bad  /tmp/creds.tsv > "$TMP/cred.bad"  || { echo "  the control run failed" >&2; exit 4; }
    docker exec "$N8NC" sh -c 'rm -f /tmp/key.good /tmp/key.bad /tmp/creds.tsv'
    G_OK="$(awk -F'\t' '$1=="SUMMARY"{print $2}' "$TMP/cred.good")"; G_N="$(awk -F'\t' '$1=="SUMMARY"{print $3}' "$TMP/cred.good")"
    B_OK="$(awk -F'\t' '$1=="SUMMARY"{print $2}' "$TMP/cred.bad")"
    echo "  key from the restored config : $G_OK of $G_N credentials decrypt (valid JSON)"
    awk -F'\t' '$1=="OK"||$1=="FAIL"{ t[$3" "$1]++ } END { for (k in t) printf "    %-34s %d\n", k, t[k] }' "$TMP/cred.good" | sort
    NEW_BAD=0
    while IFS=$'\t' read -r _ fid ftype fwhy; do
      case ",$KNOWN_BAD," in *",$fid,"*) tag="known";; *) tag="NEW"; NEW_BAD=$((NEW_BAD + 1));; esac
      meta="$(psql_restore -c "SELECT 'updatedAt ' || c.\"updatedAt\"::date || ', referenced by ' || (SELECT count(*) FROM workflow_entity w WHERE w.nodes::text LIKE '%' || c.id || '%') || ' workflow(s), ' || (SELECT count(*) FROM workflow_entity w WHERE w.active AND w.nodes::text LIKE '%' || c.id || '%') || ' active' FROM credentials_entity c WHERE c.id = '$fid'" </dev/null)"
      echo "    $tag  id=$fid type=$ftype reason=$fwhy; $meta"
    done < <(awk -F'\t' '$1=="FAIL"' "$TMP/cred.good")
    echo "  control with a wrong key     : $B_OK of $G_N decrypt (must be 0, otherwise the check proves nothing)"
    if [[ "$G_N" -eq 0 || "$B_OK" -ne 0 ]]; then echo "  result: PROBLEM - no credentials to test, or the wrong-key control decrypted something"; RC=1
    elif [[ "$G_OK" -eq "$G_N" ]]; then echo "  result: OK - every credential in the backup can be read with the key in the backup"
    elif [[ "$NEW_BAD" -eq 0 ]]; then echo "  result: OK with $((G_N - G_OK)) known undecryptable credential(s) (--known-bad)"
    else echo "  result: PROBLEM - $NEW_BAD credential(s) do not decrypt with the key stored next to the backup; check that this key is the one n8n really runs with (see runbook)"; RC=1; fi
  fi
fi

# ---- 5. RPO / RTO / coverage -------------------------------------------------------------------------------------------------------------------------
T_TOTAL=$(secs "$T_START" "$(now)")
AGE_MIN=$(( ($(date -u +%s) - SNAP_EPOCH) / 60 ))
OUT=$(cat <<TXT

== 5. RPO / RTO
  RPO now      : $(( AGE_MIN / 60 )) h $(( AGE_MIN % 60 )) min since this backup was taken ($ARCHIVE_AT). Workflow edits, credentials and executions after that moment are NOT in it.
  RPO worst    : about 24 h + the pull delay (daily at 03:30 America/Mexico_City, pulled hourly to this laptop).
  RTO measured : decrypt ${T_DECRYPT}s + pg_restore ${T_RESTORE}s of work; whole script ${T_TOTAL}s (laptop). Not measured: a new server, Docker, DNS, Plesk/nginx, TLS.
  Covered      : workflows, workflow history, credentials (encrypted) and their key, users/projects, webhooks, settings, tags, folders, executions kept by n8n,
                 plus the compose dir (.env, docker-compose.yml, Dockerfile.n8n, custom/, postgres/initdb/) and n8n_data (config, nodes/, storage/, ssh/, git/, logs/).
  NOT covered  : binary data of executions if it is stored outside the database, SSL certificates and Plesk/nginx/Cloudflare config, DNS, the upload-file volume,
                 the other PostgreSQL databases of the cluster (only n8n_db and hosting3m_db are dumped), PG roles and passwords, the GPG private key itself.
  Not tested   : booting n8n itself on the restored data (needs a network path to PostgreSQL and would register triggers); the cipher check above covers the credentials.
TXT
)
echo "$OUT"
[[ -n "${REPORT:-}" ]] && { echo "$OUT" >> "$REPORT"; echo "  report       : $REPORT (ids, counts and hashes only)"; }
exit "$RC"
