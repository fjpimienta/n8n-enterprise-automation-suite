#!/usr/bin/env bash
# hosting3m automatic backup (cron, daily). Encrypts straight to a GPG PUBLIC key:
# no passphrase and no plaintext dump ever touch this server.
# Output: n8n_db dump, hosting3m_db dump, n8n config tarball, CFDI tarball, uploaded files tarball, SHA256SUMS. Pings Healthchecks.
#
# Installed on the VPS as /usr/local/sbin/hosting3m-backup.sh, run by /etc/cron.d/hosting3m-backup
# (see hosting3m-backup.cron). This file is the versioned copy: keep both in sync.
set -Eeuo pipefail
umask 077

ENV_FILE="${ENV_FILE:-/root/.hosting3m-monitor.env}"
OUT_DIR="${OUT_DIR:-/root/backups/auto}"
KEY_FPR="${KEY_FPR:-BB97CA03E1258BD3F3AE3361DDDE8DFB9508B2B2}"
KEEP_DAYS="${KEEP_DAYS:-7}"
MIN_FREE_GB="${MIN_FREE_GB:-3}"
MIN_DUMP_BYTES="${MIN_DUMP_BYTES:-100000}"
MIN_CFG_BYTES="${MIN_CFG_BYTES:-100000}"
DB_CONTAINER="${DB_CONTAINER:-n8n-enterprise-db}"
COMPOSE_DIR="${COMPOSE_DIR:-/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose/infrastructure}"
N8N_DATA="${N8N_DATA:-/opt/n8n/data/n8n_data}"
CFDI_PARENT="${CFDI_PARENT:-$COMPOSE_DIR/data}"
UPLOAD_CONTAINER="${UPLOAD_CONTAINER:-upload-file}"

exec 9>"${LOCK_FILE:-/var/lock/hosting3m-backup.lock}"
flock -n 9 || exit 0
# shellcheck disable=SC1090
. "$ENV_FILE"
: "${HC_BACKUP_URL:?HC_BACKUP_URL missing}"

TS="$(date -u +%Y%m%dT%H%M%SZ)"
START="$(date +%s)"
ping_hc() { curl -fsS -m 10 --retry 3 -X POST --data-raw "$2" "${HC_BACKUP_URL}$1" >/dev/null 2>&1 || logger -t hosting3m-backup "healthchecks ping failed"; }

on_error() {
  local rc=$? line=$1
  rm -f -- "$OUT_DIR"/*.partial 2>/dev/null || true
  logger -t hosting3m-backup "FAILED rc=$rc line=$line ts=$TS"
  ping_hc /fail "backup failed (exit $rc, line $line, run $TS)"
  exit "$rc"
}
trap 'on_error $LINENO' ERR

ping_hc /start "backup start $TS"
mkdir -p "$OUT_DIR"
free_gb="$(df --output=avail -BG "$OUT_DIR" | tail -1 | tr -dc '0-9')"
[ "${free_gb:-0}" -ge "$MIN_FREE_GB" ] || { echo "only ${free_gb}G free (min ${MIN_FREE_GB}G)" >&2; false; }

encrypt() { gpg --batch --yes --encrypt --recipient "$KEY_FPR" --trust-model always -o "$1"; }

dump_db() { # $1 = database name
  local out="$OUT_DIR/${1}_${TS}.dump.gpg"
  docker exec "$DB_CONTAINER" sh -c "nice -n 19 pg_dump -Fc -U \"\$POSTGRES_USER\" -d $1" | encrypt "$out.partial"
  [ "$(stat -c %s "$out.partial")" -ge "$MIN_DUMP_BYTES" ] || { echo "dump $1 too small" >&2; false; }
  mv -- "$out.partial" "$out"
}
dump_db n8n_db
dump_db hosting3m_db

cfg=()
missing=""
for p in .env docker-compose.yml Dockerfile.n8n custom postgres/initdb; do
  if [ -e "$COMPOSE_DIR/$p" ]; then cfg+=("$p"); else missing="$missing $p"; fi
done
cfgout="$OUT_DIR/n8n_config_${TS}.tar.gz.gpg"
{ tar -C "$COMPOSE_DIR" --warning=no-file-changed --exclude='*.log' -czf - "${cfg[@]}" \
    -C "$(dirname "$N8N_DATA")" "$(basename "$N8N_DATA")"; rc=$?; [ "$rc" -le 1 ] || exit "$rc"; } | encrypt "$cfgout.partial"
[ "$(stat -c %s "$cfgout.partial")" -ge "$MIN_CFG_BYTES" ] || { echo "config tarball too small" >&2; false; }
mv -- "$cfgout.partial" "$cfgout"

# CFDI XML/PDF written by cfdi-service (SAT retention: 5 years). Not part of n8n_config.
cfdiout="$OUT_DIR/cfdi_${TS}.tar.gz.gpg"
tar -C "$CFDI_PARENT" -czf - cfdi | encrypt "$cfdiout.partial"
[ -s "$cfdiout.partial" ] || { echo "cfdi tarball empty" >&2; false; }
mv -- "$cfdiout.partial" "$cfdiout"

# Files uploaded through the Media Server (upload-file), including guest ID photos. The host folder is read from the
# container's mount, so this job never packs an old copy of the folder.
updir="$(docker inspect "$UPLOAD_CONTAINER" --format '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Source}}{{end}}{{end}}')"
[ -d "$updir" ] || { echo "uploads folder not found" >&2; false; }
upout="$OUT_DIR/uploads_${TS}.tar.gz.gpg"
{ tar -C "$(dirname "$updir")" --warning=no-file-changed -czf - "$(basename "$updir")"; rc=$?; [ "$rc" -le 1 ] || exit "$rc"; } | encrypt "$upout.partial"
[ -s "$upout.partial" ] || { echo "uploads tarball empty" >&2; false; }
mv -- "$upout.partial" "$upout"

( cd "$OUT_DIR" && sha256sum -- *_"$TS".*.gpg > "SHA256SUMS_$TS" )

find "$OUT_DIR" -maxdepth 1 -type f \( -name '*.gpg' -o -name 'SHA256SUMS_*' \) -mtime +"$KEEP_DAYS" -delete

dur=$(( $(date +%s) - START ))
sizes="$(cd "$OUT_DIR" && stat -c '%n %s' -- *_"$TS".*.gpg | tr '\n' ';')"
logger -t hosting3m-backup "OK ts=$TS dur=${dur}s missing=[${missing# }] $sizes"
ping_hc "" "backup ok $TS dur=${dur}s missing=[${missing# }] $sizes"
