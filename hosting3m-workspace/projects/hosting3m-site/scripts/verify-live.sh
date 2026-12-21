#!/usr/bin/env bash
# Used by CI after deploy/prod is published: waits until the server has published the commit, purges the CDN for the
# site's hostnames only, and runs a few smoke checks. It does not deploy anything.
#
# Usage: verify-live.sh <source_commit>
# Environment: CLOUDFLARE_ZONE_ID, CLOUDFLARE_PURGE_TOKEN (permission: Cache Purge on this zone only).
# Optional: WAIT_ATTEMPTS (default 80), WAIT_SECONDS (default 15), SETTLE_SECONDS (default 30).
set -euo pipefail

readonly SITE="https://hosting3m.com"
commit="${1:-}"
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo "Usage: ${0##*/} <source_commit>" >&2; exit 2; }
[[ -n "${CLOUDFLARE_ZONE_ID:-}" && -n "${CLOUDFLARE_PURGE_TOKEN:-}" ]] ||
  { echo "ERROR: CLOUDFLARE_ZONE_ID and CLOUDFLARE_PURGE_TOKEN must be set." >&2; exit 2; }
attempts="${WAIT_ATTEMPTS:-80}"
wait_seconds="${WAIT_SECONDS:-15}"
settle_seconds="${SETTLE_SECONDS:-30}"

die() {
  echo "ERROR: $*" >&2
  exit 1
}

# The query string is different every time, so no cache can answer.
live_commit() {
  curl -fsS --max-time 20 "$SITE/BUILD_INFO?check=$1" 2> /dev/null | sed -n 's/^source_commit=//p' | head -n 1 || true
}

live=""
for ((i = 1; i <= attempts; i++)); do
  live="$(live_commit "$commit-$i")"
  [[ "$live" != "$commit" ]] || break
  sleep "$wait_seconds"
done
[[ "$live" == "$commit" ]] ||
  die "the site still reports '${live:-no answer}' instead of $commit. Read the server log (docs/deploy/README.md, section 10)."
echo "The site reports $commit."
# BUILD_INFO can be copied before the other files: let the copy (or a rollback) finish.
sleep "$settle_seconds"

# Purge by hostname: the other hostnames of the zone (n8n among them) are not affected. The token goes through stdin.
response="$(curl -sS --max-time 30 --retry 3 -X POST --header @- \
  --header 'Content-Type: application/json' \
  --data '{"hosts":["hosting3m.com","www.hosting3m.com"]}' \
  "https://api.cloudflare.com/client/v4/zones/${CLOUDFLARE_ZONE_ID}/purge_cache" \
  <<< "Authorization: Bearer ${CLOUDFLARE_PURGE_TOKEN}")" || die "the Cloudflare purge request failed; the new version is live"
grep -Eq '"success": *true' <<< "$response" || die "Cloudflare refused the purge; the new version is live: $response"
echo "CDN cache purged."

expect_status() {
  local status
  status="$(curl -sS -L --max-time 20 -o /dev/null -w '%{http_code}' "$SITE$2")" || true
  [[ "$status" == "$1" ]] || die "$SITE$2 answered $status, expected $1"
  echo "$2 -> $status"
}
expect_status 200 /
expect_status 200 /portfolio
expect_status 200 /jornada
expect_status 200 /aviso-de-privacidad
expect_status 404 /no-existe

headers="$(curl -sS --max-time 20 -o /dev/null -D - "$SITE/")" || die "cannot read the headers of $SITE/"
grep -qi '^content-security-policy' <<< "$headers" || die "the home page has no Content-Security-Policy header"
if grep -qi '^x-robots-tag:.*noindex' <<< "$headers"; then die "the home page is served with noindex"; fi

[[ "$(live_commit "$commit-final")" == "$commit" ]] || die "the site no longer reports $commit: the server rolled it back"
echo "Release $commit verified."
