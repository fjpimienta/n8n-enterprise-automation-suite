#!/usr/bin/env bash
# PROPOSAL (not installed). Hourly encrypted pg_dump of hosting3m_db only, for the VPS (user root).
#
# Aligned with the daily job (confirmed on the VPS):
#   gpg   : gpg --batch --yes --encrypt --recipient <fpr> --trust-model always
#   dump  : docker exec n8n-enterprise-db sh -c 'nice -n 19 pg_dump -Fc -U "$POSTGRES_USER" -d hosting3m_db'
#   alert : Healthchecks, URL read from /root/.hosting3m-monitor.env, pings <url>/start, <url> (success) and <url>/fail
# Deliberate difference from the daily job: the dump goes to a tmpfs file (/dev/shm, mode 700) instead of straight into gpg,
# so it can be validated with pg_restore --list BEFORE it is encrypted and published. The plaintext never touches the disk.
#
# Output (same directory the laptop already pulls; no name matches the daily globs):
#   hourly_hosting3m_db_<ts>.dump.gpg     <ts> = UTC, same format as the daily files
#   SHA256SUMS_hourly_<ts>                "<sha256>  <file name>", the format the pull script verifies
# Retention: 48 h, only those two patterns, only while the job is healthy. The daily files are never matched.
#
# usage: hosting3m-hourly-db-backup.sh [--dry-run]
#   --dry-run  dump + validate + encrypt into the temp dir, print what would happen, change nothing in OUT_DIR, send no ping
# env (all optional): OUT_DIR TMP_DIR LOCK CONTAINER RECIPIENT KEEP_MIN MIN_BYTES MIN_TOC HC_ENV
set -Eeuo pipefail
umask 077
MODE="${1:-run}"
[[ "$MODE" == "run" || "$MODE" == "--dry-run" ]] || { echo "usage: $0 [--dry-run]" >&2; exit 2; }
OUT_DIR="${OUT_DIR:-/root/backups/auto}"
TMP_DIR="${TMP_DIR:-/root/backups/.hourly-tmp}"          # same filesystem as OUT_DIR (atomic mv) and OUTSIDE the rrsync root (never pulled half-written)
LOCK="${LOCK:-/run/lock/hosting3m-hourly-db-backup.lock}"
CONTAINER="${CONTAINER:-n8n-enterprise-db}"
RECIPIENT="${RECIPIENT:-DDDE8DFB9508B2B2}"                # TODO(verify): the daily script passes the full fingerprint; same key
KEEP_MIN="${KEEP_MIN:-2880}"                              # 48 h
MIN_BYTES="${MIN_BYTES:-100000}"                          # a real dump is ~0.8 MB; anything tiny is a failure
MIN_TOC="${MIN_TOC:-100}"                                 # the real dump has ~1650 TOC entries
HC_ENV="${HC_ENV:-/root/.hosting3m-monitor.env}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
NAME="hourly_hosting3m_db_${TS}.dump.gpg"
SUMS="SHA256SUMS_hourly_${TS}"
WORK=""; STEP="start"; HC_URL=""

log() { logger -t hosting3m-hourly -- "$*" 2>/dev/null || true; echo "$(date -Is) $*" >&2; }

# HC_HOURLY_URL is read as data (never sourced, never printed). A missing URL is logged and the backup still runs.
if [[ -r "$HC_ENV" ]]; then
  HC_URL="$(sed -n -E 's/^(export[[:space:]]+)?HC_HOURLY_URL=//p' "$HC_ENV" | head -1 | tr -d "\"'" | sed 's#/*$##')"
fi
[[ -n "$HC_URL" ]] || log "HC_HOURLY_URL not found in $HC_ENV: running without Healthchecks pings"
ping_hc() {   # $1 = "" (success) | /start | /fail ; $2 = optional short text body (step name only: no output, no paths, no URL)
  [[ "$MODE" == "run" && -n "$HC_URL" ]] || return 0
  curl -fsS -m 10 --retry 3 --data-raw "${2:-}" "${HC_URL}${1:-}" >/dev/null 2>&1 || log "Healthchecks ping ${1:-success} failed (backup itself is not affected)"
}

cleanup() {
  local rc=$?
  if [[ -n "$WORK" && -d "$WORK" ]]; then find "$WORK" -type f -exec shred -u {} + 2>/dev/null || true; rm -rf "$WORK"; fi
  rm -f "$TMP_DIR/$NAME" "$TMP_DIR/$SUMS" 2>/dev/null || true
  exit $rc
}
fail() { log "FAILED at step '$STEP' (line $1)"; ping_hc /fail "failed at step: $STEP"; }
trap 'fail $LINENO' ERR
trap cleanup EXIT

STEP="lock"
mkdir -p "$(dirname "$LOCK")"; exec 9>"$LOCK"
flock -n 9 || { log "previous run still active, skipping (no ping: Healthchecks will alert if this repeats)"; exit 0; }
ping_hc /start

STEP="prepare"
install -d -m 700 "$TMP_DIR"; [[ -d "$OUT_DIR" ]] || { log "missing $OUT_DIR"; false; }
[[ "$(stat -c %d "$TMP_DIR")" == "$(stat -c %d "$OUT_DIR")" ]] || { log "TMP_DIR and OUT_DIR are on different filesystems (mv would not be atomic)"; false; }
WORK="$(mktemp -d /dev/shm/hosting3m-hourly.XXXXXX)"     # tmpfs, mode 700
AVAIL_KB="$(df --output=avail -k "$OUT_DIR" | tail -1)"; (( AVAIL_KB > 200000 )) || { log "less than 200 MB free"; false; }

STEP="pg_dump"
docker exec "$CONTAINER" sh -c 'nice -n 19 pg_dump -Fc -U "$POSTGRES_USER" -d hosting3m_db' > "$WORK/db.dump"
[[ "$(stat -c %s "$WORK/db.dump")" -ge "$MIN_BYTES" ]] || { log "dump smaller than $MIN_BYTES bytes"; false; }

STEP="validate dump (pg_restore --list)"
docker exec -i "$CONTAINER" pg_restore --list < "$WORK/db.dump" > "$WORK/toc.txt"
grep -q "dbname: hosting3m_db" "$WORK/toc.txt"
[[ "$(grep -cvE '^;' "$WORK/toc.txt")" -ge "$MIN_TOC" ]] || { log "TOC suspiciously short"; false; }

STEP="encrypt"
gpg --batch --yes --encrypt --recipient "$RECIPIENT" --trust-model always --output "$TMP_DIR/$NAME" "$WORK/db.dump"
PACKETS="$(LC_ALL=C gpg --list-packets "$TMP_DIR/$NAME" 2>/dev/null || true)"   # exit != 0 without the private key (as on the VPS); captured first: grep -q under pipefail would SIGPIPE gpg
grep -q 'pubkey enc packet' <<<"$PACKETS" || { log "encrypted file has no recipient packet"; false; }
SIZE="$(stat -c %s "$TMP_DIR/$NAME")"
(cd "$TMP_DIR" && sha256sum "$NAME" > "$SUMS")           # relative name, two spaces: what `sha256sum -c` run inside the pull directory expects
chmod 600 "$TMP_DIR/$NAME" "$TMP_DIR/$SUMS"

if [[ "$MODE" == "--dry-run" ]]; then
  echo "DRY RUN: would publish  $OUT_DIR/$NAME ($SIZE bytes)"
  echo "DRY RUN: would publish  $OUT_DIR/$SUMS (sha256 $(cut -c1-12 "$TMP_DIR/$SUMS")...)"
  echo "DRY RUN: Healthchecks   $([[ -n "$HC_URL" ]] && echo 'URL found (not printed); no ping sent in dry run' || echo 'URL NOT found')"
  echo "DRY RUN: retention would delete (older than $KEEP_MIN min, only these two patterns):"
  find "$OUT_DIR" -maxdepth 1 -type f \( -name 'hourly_hosting3m_db_*.dump.gpg' -o -name 'SHA256SUMS_hourly_*' \) -mmin +"$KEEP_MIN" -print | sed 's/^/  /'
  echo "DRY RUN: files that must stay untouched (everything else): $(find "$OUT_DIR" -maxdepth 1 -type f ! -name 'hourly_hosting3m_db_*' ! -name 'SHA256SUMS_hourly_*' | wc -l)"
  exit 0
fi

STEP="publish"
mv "$TMP_DIR/$NAME" "$OUT_DIR/$NAME"        # the data file first, its checksum last: the verifier ignores a checksum without data, never the reverse
mv "$TMP_DIR/$SUMS" "$OUT_DIR/$SUMS"
log "ok: $NAME ($SIZE bytes)"

STEP="retention"
# healthy = an hourly file younger than 2 h exists (the one just written). Never delete when that is not true.
if [[ -n "$(find "$OUT_DIR" -maxdepth 1 -type f -name 'hourly_hosting3m_db_*.dump.gpg' -mmin -120 -print -quit)" ]]; then
  find "$OUT_DIR" -maxdepth 1 -type f \( -name 'hourly_hosting3m_db_*.dump.gpg' -o -name 'SHA256SUMS_hourly_*' \) -mmin +"$KEEP_MIN" -delete
fi

STEP="ping"
ping_hc ""        # success
