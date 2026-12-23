#!/usr/bin/env bash
# Tests for docs/ops/panel_autodeploy/panel-autodeploy.sh. Everything runs in a temp tree: the script is copied with its
# paths rewritten and its root check removed, the remote is a local repository and `plesk` is a stub.
set -u

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
template="$repo_root/docs/ops/panel_autodeploy/panel-autodeploy.sh"
temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
export VHOSTS="$temp_dir/vhosts" PLESK_LOG="$temp_dir/plesk.log"
state="$temp_dir/state"
backups="$temp_dir/backups"
main="$temp_dir/main"
script="$temp_dir/panel-autodeploy.sh"

mkdir -p "$temp_dir/bin"
# PLESK_MODE: ok | nobuild (succeeds without publishing) | wipe (leaves the site empty) | fail; PLESK_DOMAIN limits it to one site.
cat > "$temp_dir/bin/plesk" <<'STUB'
#!/usr/bin/env bash
echo "$3 $5" >> "$PLESK_LOG"
[[ "$3" == --deploy ]] || exit 0
mode="${PLESK_MODE:-ok}"
[[ -z "${PLESK_DOMAIN:-}" || "$PLESK_DOMAIN" == "$5" ]] || mode=ok
docroot="$VHOSTS/$5/httpdocs"
case "$mode" in
  ok) umask > "$PLESK_LOG.umask"; sleep 0.02; echo '<script src="main-NEW.js">' > "$docroot/index.html"; echo new > "$docroot/main-NEW.js" ;;
  nobuild) ;;
  wipe) find "$docroot" -mindepth 1 -delete ;;
  fail) exit 1 ;;
esac
STUB
chmod +x "$temp_dir/bin/plesk"
export PATH="$temp_dir/bin:$PATH"

sed -e "s#^readonly VHOSTS=.*#readonly VHOSTS=\"$VHOSTS\"#" \
  -e "s#^readonly STATE_DIR=.*#readonly STATE_DIR=\"$state\"#" \
  -e "s#^readonly BACKUP_DIR=.*#readonly BACKUP_DIR=\"$backups\"#" \
  -e "s#^readonly REPO_URL=.*#readonly REPO_URL=\"file://$main\"#" \
  -e "s#^readonly MIN_FREE_KB=.*#readonly MIN_FREE_KB=1#" \
  -e '/^((EUID == 0))/d' "$template" > "$script"
chmod +x "$script"

failures=0
fail() {
  printf 'FAIL: %s\n' "$1" >&2
  failures=$((failures + 1))
}
expect() { # expect <description> <command...>
  local description="$1"
  shift
  "$@" > /dev/null 2>&1 || fail "$description"
}
deploys() { grep -c -- '--deploy' "$PLESK_LOG"; }
deployed() { cat "$state/$1.deployed"; }
page() { cat "$VHOSTS/$1/httpdocs/index.html"; }
commit() { # commit <path>...: change the files and commit to main
  local file
  for file in "$@"; do
    mkdir -p "$main/$(dirname "$file")"
    echo "$RANDOM$RANDOM" >> "$main/$file"
  done
  git -C "$main" add -A
  git -C "$main" commit -qm change
  head="$(git -C "$main" rev-parse HEAD)"
}
run() { # run [args]: output in $out, status in $status
  status=0
  out="$("$script" "$@" 2>&1)" || status=$?
}
reset_sites() {
  local domain
  for domain in hotelerp agroerp sanjose; do
    mkdir -p "$VHOSTS/$domain.hosting3m.com/httpdocs"
    echo '<script src="main-OLD.js">' > "$VHOSTS/$domain.hosting3m.com/httpdocs/index.html"
    echo old > "$VHOSTS/$domain.hosting3m.com/httpdocs/main-OLD.js"
    touch -d '1 hour ago' "$VHOSTS/$domain.hosting3m.com/httpdocs/index.html"
  done
  : > "$PLESK_LOG"
}

hotel=hotelerp.hosting3m.com
agro=agroerp.hosting3m.com
web=sanjose.hosting3m.com
ws=hosting3m-workspace
git init -q -b main "$main"
git -C "$main" config uploadpack.allowFilter true
commit README.md "$ws/projects/hotel-erp/src/a.ts" "$ws/package.json"
reset_sites

run --apply
expect "refuses to publish before --init" test "$status" -ne 0
expect "nothing deployed before --init" test "$(deploys)" -eq 0
run --init 1234
expect "--init rejects a short commit" test "$status" -ne 0
run --init 0000000000000000000000000000000000000000
expect "--init rejects a commit that is not in main" test "$status" -ne 0
run --init "$head"
expect "--init succeeds" test "$status" -eq 0
run --apply
expect "no change: silent" test -z "$out"
expect "no change: exit 0" test "$status" -eq 0

commit "$ws/projects/hotel-erp/src/a.ts"
run
expect "show mode names the site" grep -q "$hotel: would publish" <<< "$out"
expect "show mode does not deploy" test "$(deploys)" -eq 0
expect "show mode does not record" test "$(deployed "$hotel")" != "$head"
run --apply
expect "one app changed: exit 0" test "$status" -eq 0
expect "one app changed: only that site" test "$(cat "$PLESK_LOG")" = "--fetch $hotel
--deploy $hotel"
expect "the build runs with a umask the web server can read" grep -qx 0022 "$PLESK_LOG.umask"
expect "backups are private" test "$(stat -c %a "$backups")" = 700
expect "published page" grep -q main-NEW <<< "$(page "$hotel")"
expect "the backup has the previous page" grep -q main-OLD <<< "$(tar -xOzf "$backups/$hotel"-*.tar.gz ./index.html)"
expect "all three sites are recorded" test "$(sort -u "$state"/*.deployed)" = "$head"

reset_sites
commit CLAUDE.md workflows/x.json "$ws/projects/agro-erp/README.md" "$ws/projects/agro-erp/docs/x.txt" \
  "$ws/projects/agro-erp/database/1.sql" "$ws/projects/agro-erp/src/a.spec.ts" "$ws/projects/hosting3m-site/src/a.ts"
run --apply
expect "documentation, tests, SQL, other site: no deploy" test "$(deploys)" -eq 0
expect "but the commit is recorded" test "$(deployed "$agro")" = "$head"

commit "$ws/projects/core-auth/src/a.ts"
run --apply
expect "shared library: the three sites" test "$(deploys)" -eq 3

reset_sites
commit "$ws/package.json"
PLESK_MODE=wipe PLESK_DOMAIN="$web" run --apply
expect "emptied site: non-zero exit" test "$status" -ne 0
expect "emptied site: restored" grep -q main-OLD <<< "$(page "$web")"
expect "emptied site: script restored" test -s "$VHOSTS/$web/httpdocs/main-OLD.js"
expect "the other sites are published" test "$(deployed "$hotel")$(deployed "$agro")" = "$head$head"
expect "the failed site is not recorded as published" test "$(deployed "$web")" != "$head"
: > "$PLESK_LOG"
run --apply
expect "a failed commit is not attempted again" test "$(deploys)" -eq 0
commit "$ws/package.json"
reset_sites
run --apply
expect "a new commit is attempted" test "$(deployed "$web")" = "$head"

reset_sites
commit "$ws/projects/agro-erp/src/a.ts"
PLESK_MODE=nobuild run --apply
expect "no new build: failed" test "$status" -ne 0
expect "no new build: message" grep -q "did not publish a new build" <<< "$out"
rm "$state/$agro.failed"
PLESK_MODE=fail run --apply
expect "panel error: failed" test "$status" -ne 0
expect "panel error: site intact" grep -q main-OLD <<< "$(page "$agro")"
rm "$state/$agro.failed"

rm "$VHOSTS/$agro/httpdocs/index.html"
run
expect "show mode reports an incomplete site" test "$status" -ne 0
: > "$PLESK_LOG"
run --apply
expect "incomplete site before starting: not touched" test "$(wc -l < "$PLESK_LOG")" -eq 0
reset_sites
rm "$state/$agro.failed"

echo 1111111111111111111111111111111111111111 > "$state/$agro.deployed"
run --apply
expect "unknown recorded commit: publishes" test "$(deploys)" -eq 1

commit "$ws/package.json"
exec 7> "$state/.lock"
flock 7
run --apply
expect "a second run does nothing" grep -q "Another run" <<< "$out"
exec 7>&-
run --bad
expect "unknown option: usage" test "$status" -eq 2

if ((failures)); then
  echo "$failures test(s) failed." >&2
  exit 1
fi
echo "All panel-autodeploy tests passed."
