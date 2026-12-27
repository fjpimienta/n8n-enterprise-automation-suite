#!/usr/bin/env bash
# Pull new encrypted backups from the VPS with a read-only key, verify checksums, keep 30 days.
# The restricted key maps "/" to the backup folder on the server. IdentityAgent=none and ControlPath=none keep ssh from
# using the admin key loaded in the agent: with that key "/" is the whole server disk (happened on 2026-12-26).
# The include/exclude filter is the second barrier: only backup files are ever copied.
set -uo pipefail
KEY="${KEY:-$HOME/.ssh/id_ed25519_hosting3m_backup_pull}"
DEST="${DEST:-$HOME/backups/hosting3m/auto}"
LOG="${LOG:-$HOME/backups/hosting3m/pull.log}"
KEEP_DAYS="${KEEP_DAYS:-30}"
MAX_AGE_MIN="${MAX_AGE_MIN:-1560}"
mkdir -p "$DEST"
exec 9>"$DEST/.pull.lock"
flock -n 9 || exit 0
log() { echo "$(date -Is) $*" >> "$LOG"; }
if ! rsync -a --ignore-existing --timeout=60 \
     --include='/*.gpg' --include='/SHA256SUMS_*' --exclude='*' \
     -e "ssh -i $KEY -o IdentityAgent=none -o ControlPath=none -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=15" vps:/ "$DEST/"; then
  log "pull FAILED (VPS unreachable or restricted key refused)"
  exit 1
fi
cd "$DEST" || exit 1
if [ -z "$(find . -maxdepth 1 -type f -name '*.gpg' -mmin -"$MAX_AGE_MIN" -print -quit)" ]; then
  log "pull FAILED (no backup newer than $MAX_AGE_MIN minutes)"
  exit 1
fi
find "$DEST" -maxdepth 1 -type f \( -name '*.gpg' -o -name 'SHA256SUMS_*' \) -mtime +"$KEEP_DAYS" -delete
bad=0
for f in SHA256SUMS_*; do
  [ -e "$f" ] || continue
  present=0
  while read -r _ name; do [ -e "${name#\*}" ] && present=1; done < "$f"
  [ "$present" = 1 ] || continue   # nothing left to verify for this checksum file
  sha256sum --quiet --ignore-missing -c "$f" >/dev/null 2>&1 || { log "CHECKSUM FAILED for $f"; bad=1; }
done
# shellcheck disable=SC2012
[ "$bad" = 0 ] && log "ok: $(ls -1 ./*.gpg 2>/dev/null | wc -l) encrypted files present"
exit "$bad"
