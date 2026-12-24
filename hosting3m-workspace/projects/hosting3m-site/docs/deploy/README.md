# Git-based deploy of hosting3m-site (CI-built artifact branches)

Replaces the manual `rsync` release of `docs/phase-4/cutover-runbook.md` (sections 1 and 2). That runbook stays valid for everything else
(Cloudflare, headers, redirects, SEO, smoke tests); its rsync steps are superseded by this flow, which has been used for production releases (see section 8).

Status: **in use for production** (reported by owner, see section 8). There is **no beta environment**: the beta subdomain, docroot and panel repository were deleted by the owner on 2026-11-27
(reported by owner); section 9 says what to create to bring one back.
**Automatic deploy:** section 10 replaces the manual steps of 3.1 (2 to 5) once it is installed; until then the manual flow applies.
This file only documents the procedure: it does not run anything against the VPS, Plesk or Cloudflare. Placeholders: `<SUBSCRIPTION_USER>`,
`<ARTIFACT_DIR_PROD>`, `<SERVER_BIN>`. Never paste a token in a chat or a file.

Related: `deploy-site.sh` (server script template, this folder), `scripts/package-artifact.sh`, `.github/workflows/hosting3m-site-artifact.yml`,
`docs/phase-4/cutover-runbook.md`, `docs/changes/2026-11-27_hosting3m-site-rebuild-and-launch.md`.

---

## 1. How it works

```mermaid
flowchart LR
  M["push to main"] --> CI
  subgraph CI["GitHub Actions (hosting3m-site-artifact.yml)"]
    T["tests + both guards"] --> B["production build"] --> P["SHA256SUMS + BUILD_INFO"]
  end
  P --> X["branch deploy/prod (orphan, force-pushed by CI)"]
  X -->|"owner pulls in the hosting panel (manual mode)"| S["staging directory outside any docroot"]
  S -->|"owner runs the root-owned script: dry run, then --apply"| R["verify checksums, verified backup, rsync (no --delete), checksum check, rollback command"]
  R --> D["production docroot"]
```

- **CI**```

- **CI** (`.github/workflows/hosting3m-site-artifact.yml`) runs only on `push` to `main` (never on `pull_request` or forks), and only when site files,
  the workspace dependency files or the workflow itself change. A `build` job with read-only permissions runs `npm ci`, the unit tests, the guard tests and the official
  build (`scripts/build.mjs`, which runs the TODO guard and the legal-markers guard); a separate `publish` job (the only one with `contents: write`) verifies the
  artifact and force-pushes it.
- **The artifact branch** is an orphan, single-commit branch updated only by CI. It never carries source. Its root holds the built files, `SHA256SUMS` (sha256 of every
  other file) and `BUILD_INFO` (`source_commit`, `source_ref`, `config`, `built_at_utc`, `plans_snapshot_sha256`). No secrets.
- **Configuration:** `main` -> `deploy/prod` (production configuration; a pending `TODO_` token or legal review marker fails the build, so nothing is published).
- **Plans catalog in CI:** CI does **not** fetch the live catalog (`PLANS_SKIP_FETCH=1`); it builds from the committed `plans-snapshot.json` and fails if the build would change it.
  Refreshing the snapshot stays a reviewed commit (cutover runbook section 6). Reason: the artifact is reproducible from a commit, a catalog outage cannot change a release,
  and prices are never published unreviewed. The consequence is that the snapshot must be refreshed and merged **before** the release that should carry new prices.
- **The panel** (Plesk Git, remote repository, **manual** mode) pulls the artifact branch into a staging directory outside both docroots. The owner then runs a
  root-owned script installed on the server (never code from the repo) as the subscription user. A panel post-deploy action is optional; today there is none (section 8).
- **The script** (`deploy-site.sh prod [--apply]`) verifies the pulled artifact against `SHA256SUMS` before touching anything, refuses any docroot other than the
  allowlisted production one, is a dry run unless `--apply` is given, takes a tar backup first, copies with `rsync -a` **without `--delete`** (excluding `/webcard` and `/g`, and
  never copying `.git`), re-checks the docroot against the manifest and prints the rollback command. It never deletes old backups.

---

## 2. One-time server setup (by hand, once)

Hard rules: copy before changing; never `--delete`; never touch `/webcard` or `/g`.

### 2.1 Install the script root-owned **[servidor]**
1. Copy `docs/deploy/deploy-site.sh` from the commit you trust to a temporary file and edit only `SRC_PROD` and `BACKUP_ROOT` at the top:
   `SRC_PROD` = the panel checkout directory for `deploy/prod` (section 2.2). Leave the `readonly DOCROOT_PROD` line as it is
   (`/var/www/vhosts/hosting3m.com/httpdocs/`; confirm it in Plesk > Hosting Settings > Document root).
2. Set `BACKUP_ROOT` to an **absolute path** (a folder the subscription user can write, outside the docroot, for example `/var/www/vhosts/hosting3m.com/deploy-backups/hosting3m-site`);
   it deliberately does not default to `$HOME`. `--apply` refuses while it still holds the `/CHANGE/ME/` placeholder or is not absolute; a dry run does not need it.
3. Install it owned by root, not writable by the subscription user, outside any docroot and outside the user's home:
   ```sh
   sudo install -o root -g root -m 0755 ./deploy-site.edited.sh <SERVER_BIN>/hosting3m-deploy-site
   ls -l <SERVER_BIN>/hosting3m-deploy-site        # owner root, mode -rwxr-xr-x
   sha256sum <SERVER_BIN>/hosting3m-deploy-site    # write the hash down next to the repo commit it came from
   ```
4. Check that the subscription user cannot change it (expect "Permission denied"): `sudo -u <SUBSCRIPTION_USER> sh -c 'echo x >> <SERVER_BIN>/hosting3m-deploy-site'`.
5. Tools the script needs: `bash`, `rsync`, `tar`, `sha256sum`, `flock`, `realpath` (GNU coreutils and util-linux).
6. Updating the script later is the same procedure (a reviewed commit, edit the two variables, install, record the hash). The repo copy is a template, never the live file.

### 2.2 Configure the panel's Git repository **[laptop]** (Plesk)
Plesk > Websites & Domains > the production domain > **Git** > add a **remote repository**:
- Repository URL: the public HTTPS URL of this repository (no key is needed; do not store credentials).
- Branch: `deploy/prod`.
- **Deployment mode: Manual** (do not use automatic).
- **Deployment path: a staging directory outside any docroot** (this is the `<ARTIFACT_DIR_PROD>` that goes into `SRC_PROD`). A staging folder under `httpdocs` would be published or read
  as part of the site. Use a folder under the subscription's git-work area (for example `/var/www/vhosts/hosting3m.com/git-work/hosting3m-site-prod`; confirm the real location in the panel),
  never under `httpdocs`. If the panel deployed straight into the docroot it would bypass every check in the script, and the script refuses a staging directory that is
  inside, equal to, or a parent of the docroot.
- **Additional deploy actions** (post-deploy): none is needed. The owner runs `<SERVER_BIN>/hosting3m-deploy-site prod` (dry run) and then `... prod --apply` by hand (section 3).
  If a one-line action is added later, it must only call that root-owned script as a dry run; the real copy stays a deliberate `--apply`.
- To verify on the first pull (not verifiable from the repo, panel versions differ): that the panel accepts the force-updated orphan branch (a non-fast-forward update) and leaves
  the staging directory equal to the branch. If it refuses, or leaves stale files from an earlier artifact, the script stops with "files in the pulled artifact differ from SHA256SUMS":
  the staging directory is only a disposable copy, so empty it (or re-create the panel repository) and pull again. Do not work around it inside the docroot.

### 2.3 Confirm the panel deploys nothing by itself
After saving, make sure the repository shows mode **Manual** and no webhook or "auto-deploy" option is on. Nothing in this flow needs a webhook.

---

## 3. Release steps

### 3.0 From `develop` to `main` (branch rulesets in force since 2026-12-18)

The repository has two active rulesets, "Protect develop" and "Protect main" (checked with `gh api .../rulesets` on 2026-12-18):
both block deletion and force pushes, require a pull request and require five checks (Shell checks, v5 CRUD tests, CFDI service tests,
core-auth tests, Workspace build). Only `main` requires the branch to be up to date before merging. `docs/ci/BRANCH_PROTECTION.md` has the details.

Consequences for a release:
- Nobody pushes to `develop` or `main` directly, so "Update branch" on the release PR fails when `develop` is behind `main`
  (it would be a direct push to `develop`). That happens after every release, because the release merge commit exists only on `main`.
- Fix: open a **sync PR `main` → `develop`** first, wait for its checks, merge it with a merge commit, and only then open the release PR.

Commands (owner, from any clone with `gh` signed in; replace `N` with the number `gh` prints):

```sh
REPO=fjpimienta/n8n-enterprise-automation-suite
# 1. Sync (only if develop is behind main; GitHub shows "This branch is out-of-date" on the release PR)
gh pr create -R $REPO --base develop --head main --title "chore: sync main into develop" --body "Sync after the last release."
sleep 60                                   # let the new checks start; right after creation gh sees the old, green checks of main
gh pr checks N -R $REPO --watch --required
gh pr merge N -R $REPO --merge
# 2. Release
gh pr create -R $REPO --base main --head develop --title "release(hosting3m-site): <what>" --body "<what changes on the site>"
sleep 60
gh pr checks N -R $REPO --watch --required
gh pr merge N -R $REPO --merge
```

- Do not chain the release onto the sync before the sync is merged. A merge refused with "required status checks are queued" means the
  checks had not started: wait and repeat. A single `401` on `gh pr merge` is transient: repeat it (or `gh auth login`).
- Before merging the release, look at what else it carries: `git diff --stat origin/main origin/develop -- . ':!hosting3m-workspace/projects/hosting3m-site'`.
  A merge to `main` also deploys `hotel-website`, `agro-erp` and `hotel-erp` (panel in automatic mode, section 7), and changes that depend on the
  database or n8n must not reach `main` before their runbook (root `CLAUDE.md`, "Despliegue").
- **Rule (approved by the owner, 2026-12-18):** release the whole of `develop` by default. Use a branch cut from `main` plus
  cherry-picks (as PR #1168) only when that diff shows work of another app that is not ready for production. This replaces the older rule
  "site-only releases always use cherry-picks while agro-erp work is unreleased" (formerly in the root `CLAUDE.md`); on 2026-12-18 `main` and `develop`
  had the same content after release #1388, which included agro-erp work.

### 3.1 From `main` to production

> Manual flow only (with the section 10 timer installed, the timer runs steps 2 to 5): the panel's "Deploy now" only updates the staging directory.
> Nothing reaches the site until step 4 runs: on 2026-12-21 the site kept serving the previous release after the panel deploy until the script ran
> with `--apply`. Check `https://hosting3m.com/BUILD_INFO` after step 4.
> The installed script's file name and location on the server are in the owner's private notes, not in this public repo.

1. **Merge to `main`.** CI builds the production artifact and publishes `deploy/prod`. Open the run in GitHub Actions: all steps green (the build and the site tests run there); the log prints
   `BUILD_INFO`. A failed legal or `TODO_` guard fails the run and `deploy/prod` stays on the previous release. If the release must carry new prices, the refreshed plans snapshot has to be
   merged before. `git ls-remote origin deploy/prod` shows the new commit.
2. **Pull [laptop or servidor]:** Plesk > the production domain > Git > **Pull updates**, or with the panel CLI: `plesk ext git --fetch -domain <DOMAIN> -name <PANEL_REPO>`
   **and then** `plesk ext git --deploy -domain <DOMAIN> -name <PANEL_REPO>`. A deploy without a fresh fetch copies the previous artifact into the staging directory
   (seen 2026-12-16): always fetch first.
3. **Dry run [servidor]**, inside a maintenance window within support hours (cutover runbook gate 8), as the subscription user: `cd /tmp && sudo -u <SUBSCRIPTION_USER> <SERVER_BIN>/hosting3m-deploy-site prod` (from root, start in a directory that user can read: from `/root`, `find` prints "Failed to restore initial working directory", which is harmless). It verifies the
   artifact against `SHA256SUMS` and lists what would change. Check that the commit it reports (from `BUILD_INFO`) is the new one and not the previous release; if it is the same, the fetch did not happen: go back to step 2. Read the list: only site files; any line for `webcard/` or `g/` means something is wrong: stop.
4. **Apply [servidor]:** `cd /tmp && sudo -u <SUBSCRIPTION_USER> <SERVER_BIN>/hosting3m-deploy-site prod --apply`. It takes a verified backup first, copies, checks the docroot against the manifest and prints the rollback command
   and the list of backups. Note the backup path.
5. **Verify** (section 4), purge the CDN for the changed unhashed URLs (Cloudflare dashboard, Caching > Purge; the free plan has no API token here), and keep the 48-hour watch list of cutover runbook section 9.

The Cloudflare/nginx directives, redirects, CORS, Turnstile hostnames and Search Console steps are not part of this flow: they stay in the cutover runbook.

---

## 4. Verification

**Hashes.** The script already checks the artifact against `SHA256SUMS` before copying and checks the docroot against it afterwards (including `index.html`). To compare from outside:
```sh
# [laptop] what the artifact says
git ls-remote origin deploy/prod                      # the artifact branch commit
# [servidor] what the docroot holds (BUILD_INFO is copied with the site)
cat /var/www/vhosts/hosting3m.com/httpdocs/BUILD_INFO  # source_commit and built_at_utc must be the release you intended
cd /var/www/vhosts/hosting3m.com/httpdocs && sha256sum -c --quiet <ARTIFACT_DIR_PROD>/SHA256SUMS && echo "docroot matches the manifest"
```
`BUILD_INFO` and `SHA256SUMS` are served with the site (so the live commit can be read from `https://hosting3m.com/BUILD_INFO`); they contain only the commit, the date and file hashes.
Hashes of `index.html` fetched over the CDN can differ if Cloudflare rewrites content: keep Auto Minify and Rocket Loader off (cutover runbook 3.2).

**Smoke tests.** Cutover runbook sections 3.4, 4.3, 4.4, 7 and 8 (pages, redirects, sitemap, consent, form, headers). At minimum after every release: `/`, `/portfolio`,
`/fjpimienta`, the four legal URLs, `/no-existe` (404), `/webcard/` unchanged, `x-robots-tag` absent on production, and `curl -sI https://hosting3m.com/ | grep -i content-security`.

**Targeted CDN purge.** Purge by URL, not everything: `/`, `/favicon.ico`, `/favicon-32.png`, `/favicon-48.png`, `/apple-touch-icon.png`, `/sitemap.xml`, `/robots.txt`,
`/BUILD_INFO`, `/SHA256SUMS`, `/images/og-image.jpg` and the page URLs. Hashed `chunk-*.js`, `main-*.js` and `styles-*.css` change name with their content and need no purge.
If a font or image under `/fonts` or `/images` changed, purge it too (stable names, see cutover runbook 3.6). Keep the API token in an environment variable, never in a file or a chat.

---

## 5. Rollback

Every rollback restores from a backup; none deletes anything.

1. Use the command the script printed after `--apply` (it prints it again on any failure):
   ```sh
   tar -tzf <BACKUP_ROOT>/prod-<STAMP>.tar.gz | head                                  # read it first
   tar -C /var/www/vhosts/hosting3m.com/httpdocs -xzf <BACKUP_ROOT>/prod-<STAMP>.tar.gz
   ```
   **Then check `BUILD_INFO` and `SHA256SUMS` in the docroot:** if the backup came from before this flow existed (the first
   release) it holds neither, so the extract leaves the files of the rolled-back release in place and `/BUILD_INFO` would keep reporting the wrong commit. In that case delete just
   those two files by hand (`rm <DOCROOT>/BUILD_INFO <DOCROOT>/SHA256SUMS`, nothing else); if the backup does contain them, the extract has already restored them. Extracting writes the old versions over the new ones; files that did not exist before the release (new hashed chunks) stay in place and are
   harmless because the restored `index.html` does not reference them. Removing them is a separate, deliberate step with its own backup.
2. Purge the CDN for the unhashed URLs of section 4 and repeat the first smoke checks.
3. If the problem is in the release itself, fix forward in `develop`, or revert the PR and let CI publish the previous content to the artifact branch (a new orphan commit; the artifact branch has no history to go back to).
4. nginx directives and Cloudflare settings are rolled back as in cutover runbook sections 2.4 and 8.2.

Backups are never deleted by the script. List them with `ls -lh <BACKUP_ROOT>`; remove old ones by hand, keeping at least the last few releases.

---

## 6. What NOT to do

- Do not let the panel deploy into a docroot, and do not turn on the panel's automatic mode or a webhook for this site: the only automatic path is the server timer of section 10.
- Do not write to `deploy/prod` by hand, and never put source, secrets or the `.env` of anything on it. CI force-pushes it; any manual commit is lost on the next run.
- Do not edit the installed script in place or make it writable by the subscription user; do not call anything from the pulled directory in the post-deploy action.
- Do not add `--delete` to the `rsync`, and do not touch `/webcard` or `/g`.
- In a manual release, do not skip the dry run before the first `--apply`, and do not apply without the printed backup path written down.
- Do not deploy an artifact that was not built with the production configuration: the script refuses it (`BUILD_INFO` `config` must be `production`), but check anyway.
- Do not run a production build by hand to "fix" the artifact; fix the cause in `develop` and let CI publish.
- Do not pull an artifact whose CI run was red, and do not pull while another deployment is running (the script holds a lock and refuses).
- Do not paste tokens, webhook IDs, API URLs with secrets, internal IPs or server paths with secrets into the repo, the PR or a chat.

---

## 7. The other sites that use the panel's Git today (reference, not changed by this work)

Three sites are deployed through the same panel feature but with a different model. This is how they work today, as reported by the owner (only the traits listed here were reported; the rest is marked as inferred); **the deploy actions live only in
the panel UI** (no copy in the repo), so the descriptions below are summaries of the steps, not the action text, and per-site details should be re-read from the panel before relying on them.

| Site (panel) | Project in the repo | Branch and mode | What the post-deploy action does (summary) |
|---|---|---|---|
| `sanjose` | `hotel-website` | `main`, manual since 2026-12-23 | Runs on the VPS: removes the contents of the document root without a backup, then builds the Angular app there (`npm install`) and puts the build output in the document root. |
| `agroerp` | `agro-erp` (confirmed on 2026-12-18) | `main`, manual since 2026-12-23 | Runs on the VPS: builds the Angular app there (`npm install`) and publishes the result to the site's document root (exact publish step: read it in the panel). |
| `hotelerp.hosting3m.com` | `hotel-erp`, formerly `dashboard` | `main`, manual | Production site of the Hotel ERP since 2026-12 (reported by owner, 2026-12-11). It replaces `admin.sanjose`, removed on 2026-12-19. |

**Automatic mode does not publish by itself:** the GitHub repository has no webhooks and the panel does not poll GitHub (read by the owner on 2026-12-23). A server timer replaces it, with the panel in manual mode:
[`docs/ops/panel_autodeploy/README.md`](../../../../../docs/ops/panel_autodeploy/README.md) (running since 2026-12-23).

Common traits: the **build runs on the VPS** and the three actions are separate (and `hosting3m-site`
is not part of that, because its `main` is only built by CI and deployed by hand through this runbook). The environment files these builds need are not in the repo and are not described here.

Backlog (documented, **not changed here**):
- The hotel action deletes the document-root contents before copying and takes no backup: a failure after the delete can leave the public site empty.
- Builds run on the VPS with `npm install` (not `npm ci`): not reproducible, uses VPS CPU/RAM, and depends on the registry at deploy time.
- ~~`admin.pistahielo` still auto-deploys~~: the owner removed the `admin.pistahielo`, `admin.sanjose`, `hoteldemo` and `rglass` subdomains on 2026-12-19, after backing up their files outside the repository.
- The actions are not versioned: record them in a runbook (with placeholders instead of environment values) or move them to server-side scripts like this one.

---

## 8. Production setup as deployed

Everything in this section about the server and the hosting panel is **reported by owner, not verifiable in repo**.

- **Hosting-panel git repository for this site**, in manual mode and with no post-deploy action, tracking `deploy/prod` (production host). A second repository tracked `deploy/beta` on the beta host until the
  beta environment was removed on 2026-11-27. The repository deploys into a staging directory outside any docroot. The server script then copies from the staging directory to the docroot: dry run by default, `--apply` to execute, a verified
  backup first, checksum verification after, and the rollback command printed at the end. Because the panel actions are empty, the owner runs the script by hand after each pull.
- **The other suite sites work differently:** they track `main` in automatic mode and build on the server, so merging to `main` triggers their deploys. This site does not: a merge to `main`
  only makes CI publish `deploy/prod`; nothing reaches the production docroot until the owner pulls it and runs the script (section 7 lists those sites).
- **Panel CLI notes:**
  - The `create` command ignores the active-branch option. Set the branch with `update`, then fetch and deploy.
  - The UI "Deploy now" button can hang; the CLI deploy is reliable.
  - Never paste or commit the panel's webhook URL: it triggers a deploy and must be treated as a credential.
- **First deploy:** the panel pulled the force-updated orphan branches without problems in all three deployments (two on beta before it was removed, one on production).
- **Rollback:** proven on beta before it was removed; **not exercised on production**.
- **CDN:** the CDN rewrites HTML in transit (email obfuscation), so the hash of a page fetched from the public host differs from the hash of the file in the docroot. Compare hashes
  against the origin (the manifest or the file in the docroot), not against the public response. Disabling that CDN option is optional.

---

## 9. Recreating a beta environment

There is none today (removed 2026-11-27, reported by owner). To bring one back, create all of these; nothing in the repo does it for you:
1. **A subdomain** with its own docroot (outside the production docroot) and the web-server settings that keep it out of search results.
2. **A panel git repository** for that subdomain in manual mode, tracking a deploy branch (for example `deploy/beta`), deploying into a staging directory outside any docroot.
3. **A CI job** in `.github/workflows/hosting3m-site-artifact.yml`: a trigger on the branch that should feed it, a build with the beta configuration, and a publish step to that deploy branch
   (the publish step currently accepts only `deploy/prod`).
4. **A script target** in `deploy-site.sh`: a second allowlisted docroot, its own `SRC_*` variable, a `BUILD_INFO` configuration check for it, and the matching tests; install the new script root-owned
   on the server (section 2.1). The server copy is separate from the repo template, so it must be updated by hand.

---

## 10. Automatic deploy (server timer)

Chosen by the owner on 2026-12-21. Status: **installed and running since 2026-12-21** (owner output).

### 10.1 How it works

1. A merge to `main` that touches the site makes CI publish `deploy/prod`, as before. **That merge is now the last human control**: there is no manual dry run and no maintenance window.
2. Every 3 minutes `hosting3m-site-deploy.timer` starts `auto-deploy.sh --apply` as the subscription user. If the artifact branch did not change, it ends without output.
3. If it changed, the script fetches it into its **own** staging directory, runs the installed `deploy-site.sh` as a dry run and then with `--apply` (same checksums, `BUILD_INFO` check, backup,
   `rsync` without `--delete`, `/webcard` and `/g` excluded).
4. If the copy or its verification fails, it restores from the backup of that same run **only the files listed in the artifact's manifest**, and checks them. The failed artifact is recorded and not
   attempted again. Network errors, or a manual deploy in progress, are retried on the next run.
5. The CI job `verify-live` waits up to 20 minutes for `https://hosting3m.com/BUILD_INFO` to show the commit, purges the CDN for `hosting3m.com` and `www.hosting3m.com` only (n8n is not affected) and runs smoke checks.
   A red job is the alert. It does not roll back: if the files are right but a page is wrong, the owner decides (10.6).

Nothing listens for incoming calls: no webhook, no SSH key in GitHub, no panel action. The hosting panel's Git repository is no longer part of the release.

**Accepted consequence:** whoever can push to `deploy/prod` can publish. The checksums prove that the artifact is complete, not who made it. Keep write access to the repository minimal.

**Disk:** every release adds a backup and nothing removes them. Check `df -h` and the backup folder from time to time (section 5).

### 10.2 GitHub and Cloudflare settings **[laptop]**

1. Cloudflare dashboard > My Profile > API Tokens > Create Token > custom token: permission **Zone / Cache Purge / Purge**, zone resources **only `hosting3m.com`**.
2. Store both values; each command asks for the value, so it stays out of the shell history. Never paste them in a chat or a file.
   ```sh
   REPO=fjpimienta/n8n-enterprise-automation-suite
   gh secret set CLOUDFLARE_PURGE_TOKEN -R $REPO
   gh secret set CLOUDFLARE_ZONE_ID -R $REPO
   ```
3. Do **not** set the variable `SITE_AUTODEPLOY` yet: it turns on `verify-live`, which fails while the timer is not installed.

### 10.3 Install on the server **[servidor]**

Precondition: the release that contains these files is on `main` and was deployed by hand (section 3.1). All blocks run in the same root shell.

**a. Values.** Fill in the placeholders. `ART` and `STATE` are new directories, outside the docroot; `ART` must not be the panel's directory.
```sh
SUB=<SUBSCRIPTION_USER>
BIN=<SERVER_BIN>                       # folder of the installed deploy-site.sh
INSTALLED=$BIN/deploy-site.sh          # its real file name on this server
BACKUPS=<BACKUP_ROOT>                  # same value as in the installed script
ART=<ARTIFACT_DIR_AUTO>
STATE=<STATE_DIR>
COMMIT=<MAIN_COMMIT>                   # full 40-character commit of main that contains these files
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
command -v git rsync flock tar curl    # five paths expected
grep -E '^(SRC_PROD|BACKUP_ROOT)=' "$INSTALLED"
```

**b. Backup** of the installed script, and new directories (nothing existing is changed):
```sh
cp -a "$INSTALLED" "$INSTALLED.pre-auto-$STAMP"
install -d -o "$SUB" -g "$(id -gn "$SUB")" -m 0750 "$ART" "$STATE"
```

**c. Prepare the files** in a temporary folder and read them before installing:
```sh
W=$(mktemp -d); cd "$W"
RAW=https://raw.githubusercontent.com/fjpimienta/n8n-enterprise-automation-suite/$COMMIT/hosting3m-workspace/projects/hosting3m-site/docs/deploy
curl -fsSO "$RAW/auto-deploy.sh"
curl -fsSO "$RAW/systemd/hosting3m-site-deploy.service"
curl -fsSO "$RAW/systemd/hosting3m-site-deploy.timer"
sed -i -e "s#^ARTIFACT_DIR=.*#ARTIFACT_DIR=\"$ART\"#" -e "s#^STATE_DIR=.*#STATE_DIR=\"$STATE\"#" \
       -e "s#^DEPLOY_SCRIPT=.*#DEPLOY_SCRIPT=\"$INSTALLED\"#" auto-deploy.sh
sed -i -e "s#<SUBSCRIPTION_USER>#$SUB#" -e "s#<SERVER_BIN>#$BIN#" -e "s#<BACKUP_ROOT>#$BACKUPS#" \
       -e "s#<ARTIFACT_DIR_AUTO>#$ART#" -e "s#<STATE_DIR>#$STATE#" hosting3m-site-deploy.service
sed "s#^SRC_PROD=.*#SRC_PROD=\"$ART\"#" "$INSTALLED" > deploy-site.new.sh
diff "$INSTALLED" deploy-site.new.sh                    # exactly one changed line: SRC_PROD
bash -n auto-deploy.sh && bash -n deploy-site.new.sh && echo "syntax OK"
grep -E '^(ARTIFACT_DIR|STATE_DIR|DEPLOY_SCRIPT)=' auto-deploy.sh; cat hosting3m-site-deploy.service
```

**d. Install** (the timer is not started yet):
```sh
install -o root -g root -m 0755 deploy-site.new.sh "$INSTALLED"
install -o root -g root -m 0755 auto-deploy.sh "$BIN/auto-deploy.sh"
install -o root -g root -m 0644 hosting3m-site-deploy.service hosting3m-site-deploy.timer /etc/systemd/system/
systemctl daemon-reload
sha256sum "$INSTALLED" "$BIN/auto-deploy.sh"            # write the hashes down next to the commit
```

**e. Dry run.** It fetches the artifact and lists what would change; the docroot is not written. Since the current release is already live, lines that start with
`.f..t` or `.d` (only dates or modes) are normal; there must be no line that starts with `>f` (new content):
```sh
cd /tmp && sudo -u "$SUB" "$BIN/auto-deploy.sh"
```
Stop if it prints `ERROR` or any line for `webcard/` or `g/`.

**f. First real run**, through systemd, to test the same restrictions that the timer will use. It publishes the current release again, with its own backup:
```sh
systemctl start hosting3m-site-deploy.service; systemctl status hosting3m-site-deploy.service --no-pager
journalctl -u hosting3m-site-deploy.service -n 40 --no-pager    # ends with "Published source commit ..."
stat -c '%A %U:%G %n' /var/www/vhosts/hosting3m.com/httpdocs    # same mode and owner as before
```
Check the site (section 4), then turn on the timer:
```sh
systemctl enable --now hosting3m-site-deploy.timer
systemctl list-timers hosting3m-site-deploy.timer --no-pager
```

**g. Turn on the CI check [laptop]:** `gh variable set SITE_AUTODEPLOY -R fjpimienta/n8n-enterprise-automation-suite --body true`

### 10.4 First automatic release

Use a small change. After merging to `main`, follow the "hosting3m-site artifact" run: `build`, `publish` and `verify-live` must be green. If `verify-live` reports `no answer`, read
`https://hosting3m.com/BUILD_INFO` in a browser: if it shows the commit, the CDN is blocking GitHub's runners (not tested before installing) and the release itself is fine.

### 10.5 Pause, resume, retry **[servidor]**

```sh
systemctl disable --now hosting3m-site-deploy.timer     # pause (also survives a reboot)
systemctl enable --now hosting3m-site-deploy.timer      # resume
journalctl -u hosting3m-site-deploy.service --since '2 hours ago' --no-pager
rm "$STATE/failed"                                      # retry an artifact that failed, after fixing the cause
```
While paused, set `SITE_AUTODEPLOY` to `false` so that `verify-live` does not fail. To release by hand with the timer paused: `cd /tmp && sudo -u "$SUB" "$BIN/auto-deploy.sh"` (dry run), then with `--apply`.

### 10.6 Rollback

- **A bad release:** restore from its backup as in section 5, as the subscription user, and purge the CDN. The timer does not undo it, because it acts only when CI publishes another artifact.
  Any later site merge to `main` publishes again, so revert the bad change in `develop` first, or pause the timer.
- **Back to the manual flow:** pause the timer, set `SITE_AUTODEPLOY` to `false` and restore the previous script, which reads the panel's directory again:
  `install -o root -g root -m 0755 "$INSTALLED.pre-auto-<STAMP>" "$INSTALLED"`. From there section 3.1 applies unchanged. The new files can stay; nothing starts them.
