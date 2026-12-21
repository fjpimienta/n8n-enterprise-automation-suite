#!/usr/bin/env bash
# Tests for hosting3m-site/docs/deploy/auto-deploy.sh (with the real deploy-site.sh and package-artifact.sh) and
# scripts/verify-live.sh. Everything runs in a temp tree: the scripts are copied with their paths rewritten, the remote
# is a local bare repository, and rsync/curl/sleep are stubs. Must not run as root (auto-deploy.sh refuses root).
set -u

if ((EUID == 0)); then
  echo "Run these tests as a regular user." >&2
  exit 2
fi

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
site_dir="$repo_root/hosting3m-workspace/projects/hosting3m-site"
auto_template="$site_dir/docs/deploy/auto-deploy.sh"
deploy_template="$site_dir/docs/deploy/deploy-site.sh"
package_script="$site_dir/scripts/package-artifact.sh"
verify_script="$site_dir/scripts/verify-live.sh"
units_dir="$site_dir/docs/deploy/systemd"

temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT
bin_dir="$temp_dir/bin"
mkdir -p "$bin_dir"
REAL_RSYNC="$(command -v rsync)"
export REAL_RSYNC
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1

# FAKE_RSYNC_BREAK=1: a real copy (not the dry run) finishes, but leaves a corrupt index.html.
cat > "$bin_dir/rsync" <<'STUB'
#!/usr/bin/env bash
"$REAL_RSYNC" "$@" || exit
if [[ "${FAKE_RSYNC_BREAK:-0}" == 1 && " $* " != *" --dry-run "* ]]; then
  echo corrupt > "${!#}index.html"
fi
STUB
printf '#!/usr/bin/env bash\nexit 0\n' > "$bin_dir/sleep"
# curl stub: LIVE_COMMIT is what the site reports; PURGE_ANSWER is the Cloudflare body; arguments and stdin are logged.
cat > "$bin_dir/curl" <<'STUB'
#!/usr/bin/env bash
echo "curl $*" >> "$CURL_LOG"
case "$*" in
  *purge_cache*) cat >> "$CURL_STDIN"; printf '%s\n' "$PURGE_ANSWER" ;;
  *BUILD_INFO*) printf 'source_commit=%s\n' "$LIVE_COMMIT" ;;
  *"-D -"*) printf 'HTTP/2 200\r\ncontent-security-policy: x\r\n%s\r\n' "${EXTRA_HEADER:-}" ;;
  *no-existe*) printf 404 ;;
  *) printf '%s' "${PAGE_STATUS:-200}" ;;
esac
STUB
chmod +x "$bin_dir"/*
export PATH="$bin_dir:$PATH"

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
refute() {
  local description="$1"
  shift
  if "$@" > /dev/null 2>&1; then fail "$description"; fi
}
content_is() { [[ "$(cat "$1")" == "$2" ]]; }
count_backups() { find "$env_root/backups" -name 'prod-*.tar.gz' 2> /dev/null | wc -l; }

out="$temp_dir/out"
status=0
# Backups are named by the second: a second apply needs a new one (the real sleep, not the stub).
next_second() { command -p sleep 1.1; }
run() {
  "$@" > "$out" 2>&1
  status=$?
}
exits() { [[ "$status" -eq "$1" ]]; }

commit_a="$(printf 'a%.0s' {1..40})"
commit_b="$(printf 'b%.0s' {1..40})"

# publish <commit> <index content> [extra file]: packages an artifact and force-pushes it as an orphan commit, like CI.
publish() {
  local work
  work="$(mktemp -d "$env_root/ci.XXXX")"
  mkdir "$work/dist"
  printf '%s\n' "$2" > "$work/dist/index.html"
  [[ -z "${3:-}" ]] || printf 'extra\n' > "$work/dist/$3"
  bash "$package_script" "$work/dist" "$work/artifact" "${CONFIGURATION:-production}" "$1" main > /dev/null
  [[ -z "${TAMPER:-}" ]] || echo tampered >> "$work/artifact/index.html"
  git -C "$work/artifact" init -q -b artifact
  git -C "$work/artifact" add .
  git -C "$work/artifact" -c user.name=ci -c user.email=ci@example.invalid commit -q -m "artifact for $1"
  git -C "$work/artifact" push -q --force "$env_root/remote.git" HEAD:refs/heads/deploy/prod
}

make_env() {
  env_root="$temp_dir/$1"
  docroot="$env_root/httpdocs/"
  mkdir -p "$docroot/webcard" "$docroot/g" "$env_root/auto" "$env_root/state"
  echo old > "$docroot/index.html"
  echo legacy > "$docroot/legacy.html"
  echo card > "$docroot/webcard/keep.txt"
  echo g > "$docroot/g/keep.txt"
  chmod 750 "$docroot"
  git init -q --bare "$env_root/remote.git"
  sed -e "s#/var/www/vhosts/hosting3m.com/httpdocs/#$docroot#" \
    -e "s#^SRC_PROD=.*#SRC_PROD=\"$env_root/auto\"#" \
    -e "s#^BACKUP_ROOT=.*#BACKUP_ROOT=\"$env_root/backups\"#" "$deploy_template" > "$env_root/deploy-site.sh"
  sed -e "s#/var/www/vhosts/hosting3m.com/httpdocs/#$docroot#" \
    -e "s#^ARTIFACT_DIR=.*#ARTIFACT_DIR=\"$env_root/auto\"#" \
    -e "s#^STATE_DIR=.*#STATE_DIR=\"$env_root/state\"#" \
    -e "s#^DEPLOY_SCRIPT=.*#DEPLOY_SCRIPT=\"$env_root/deploy-site.sh\"#" \
    -e "s#^readonly REPO_URL=.*#readonly REPO_URL=\"$env_root/remote.git\"#" "$auto_template" > "$env_root/auto-deploy.sh"
  chmod 555 "$env_root/deploy-site.sh" "$env_root/auto-deploy.sh"
  auto="$env_root/auto-deploy.sh"
}

# ---- Template ----------------------------------------------------------------------------------------
refute "template never deletes" grep -E -- '^[^#]*(--delete|rm -|git clean)' "$auto_template"
expect "template keeps the docroot allowlist" grep -Fq 'readonly DOCROOT_PROD="/var/www/vhosts/hosting3m.com/httpdocs/"' "$auto_template"
run "$auto_template" --apply
expect "untouched template refuses to run" exits 1
expect "untouched template names the placeholder" grep -q placeholder "$out"
run "$auto_template" --delete
expect "unknown flag" exits 2
expect "the service runs as the subscription user" grep -Fxq 'User=<SUBSCRIPTION_USER>' "$units_dir/hosting3m-site-deploy.service"

# ---- Dry run, publish, no-op, next release -----------------------------------------------------------
make_env release
publish "$commit_a" new-a only-in-a.js
run "$auto"
expect "dry run succeeds" exits 0
expect "dry run leaves the docroot alone" content_is "${docroot}index.html" old
refute "dry run records nothing" test -e "$env_root/state/deployed"

run "$auto" --apply
expect "apply succeeds" exits 0
expect "apply publishes" content_is "${docroot}index.html" new-a
expect "apply keeps /webcard" content_is "${docroot}webcard/keep.txt" card
expect "apply keeps /g" content_is "${docroot}g/keep.txt" g
expect "apply keeps other files" test -f "${docroot}legacy.html"
refute "apply copies no git metadata" test -e "${docroot}.git"
expect "the docroot keeps its mode" test "$(stat -c %a "$docroot")" = 750
expect "one backup" test "$(count_backups)" -eq 1

echo manual-rollback > "${docroot}index.html"
run "$auto" --apply
expect "same artifact: no-op" exits 0
expect "same artifact: silent" test ! -s "$out"
expect "a manual rollback is not undone" content_is "${docroot}index.html" manual-rollback

publish "$commit_b" new-b
next_second
run "$auto" --apply
expect "next release (force-pushed orphan, a file fewer)" exits 0
expect "next release is live" content_is "${docroot}index.html" new-b
expect "files of older releases stay" test -f "${docroot}only-in-a.js"

# ---- Failed copy: restore, do not repeat, recover with the next release ------------------------------
make_env broken
publish "$commit_a" new-a
run "$auto" --apply
echo card-edited > "${docroot}webcard/keep.txt"
publish "$commit_b" new-b new-file.js
next_second
FAKE_RSYNC_BREAK=1 run "$auto" --apply
expect "broken copy fails" exits 1
expect "broken copy says it restored" grep -q "previous files were restored" "$out"
expect "previous index.html is back" content_is "${docroot}index.html" new-a
expect "previous BUILD_INFO is back" grep -q "$commit_a" "${docroot}BUILD_INFO"
expect "restore leaves /webcard alone" content_is "${docroot}webcard/keep.txt" card-edited
run "$auto" --apply
expect "a failed artifact is not repeated" exits 0
expect "a failed artifact makes no more backups" test "$(count_backups)" -eq 2
rm "$env_root/state/failed"
next_second
run "$auto" --apply
expect "removing the failed marker retries" content_is "${docroot}index.html" new-b

# ---- Bad artifacts never reach the docroot -----------------------------------------------------------
make_env tampered
TAMPER=1 publish "$commit_a" new-a
run "$auto" --apply
expect "tampered artifact fails" exits 1
expect "tampered artifact copies nothing" content_is "${docroot}index.html" old
expect "tampered artifact makes no backup" test "$(count_backups)" -eq 0

make_env wrongconfig
CONFIGURATION=beta publish "$commit_a" new-a
run "$auto" --apply
expect "beta artifact fails" exits 1
expect "beta artifact copies nothing" content_is "${docroot}index.html" old

# ---- deploy-site.sh still pointing at another staging directory --------------------------------------
make_env mismatch
publish "$commit_a" stale
git clone -q -b deploy/prod "$env_root/remote.git" "$env_root/panel"
publish "$commit_b" new-b
chmod 755 "$env_root/deploy-site.sh"
sed -i "s#^SRC_PROD=.*#SRC_PROD=\"$env_root/panel\"#" "$env_root/deploy-site.sh"
chmod 555 "$env_root/deploy-site.sh"
run "$auto" --apply
expect "mismatched staging fails" exits 1
expect "mismatched staging copies nothing" content_is "${docroot}index.html" old

# ---- Transient problems are retried ------------------------------------------------------------------
make_env transient
run "$auto" --apply
expect "missing branch fails" exits 1
publish "$commit_a" new-a
mkdir -p "$env_root/backups"
exec 7> "$env_root/backups/.deploy.lock"
flock -n 7
run "$auto" --apply
expect "a manual deploy in progress fails this run" exits 1
refute "a manual deploy in progress is not recorded as a failure" test -e "$env_root/state/failed"
exec 7>&-
run "$auto" --apply
expect "the next run publishes" content_is "${docroot}index.html" new-a

chmod 755 "$env_root/deploy-site.sh"
run "$auto" --apply
expect "a deploy script writable by the user is refused" exits 1

# ---- verify-live.sh ----------------------------------------------------------------------------------
export CURL_LOG="$temp_dir/curl.log" CURL_STDIN="$temp_dir/curl.stdin"
export CLOUDFLARE_ZONE_ID=zone CLOUDFLARE_PURGE_TOKEN=token-value WAIT_ATTEMPTS=2
export LIVE_COMMIT="$commit_a" PURGE_ANSWER='{"success":true}'
run "$verify_script" "$commit_a"
expect "live release verified" exits 0
expect "purges only the site hostnames" grep -Fq '{"hosts":["hosting3m.com","www.hosting3m.com"]}' "$CURL_LOG"
refute "the token is not a command argument" grep -q token-value "$CURL_LOG"
expect "the token is sent" grep -q token-value "$CURL_STDIN"
refute "the token is not printed" grep -q token-value "$out"

: > "$CURL_LOG"
run "$verify_script" "$commit_b"
expect "a commit that never arrives fails" exits 1
refute "no purge before the commit is live" grep -q purge_cache "$CURL_LOG"
PURGE_ANSWER='{"success":false}' run "$verify_script" "$commit_a"
expect "a refused purge fails" exits 1
PAGE_STATUS=500 run "$verify_script" "$commit_a"
expect "a broken page fails" exits 1
EXTRA_HEADER='x-robots-tag: noindex' run "$verify_script" "$commit_a"
expect "noindex fails" exits 1
CLOUDFLARE_PURGE_TOKEN='' run "$verify_script" "$commit_a"
expect "missing token" exits 2

if ((failures > 0)); then
  echo "$failures test(s) failed." >&2
  exit 1
fi
echo "All auto-deploy tests passed."
