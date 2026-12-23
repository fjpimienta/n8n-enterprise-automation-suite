#!/usr/bin/env bash
# Publishes hotel-erp, agro-erp and hotel-website when `main` changes. Versioned here, installed on the server by hand
# (root-owned); see README.md in this folder. Started every few minutes by hosting3m-panel-deploy.timer.
#
# For each app whose files changed since the last published commit: backup of the document root, `plesk ext git --fetch`
# and `--deploy` (the build action lives in the hosting panel), and a check of the result. If the published site is left
# incomplete, the backup is extracted over it. A failed commit is not attempted again until `main` changes.
#
# Usage: panel-autodeploy.sh                  show what would be published; changes nothing on the sites
#        panel-autodeploy.sh --apply          publish
#        panel-autodeploy.sh --init <commit>  record <commit> as the one already published on the three sites
set -euo pipefail
# The panel's build may inherit this umask, and the web server must be able to read what it publishes.
umask 022
cd /

readonly VHOSTS="/var/www/vhosts/hosting3m.com"
readonly STATE_DIR="/var/lib/hosting3m-panel-deploy"
readonly BACKUP_DIR="/root/backups/panel-deploy"
readonly REPO_URL="https://github.com/fjpimienta/n8n-enterprise-automation-suite.git"
readonly MIN_FREE_KB=2097152
# <domain> <repository name in the panel> <project in the workspace>
readonly SITES=(
  "hotelerp.hosting3m.com n8n-enterprise-automation-suite hotel-erp"
  "agroerp.hosting3m.com agroerp.git agro-erp"
  "sanjose.hosting3m.com hotel-website hotel-website"
)
readonly WORKSPACE="hosting3m-workspace"
readonly APPS=(hotel-erp agro-erp hotel-website hosting3m-site pista-hielo)

die() {
  echo "ERROR: $*" >&2
  exit 1
}

mode="show"
init_commit=""
case "$#:${1:-}" in
  0:) ;;
  1:--apply) mode="apply" ;;
  2:--init)
    mode="init"
    init_commit="$2"
    [[ "$init_commit" =~ ^[0-9a-f]{40}$ ]] || die "--init needs the full 40-character commit"
    ;;
  *)
    echo "Usage: ${0##*/} [--apply | --init <commit>]" >&2
    exit 2
    ;;
esac

((EUID == 0)) || die "run as root (the panel command line needs it)"
mkdir -p "$STATE_DIR" "$BACKUP_DIR"
chmod 0700 "$STATE_DIR" "$BACKUP_DIR"
exec 8> "$STATE_DIR/.lock"
if ! flock -n 8; then
  echo "Another run is in progress; nothing to do."
  exit 0
fi

# Ignore user and system git configuration and never prompt.
export GIT_TERMINAL_PROMPT=0 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
main_repo() {
  git --git-dir="$STATE_DIR/history.git" "$@"
}
read_state() {
  if [[ -f "$STATE_DIR/$1" ]]; then cat "$STATE_DIR/$1"; fi
}
write_state() {
  printf '%s\n' "$2" > "$STATE_DIR/$1.partial"
  mv "$STATE_DIR/$1.partial" "$STATE_DIR/$1"
}

remote="$(git ls-remote "$REPO_URL" refs/heads/main | cut -f1)" || die "cannot read main (retried on the next run)"
[[ "$remote" =~ ^[0-9a-f]{40}$ ]] || die "unexpected answer for main: '$remote'"

# Only commits and trees are needed to list changed files, so file contents are not downloaded.
update_history() {
  [[ -d "$STATE_DIR/history.git" ]] || git init -q --bare "$STATE_DIR/history.git"
  main_repo fetch -q --no-tags --filter=blob:none "$REPO_URL" +refs/heads/main:refs/heads/main ||
    die "cannot fetch main (retried on the next run)"
}

if [[ "$mode" == "init" ]]; then
  update_history
  main_repo merge-base --is-ancestor "$init_commit" refs/heads/main 2> /dev/null || die "$init_commit is not in main"
  for site in "${SITES[@]}"; do
    write_state "${site%% *}.deployed" "$init_commit"
  done
  echo "Recorded ${init_commit:0:12} as published on ${#SITES[@]} sites."
  exit 0
fi

# affects <project> <from> <to>: true if a file that can change the build of <project> differs. Everything in the
# workspace counts (shared libraries, package and build files) except the other applications, documentation and tests.
affects() {
  local project="$1" excludes=() app changed
  for app in "${APPS[@]}"; do
    [[ "$app" == "$project" ]] || excludes+=(":(exclude)$WORKSPACE/projects/$app")
  done
  excludes+=(
    ":(exclude,glob)$WORKSPACE/**/*.md" ":(exclude,glob)$WORKSPACE/**/*.spec.ts"
    ":(exclude,glob)$WORKSPACE/projects/*/docs/**" ":(exclude,glob)$WORKSPACE/projects/*/database/**"
    ":(exclude)$WORKSPACE/tools"
  )
  # If the comparison is not possible (rewritten history), publish: an extra build is better than a missed one.
  changed="$(main_repo diff --no-renames --name-only "$2" "$3" -- "$WORKSPACE" "${excludes[@]}")" || return 0
  [[ -n "$changed" ]]
}

# The page exists and the main script it loads is there.
site_complete() {
  local docroot="$1" script
  [[ -s "$docroot/index.html" ]] || return 1
  script="$(grep -oE 'main-[A-Za-z0-9_-]+\.js' "$docroot/index.html" | head -n 1)" || return 1
  [[ -n "$script" && -s "$docroot/$script" ]]
}

# publish <domain> <repository>: 0 = published, 1 = failed (the site keeps, or gets back, its previous files).
publish() {
  local domain="$1" repository="$2" docroot="$VHOSTS/$1/httpdocs" backup marker free ok=1
  site_complete "$docroot" || { echo "$domain: the current site is not complete; publish it by hand" >&2; return 1; }
  free="$(df -Pk "$BACKUP_DIR" | awk 'NR == 2 { print $4 }')"
  ((free >= MIN_FREE_KB)) || { echo "$domain: less than 2 GB free for the backup" >&2; return 1; }

  backup="$BACKUP_DIR/$domain-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
  if ! tar -czf "$backup" -C "$docroot" . || ! tar -tzf "$backup" > /dev/null; then
    echo "$domain: the backup failed; the site was not changed" >&2
    return 1
  fi
  echo "$domain: backup $backup"

  marker="$(mktemp)"
  plesk ext git --fetch -domain "$domain" -name "$repository" < /dev/null 8>&- &&
    plesk ext git --deploy -domain "$domain" -name "$repository" < /dev/null 8>&- || ok=0
  if ! site_complete "$docroot"; then
    echo "$domain: the site is incomplete after the deploy; restoring the backup" >&2
    tar -xpzf "$backup" -C "$docroot"
    site_complete "$docroot" || echo "$domain: THE RESTORE FAILED: restore by hand from $backup" >&2
    ok=0
  elif ((ok)) && [[ ! "$docroot/index.html" -nt "$marker" ]]; then
    echo "$domain: the panel finished but did not publish a new build" >&2
    ok=0
  fi
  rm -f "$marker"
  ((ok))
}

failures=0
history_ready=0
for site in "${SITES[@]}"; do
  read -r domain repository project <<< "$site"
  deployed="$(read_state "$domain.deployed")"
  [[ -n "$deployed" ]] || die "$domain has no recorded commit: run --init first"
  [[ "$deployed" != "$remote" ]] || continue
  if [[ "$mode" == "apply" && "$(read_state "$domain.failed")" == "$remote" ]]; then
    continue
  fi
  if ((!history_ready)); then
    update_history
    history_ready=1
  fi
  if ! affects "$project" "$deployed" "$remote"; then
    echo "$domain: no changes for $project in ${remote:0:12}"
    if [[ "$mode" == "apply" ]]; then write_state "$domain.deployed" "$remote"; fi
  elif [[ "$mode" == "show" ]]; then
    echo "$domain: would publish ${remote:0:12} (now ${deployed:0:12})"
    if ! site_complete "$VHOSTS/$domain/httpdocs"; then
      echo "$domain: the current site is not complete; --apply would refuse to publish it" >&2
      failures=1
    fi
  elif publish "$domain" "$repository"; then
    write_state "$domain.deployed" "$remote"
    echo "$domain: published ${remote:0:12}"
  else
    write_state "$domain.failed" "$remote"
    echo "$domain: ${remote:0:12} FAILED; not attempted again until main changes" >&2
    failures=1
  fi
done
exit "$failures"
