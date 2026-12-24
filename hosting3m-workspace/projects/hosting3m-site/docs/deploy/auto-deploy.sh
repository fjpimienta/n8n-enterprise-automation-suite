#!/usr/bin/env bash
# TEMPLATE. Versioned here, installed on the server BY HAND (root-owned, not writable by the subscription user).
# See section 10 of README.md in this folder. Never run code from the artifact branch: it is only read as data.
#
# Started every few minutes by hosting3m-site-deploy.timer. When CI has published a new commit to deploy/prod it
# fetches it into its own staging directory, runs the installed deploy-site.sh (dry run first, then --apply) and, if the
# apply fails after the backup was taken, restores the site's files from that backup.
#
# Usage: auto-deploy.sh [--apply]
#   Without --apply it fetches and runs only the dry run (it writes to the staging directory, never to the docroot).
#
# It never deletes anything from the docroot and never touches /webcard or /g. Each artifact is attempted once: a
# failed one is recorded in STATE_DIR/failed and skipped until CI publishes another or the owner removes that file.
# Runs as the subscription user (the one that owns the docroot), not as root.
set -euo pipefail
umask 022
cd /

# ---- Per-server settings: edit when installing ------------------------------------------------------
# Staging checkout used only by this script. It must be the SRC_PROD of the installed deploy-site.sh, and must not be
# the hosting panel's directory.
ARTIFACT_DIR="/CHANGE/ME/auto-artifact"
# Small state files (last deployed / failed artifact). Outside the docroot, writable by the subscription user.
STATE_DIR="/CHANGE/ME/state"
# The installed, root-owned deploy-site.sh.
DEPLOY_SCRIPT="/CHANGE/ME/deploy-site.sh"
# ------------------------------------------------------------------------------------------------------

readonly DOCROOT_PROD="/var/www/vhosts/hosting3m.com/httpdocs/"
readonly REPO_URL="https://github.com/fjpimienta/n8n-enterprise-automation-suite.git"
readonly ARTIFACT_REF="refs/heads/deploy/prod"

die() {
  echo "ERROR: $*" >&2
  exit 1
}

apply=0
case "$#:${1:-}" in
  0:) ;;
  1:--apply) apply=1 ;;
  *)
    echo "Usage: ${0##*/} [--apply]" >&2
    exit 2
    ;;
esac

# ---- Settings checks --------------------------------------------------------------------------------
((EUID != 0)) || die "run as the subscription user, not as root"
for setting in "$ARTIFACT_DIR" "$STATE_DIR" "$DEPLOY_SCRIPT"; do
  [[ "$setting" == /* ]] || die "not an absolute path: $setting"
  [[ "$setting" != /CHANGE/ME/* ]] || die "an install placeholder is still set: $setting"
  case "$(realpath -m "$setting")/" in
    "$DOCROOT_PROD"*) die "path is inside the docroot: $setting" ;;
  esac
done
[[ -d "$ARTIFACT_DIR" && ! -L "$ARTIFACT_DIR" ]] || die "staging directory does not exist: $ARTIFACT_DIR"
[[ -d "$STATE_DIR" ]] || die "state directory does not exist: $STATE_DIR"
[[ -x "$DEPLOY_SCRIPT" ]] || die "deploy script is not executable: $DEPLOY_SCRIPT"
[[ ! -w "$DEPLOY_SCRIPT" ]] || die "deploy script must not be writable by this user: $DEPLOY_SCRIPT"
[[ -d "$DOCROOT_PROD" ]] || die "docroot does not exist: $DOCROOT_PROD"

exec 8> "$STATE_DIR/.auto-deploy.lock"
if ! flock -n 8; then
  echo "Another run is in progress; nothing to do."
  exit 0
fi

# Ignore user and system git configuration, never prompt, never run hooks.
export GIT_TERMINAL_PROMPT=0 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
git_staging() {
  git -c core.hooksPath=/dev/null -c core.autocrlf=false -C "$ARTIFACT_DIR" "$@"
}
read_state() {
  if [[ -f "$STATE_DIR/$1" ]]; then cat "$STATE_DIR/$1"; fi
}
write_state() {
  printf '%s\n' "$2" > "$STATE_DIR/$1.partial"
  mv "$STATE_DIR/$1.partial" "$STATE_DIR/$1"
}

# ---- Is there something new? ------------------------------------------------------------------------
remote="$(git ls-remote "$REPO_URL" "$ARTIFACT_REF" | cut -f1)" || die "cannot read $ARTIFACT_REF (retried on the next run)"
[[ "$remote" =~ ^[0-9a-f]{40}$ ]] || die "unexpected answer for $ARTIFACT_REF: '$remote'"
if ((apply)); then
  if [[ "$remote" == "$(read_state deployed)" ]]; then
    exit 0
  fi
  if [[ "$remote" == "$(read_state failed)" ]]; then
    echo "Artifact ${remote:0:12} already failed; waiting for a new one (or remove $STATE_DIR/failed to retry)."
    exit 0
  fi
fi

# ---- Fetch into staging -----------------------------------------------------------------------------
[[ -d "$ARTIFACT_DIR/.git" ]] || git_staging init -q
git_staging fetch -q --depth=1 --no-tags "$REPO_URL" "$ARTIFACT_REF" || die "fetch failed (retried on the next run)"
artifact="$(git_staging rev-parse FETCH_HEAD)"
git_staging checkout -q --force --detach "$artifact" || die "checkout failed (retried on the next run)"
# rsync copies the mode of the source directory onto the docroot itself: keep the docroot's own mode.
chmod --reference="$DOCROOT_PROD" "$ARTIFACT_DIR"

# From here on a failure belongs to this artifact: record it, so that the timer does not repeat it forever.
fail_artifact() {
  if ((apply)); then write_state failed "$artifact"; fi
  die "$* (artifact ${artifact:0:12})"
}

[[ -f "$ARTIFACT_DIR/BUILD_INFO" && -f "$ARTIFACT_DIR/SHA256SUMS" ]] || fail_artifact "BUILD_INFO or SHA256SUMS is missing"
source_commit="$(sed -n 's/^source_commit=//p' "$ARTIFACT_DIR/BUILD_INFO" | head -n 1)"
[[ "$source_commit" =~ ^[0-9a-f]{40}$ ]] || fail_artifact "BUILD_INFO has no valid source_commit"

# run_deploy [--apply]: runs the installed script, shows its output and keeps it in $output.
output=""
run_deploy() {
  local status=0
  output="$("$DEPLOY_SCRIPT" prod "$@" 2>&1)" || status=$?
  printf '%s\n' "$output"
  return "$status"
}

# ---- Dry run: verifies the artifact and that both scripts use the same staging directory -------------
echo "New artifact ${artifact:0:12} (source commit ${source_commit:0:12})."
run_deploy || fail_artifact "the dry run failed; nothing was copied"
[[ "$output" == *"commit ${source_commit:0:12},"* ]] ||
  fail_artifact "deploy-site.sh verified another commit: its SRC_PROD must be $ARTIFACT_DIR; nothing was copied"
if ((apply == 0)); then
  echo "Dry run only. Re-run with --apply to publish."
  exit 0
fi

# ---- Rollback ---------------------------------------------------------------------------------------
# Restores, from the backup taken by this run, only the files this artifact could have replaced (the ones in its
# manifest). /webcard and /g cannot be in the manifest: deploy-site.sh refuses it. Files that are new in the failed
# release stay in place; the restored pages do not reference them.
restore() {
  local backup="$1" list
  list="$(LC_ALL=C comm -12 \
    <(tar --quoting-style=literal -tzf "$backup" | LC_ALL=C sort) \
    <({ sed 's/^[0-9a-f]\{64\}  /.\//' "$ARTIFACT_DIR/SHA256SUMS"; echo ./SHA256SUMS; } | LC_ALL=C sort))"
  [[ -n "$list" ]] || return 1
  tar -C "$DOCROOT_PROD" -xpzf "$backup" --verbatim-files-from -T <(printf '%s\n' "$list") || return 1
  # Compare the restored files with the backup's own content.
  # shellcheck disable=SC2016  # expanded by the shell that tar starts for each file
  tar -xzf "$backup" --verbatim-files-from -T <(printf '%s\n' "$list") \
    --to-command='printf "%s  %s\n" "$(sha256sum | cut -c1-64)" "$TAR_FILENAME"' |
    (cd "$DOCROOT_PROD" && sha256sum --check --quiet -)
}

# ---- Apply ------------------------------------------------------------------------------------------
if run_deploy --apply && cmp -s "$ARTIFACT_DIR/BUILD_INFO" "${DOCROOT_PROD}BUILD_INFO"; then
  write_state deployed "$artifact"
  echo "Published source commit ${source_commit:0:12}."
  exit 0
fi

# A manual deploy holds the lock: not a fault of the artifact, try again on the next run.
[[ "$output" != *"another deployment is running"* ]] || die "another deployment is running (retried on the next run)"

backup="$(sed -n 's/^Backup ready: \(.*\) ([0-9]* bytes)$/\1/p' <<< "$output")"
[[ -n "$backup" ]] || fail_artifact "the deploy failed before copying; the site was not changed"
echo "The deploy failed. Restoring from $backup" >&2
if restore "$backup"; then
  fail_artifact "the deploy failed and the previous files were restored"
fi
fail_artifact "the deploy failed AND THE RESTORE FAILED: restore by hand from $backup (README.md, section 5)"
