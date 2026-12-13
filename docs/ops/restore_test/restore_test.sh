#!/usr/bin/env bash
# restore_test.sh -- proves that the newest encrypted hosting3m_db backup can be restored, measures RPO/RTO and compares it with production.
#
#  * Production is only READ: every query is a SELECT inside BEGIN READ ONLY ... ROLLBACK (the SQL is also checked for write keywords before it is sent).
#    Nothing is written to the VPS and nothing is copied from it except hashes, ids, counts and object names.
#  * The restore happens in a disposable local container labelled purpose=restore-test, with NO network and NO published ports. Any other container is refused.
#  * The decrypted dump lives in a chmod 700 temp dir, is shredded as soon as it is inside the container, and everything is removed on exit (also on failure).
#  * Keys and passphrases are never read or printed: gpg-agent/pinentry handles them. The private key never leaves the keyring.
#
# usage: restore_test.sh [--company N] [--backup-dir DIR] [--file FILE.dump.gpg] [--hourly] [--skip-prod] [--prod-cmd CMD] [--image IMG] [--margin SECONDS] [--report-dir DIR]
#   --prod-cmd   command that reads SQL on stdin and prints unaligned rows (default: ssh to the VPS and psql inside n8n-enterprise-db). Also PROD_PSQL.
#   --skip-prod  restore, schema/row sanity and RPO/RTO only; no production comparison
# exit codes: 0 ok (no suspicious difference), 1 suspicious differences, 2 usage/environment error, 3 refused (not a disposable container), 4 backup/restore failure
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HELPER=(python3 -I "$HERE/rt_compare.py")
COMPANY=1; BACKUP_DIR="$HOME/backups/hosting3m/auto"; FILE=""; SKIP_PROD=0; HOURLY=0; IMAGE="ankane/pgvector@sha256:956744bd14e9cbdf639c61c2a2a7c7c2c48a9c8cdd42f7de4ac034f4e96b90f8"; MARGIN=120; REPORT_DIR="$HOME/restore-test"   # image pinned by digest: PostgreSQL 15.4 + pgvector, same as production (not :latest)
KEY_ID="${KEY_ID:-DDDE8DFB9508B2B2}"
DEFAULT_PROD='ssh -o BatchMode=yes -o ConnectTimeout=15 vps docker exec -i n8n-enterprise-db psql -U n8n_user -d hosting3m_db -X -q -A -t -v ON_ERROR_STOP=1'
PROD_CMD="${PROD_PSQL:-$DEFAULT_PROD}"
CONTAINER=""; OWN_CONTAINER=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --company) COMPANY="$2"; shift 2;; --backup-dir) BACKUP_DIR="$2"; shift 2;; --file) FILE="$2"; shift 2;;
    --skip-prod) SKIP_PROD=1; shift;; --prod-cmd) PROD_CMD="$2"; shift 2;; --image) IMAGE="$2"; shift 2;;
    --margin) MARGIN="$2"; shift 2;; --hourly) HOURLY=1; shift;; --report-dir) REPORT_DIR="$2"; shift 2;; --container) CONTAINER="$2"; shift 2;;
    -h|--help) sed -n '2,16p' "$0"; exit 0;; *) echo "unknown option: $1" >&2; exit 2;;
  esac
done
[[ "$COMPANY" =~ ^[0-9]+$ ]] || { echo "company must be a number" >&2; exit 2; }
[[ "$MARGIN" =~ ^[0-9]+$ ]] || { echo "margin must be a number" >&2; exit 2; }
for tool in gpg docker sha256sum python3 shred; do command -v "$tool" >/dev/null || { echo "missing tool: $tool" >&2; exit 2; }; done
[[ $SKIP_PROD = 1 ]] || command -v "${PROD_CMD%% *}" >/dev/null || { echo "missing tool for the production command: ${PROD_CMD%% *}" >&2; exit 2; }

TMP=""; DB=restore_test
# ---- safety: only a disposable container may be used or removed ----------------------------------------------------------------------------------------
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
  if [[ -n "$CONTAINER" && $OWN_CONTAINER = 1 ]] && assert_disposable "$CONTAINER" 2>/dev/null; then docker rm -fv "$CONTAINER" >/dev/null 2>&1; fi
  if [[ -n "$TMP" && "$TMP" == */restore-test.* && -d "$TMP" ]]; then
    find "$TMP" -type f -exec shred -u {} + 2>/dev/null
    rm -rf --one-file-system "$TMP"
  fi
  echo "cleanup: $([[ $OWN_CONTAINER = 1 ]] && echo 'container removed, ')temp dir and decrypted dump deleted (exit $rc)"
  exit $rc
}
trap cleanup EXIT
trap 'exit 130' INT TERM
now() { printf '%s' "${EPOCHREALTIME/./}"; }   # microseconds
secs() { awk -v a="$1" -v b="$2" 'BEGIN { printf "%.1f", (b - a) / 1000000 }'; }
psql_restore() { docker exec -i "$CONTAINER" psql -U postgres -d "$DB" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }   # SQL comes on stdin
WRITE_WORDS='\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|call|do|vacuum|reindex|cluster|refresh|lock|set[[:space:]]+session|reset)\b'
run_prod() {   # $1 = sql file, $2 = output file. Refuses anything that is not a SELECT in a read-only transaction.
  if grep -v '^--' "$1" | sed -E "s/'[^']*'//g; /^SET LOCAL /d" | grep -Eiq "$WRITE_WORDS"; then
    echo "REFUSED: the production SQL contains a write keyword; nothing was sent" >&2; exit 3
  fi
  if ! { head -1 "$1" | grep -q '^BEGIN READ ONLY;' && tail -1 "$1" | grep -q '^ROLLBACK;'; }; then
    echo "REFUSED: SQL is not wrapped in BEGIN READ ONLY ... ROLLBACK" >&2; exit 3
  fi
  # shellcheck disable=SC2086
  $PROD_CMD < "$1" > "$2"
}

[[ -z "$CONTAINER" ]] || assert_disposable "$CONTAINER" || exit 3   # a container given with --container is checked before anything is decrypted
T_START=$(now)
# ---- 1. latest backup + checksum ---------------------------------------------------------------------------------------------------------------------------
# daily: hosting3m_db_<ts>.dump.gpg + SHA256SUMS_<ts>;  hourly (--hourly): hourly_hosting3m_db_<ts>.dump.gpg + SHA256SUMS_hourly_<ts>
if [[ $HOURLY = 1 ]]; then PREFIX="hourly_hosting3m_db"; SUMS_PREFIX="SHA256SUMS_hourly"; else PREFIX="hosting3m_db"; SUMS_PREFIX="SHA256SUMS"; fi
if [[ -z "$FILE" ]]; then FILE="$(ls -1 "$BACKUP_DIR"/${PREFIX}_[0-9]*.dump.gpg 2>/dev/null | sort | tail -1)"; fi
[[ -n "$FILE" && -f "$FILE" ]] || { echo "no ${PREFIX}_<ts>.dump.gpg in $BACKUP_DIR" >&2; exit 4; }
BASE="$(basename "$FILE")"
case "$BASE" in hourly_*) PREFIX="hourly_hosting3m_db"; SUMS_PREFIX="SHA256SUMS_hourly";; *) PREFIX="hosting3m_db"; SUMS_PREFIX="SHA256SUMS";; esac   # --file decides by its own name
STAMP="$(sed -E "s/^${PREFIX}_([0-9]{8}T[0-9]{6}Z)\\.dump\\.gpg\$/\\1/" <<<"$BASE")"
[[ "$STAMP" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || { echo "unexpected file name: $BASE" >&2; exit 4; }
SUMS="$(dirname "$FILE")/${SUMS_PREFIX}_$STAMP"
[[ -f "$SUMS" ]] || { echo "missing checksum file $(basename "$SUMS"): refusing to use an unverified backup" >&2; exit 4; }
LINE="$(grep -F "  $BASE" "$SUMS" || true)"
[[ -n "$LINE" ]] || { echo "$BASE is not listed in $(basename "$SUMS")" >&2; exit 4; }
( cd "$(dirname "$FILE")" && printf '%s\n' "$LINE" | sha256sum -c - >/dev/null ) || { echo "SHA256 MISMATCH for $BASE: do not use this backup" >&2; exit 4; }
echo "== 1. backup selected and verified"
echo "  file      : $BASE ($(stat -c %s "$FILE") bytes)"
echo "  sha256    : OK against $(basename "$SUMS")"
FILE_TS="$(sed -E 's/^([0-9]{4})([0-9]{2})([0-9]{2})T([0-9]{2})([0-9]{2})([0-9]{2})Z$/\1-\2-\3 \4:\5:\6 UTC/' <<<"$STAMP")"
echo "  name time : $FILE_TS"

# ---- 2. decrypt into a private temp dir ---------------------------------------------------------------------------------------------------------------------
gpg --list-secret-keys "$KEY_ID" >/dev/null 2>&1 || { echo "secret key $KEY_ID is not in this keyring" >&2; exit 4; }
TMP="$(mktemp -d "${TMPDIR:-/tmp}/restore-test.XXXXXX")"; chmod 700 "$TMP"
T0=$(now)
gpg --yes --output "$TMP/hosting3m_db.dump" --decrypt "$FILE" 2>"$TMP/gpg.err" || { echo "decryption failed (gpg said: $(grep -v -i 'passphrase' "$TMP/gpg.err" | tail -2 | tr '\n' ' '))" >&2; exit 4; }
chmod 600 "$TMP/hosting3m_db.dump"
T_DECRYPT=$(secs "$T0" "$(now)")
echo "== 2. decrypted in ${T_DECRYPT}s ($(stat -c %s "$TMP/hosting3m_db.dump") bytes, mode 600, dir mode 700)"

# ---- 3. disposable container ---------------------------------------------------------------------------------------------------------------------------------
if [[ -z "$CONTAINER" ]]; then
  CONTAINER="restore-test-$(date +%s)-$$"; OWN_CONTAINER=1
  docker run -d --name "$CONTAINER" --label purpose=restore-test --network none -e POSTGRES_HOST_AUTH_METHOD=trust "$IMAGE" >/dev/null
fi
assert_disposable "$CONTAINER" || exit 3
# the image starts a temporary server during init: wait for the real one
for _ in $(seq 1 120); do docker logs "$CONTAINER" 2>&1 | grep -q 'init process complete' && break; sleep 1; done
for _ in $(seq 1 60); do docker exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$CONTAINER" pg_isready -U postgres >/dev/null || { echo "postgres did not start" >&2; exit 4; }
docker cp "$TMP/hosting3m_db.dump" "$CONTAINER:/tmp/restore.dump"
shred -u "$TMP/hosting3m_db.dump"            # the decrypted file is gone from the laptop as soon as it is inside the container
echo "== 3. container $CONTAINER ($IMAGE) ready; decrypted file shredded from the laptop"

TOC="$(docker exec "$CONTAINER" pg_restore --list /tmp/restore.dump)"
ENTRIES="$(grep -cvE '^;' <<<"$TOC" || true)"
ARCHIVE_AT="$(sed -n 's/^; Archive created at //p' <<<"$TOC" | head -1)"
SRC_VER="$(sed -n 's/^;     Dumped from database version: //p' <<<"$TOC" | head -1)"
[[ -n "$ARCHIVE_AT" ]] || { echo "the archive has no creation time; cannot compute the comparison cutoff" >&2; exit 4; }
SNAP_EPOCH="$(date -u -d "$ARCHIVE_AT" +%s)"
CUTOFF="$(date -u -d "@$((SNAP_EPOCH - MARGIN))" '+%Y-%m-%d %H:%M:%S+00')"
echo "  archive   : created $ARCHIVE_AT, $ENTRIES TOC entries, dumped from PostgreSQL $SRC_VER"
echo "  cutoff    : $CUTOFF (archive time minus ${MARGIN}s): rows created before it must be identical in production"

# ---- 4. restore (timed) ---------------------------------------------------------------------------------------------------------------------------------------
docker exec "$CONTAINER" psql -U postgres -X -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $DB" >/dev/null
T0=$(now)
if ! docker exec "$CONTAINER" pg_restore -U postgres -d "$DB" --no-owner --no-privileges --exit-on-error /tmp/restore.dump 2>"$TMP/restore.err"; then
  echo "pg_restore FAILED:" >&2; tail -5 "$TMP/restore.err" >&2; exit 4
fi
T_RESTORE=$(secs "$T0" "$(now)")
echo "== 4. pg_restore finished with no errors in ${T_RESTORE}s"

# ---- 5. fingerprints ------------------------------------------------------------------------------------------------------------------------------------------
"${HELPER[@]}" probe-sql  > "$TMP/probe.sql"
"${HELPER[@]}" schema-sql > "$TMP/schema.sql"
psql_restore < "$TMP/probe.sql" > "$TMP/restored.cols"
cp "$TMP/restored.cols" "$TMP/common.cols"
VER_R="$(sed -n 's/^VERSION|//p' "$TMP/restored.cols" | head -1)"
echo "  restore PostgreSQL : $VER_R"
[[ "$VER_R" == *"PostgreSQL ${SRC_VER%% *}"* ]] || echo "  WARNING: the restore server ($VER_R) is not the version that made the dump ($SRC_VER)"
if [[ $SKIP_PROD = 0 ]]; then
  run_prod "$TMP/probe.sql" "$TMP/prod.cols"
  VER_P="$(sed -n 's/^VERSION|//p' "$TMP/prod.cols" | head -1)"
  echo "  production PostgreSQL: $VER_P"
  [[ "${VER_R%% on *}" == "${VER_P%% on *}" ]] || echo "  NOTE: different server versions; definitions are compared normalized, names exactly"
  [[ -s "$TMP/prod.cols" ]] || { echo "production returned no columns (wrong database or tables?)" >&2; exit 4; }
  "${HELPER[@]}" common-cols "$TMP/restored.cols" "$TMP/prod.cols" > "$TMP/common.cols"
fi
"${HELPER[@]}" data-sql --side-cols "$TMP/restored.cols" --common "$TMP/common.cols" --company "$COMPANY" --cutoff "$CUTOFF" > "$TMP/data_restored.sql"
psql_restore < "$TMP/schema.sql"        > "$TMP/restored.out"
psql_restore < "$TMP/data_restored.sql" >> "$TMP/restored.out"
echo "== 5. restored fingerprints: $(grep -c '^ROW|' "$TMP/restored.out") historical row hashes, $(grep -c '^SCHEMA|' "$TMP/restored.out") schema lines"

# sanity that does not need production: the restored tables exist and the company has data
for t in hotel_bookings hotel_booking_payments hotel_expenses hotel_guests hotel_audit_log crud_models; do
  n="$(psql_restore -c "SELECT count(*) FROM public.$t" 2>/dev/null || echo MISSING)"; printf '  restored %-24s rows: %s\n' "$t" "$n"
done

RC=0
if [[ $SKIP_PROD = 0 ]]; then
  "${HELPER[@]}" bounds "$TMP/restored.out" > "$TMP/bounds.txt"
  "${HELPER[@]}" data-sql --side-cols "$TMP/prod.cols" --common "$TMP/common.cols" --company "$COMPANY" --cutoff "$CUTOFF" --bounds "$TMP/bounds.txt" > "$TMP/data_prod.sql"
  : > "$TMP/prod.out"
  run_prod "$TMP/schema.sql" "$TMP/prod_schema.out"; cat "$TMP/prod_schema.out" >> "$TMP/prod.out"
  run_prod "$TMP/data_prod.sql" "$TMP/prod_data.out"; cat "$TMP/prod_data.out" >> "$TMP/prod.out"
  echo "== 6. production fingerprints read (SELECT only, BEGIN READ ONLY)"
  mkdir -p "$REPORT_DIR"; chmod 700 "$REPORT_DIR"
  REPORT="$REPORT_DIR/restore_test_${STAMP}_$(date +%Y%m%dT%H%M%S).txt"
  set +e
  "${HELPER[@]}" compare --restored "$TMP/restored.out" --prod "$TMP/prod.out" --cutoff "$CUTOFF" --company "$COMPANY" | tee "$REPORT"
  RC=${PIPESTATUS[0]}
  set -e
fi

# ---- 7. RPO / RTO -----------------------------------------------------------------------------------------------------------------------------------------------
T_TOTAL=$(secs "$T_START" "$(now)")
NOW_EPOCH="$(date -u +%s)"
AGE_MIN=$(( (NOW_EPOCH - SNAP_EPOCH) / 60 ))
OUT=$(cat <<TXT

== 7. RPO / RTO
  RPO now      : $(( AGE_MIN / 60 )) h $(( AGE_MIN % 60 )) min since this backup was taken ($ARCHIVE_AT). Data written after that moment is NOT in it.
  RPO worst    : about 24 h + the pull delay (backup daily 03:30 America/Mexico_City, pulled hourly to this laptop).
  RTO measured : decrypt ${T_DECRYPT}s + pg_restore ${T_RESTORE}s = $(awk -v a="$T_DECRYPT" -v b="$T_RESTORE" 'BEGIN{printf "%.1f", a+b}')s of work; whole script ${T_TOTAL}s (laptop; the VPS will differ).
  Not measured : time to get a server, install Docker, copy .env/compose and repoint DNS (see the "not covered" list of the runbook).
TXT
)
echo "$OUT"
[[ -n "${REPORT:-}" ]] && { echo "$OUT" >> "$REPORT"; chmod 600 "$REPORT"; echo "  report       : $REPORT (ids, counts and hashes only)"; }
if [[ $SKIP_PROD = 1 ]]; then echo "  (production comparison skipped: --skip-prod)"; fi
exit "$RC"
