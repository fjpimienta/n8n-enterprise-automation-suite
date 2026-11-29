# Change record: publishing the hotel ERP demo as a git artifact (phase 5)

Date: 2026-11-28. Branch: `feat/hotel-demo-publish`. Base: `d7ce3060` (#1179); `git pull` could not reach the remote at the start of the session, so the base was the last local copy of `develop`. **Update (same day, after the work was merged):** the tooling was merged in PR #1181, the workflow fix in PR #1183, and released to `main` in PRs #1182 (failed run, nothing published) and #1184 (successful run). The results are in section 9; statements below that were true when the work was written and have since changed are marked *(superseded, see section 9)*.

## 1. Goal and context

Make the dashboard `demo` build configuration (the `next` UI with synthetic data and no backend) publishable on its own subdomain with the same pattern as the `hosting3m-site` artifact: a workflow builds the static site and force-pushes an orphan commit to an artifact branch (`deploy/demo`); the owner publishes it by hand from the hosting panel (Git, manual mode). The original session prepared the artifact tooling and the documentation only; no live system was contacted (no database, n8n, gateway, API, panel or production URL). *(Superseded, see section 9: the owner has since published the demo on its own subdomain by a manual pull of `deploy/demo`.)*

## 2. What changed

Status of every item when written: **file only, not applied**. *(Superseded, see section 9: the files are merged and the demo is published.)* Local runs are listed in section 4.

### New files
- `.github/workflows/hotel-demo-artifact.yml`: on push to `main` only (path filter), two jobs: `build` (`contents: read`: tooling tests, `npm ci`, `ng build dashboard --configuration demo`, packaging, upload) and `publish` (`contents: write`: verify checksums, no source maps, no symlinks, force-push an orphan commit to `deploy/demo` only). `permissions: {}` at workflow level, actions pinned by the same SHAs as the site workflow, no pull-request/fork/manual trigger, no extra secrets. Builds only; dashboard unit tests are not run (decision of the owner: five known failing specs; `ci.yml` does not run them either).
- `hosting3m-workspace/tools/demo-artifact/package-demo.sh`: packages a copy of the build output: deletes source maps and their references, replaces `sw.js` with a kill switch, adds `robots.txt`, a robots meta tag and `.htaccess`, runs the leak check, writes `BUILD_INFO` (`config=demo`) and `SHA256SUMS`. Refuses a bad commit/ref, a non-empty output folder, symbolic links and unusual file names.
- `hosting3m-workspace/tools/demo-artifact/leak-check.sh`: fails when the artifact contains a host not on the allowlist, a webhook path, a workflow-engine name, a JWT/bearer/key shape, a hard-coded secret assignment, an IPv4 address, a non-placeholder email, or any source map / env / key file. Generic patterns; no real host is written in the repo.
- `.../leak-allowed-hosts.txt` (public documentation/licence hosts found in vendor comments, the two public CDN hosts the demo loads, the reserved demo placeholder) and `.../leak-allowed-emails.sha256` (SHA-256 of third-party author addresses found in vendor licence comments; hashes only). The generated `no-email-<timestamp>@<domain>` shape is allowed by pattern without naming the domain.
- `.../sw-kill-switch.js`: deletes every cache and unregisters itself. It has no fetch handler and never navigates, reloads or claims a client (the app registers `/sw.js` on every load, so a reload would loop).
- `.../htaccess` (installed as `.htaccess`): `Options -Indexes`, 404 for dotfiles and `.git`, noindex and security headers (including a Content-Security-Policy and `X-Frame-Options: DENY`), `Cache-Control: no-cache` for html/js/css/manifest, one day (`max-age=86400`, not immutable) for images and fonts, single-page-app fallback.
- `.../nginx.conf.snippet`: the same rules for nginx (dotfile block, `autoindex off`, same headers repeated per location, same fallback). The CSP text is identical to the `.htaccess` one (checked by the test).
- `.../robots.txt`: `Disallow: /`.
- `tests/deploy/test_deploy_demo.sh`: static checks of the rule files, the kill switch, 13 negative leak fixtures plus allowed-shape fixtures, packaging behaviour and refusals; optional run on a real build (`DEMO_BUILD_DIR`).
- `hosting3m-workspace/projects/dashboard/docs/deploy/hotel-demo-publish.md`: runbook (opens with the "nothing depends on the database or n8n" box), manual panel steps, post-publish checks that decide Apache vs nginx, rollback, embedding note, dependencies and follow-ups.

### Changed files
- `hosting3m-workspace/projects/dashboard/README.md` (Spanish): one bullet in "Modo demo" about publishing.
- `hosting3m-workspace/projects/dashboard/CHANGELOG.md` (Spanish): one "Añadido" bullet under "Sin publicar".

### Untouched on purpose
`angular.json`, the existing workflows (`ci.yml`, the site artifact workflow), dashboard application code, the classic UI, `public/sw.js`, `manifest.webmanifest`, `core-auth`, money/IVA/ISH/CFDI code, `.env*` files. DB changes: **none**. n8n workflows and MCP tools: **none**. Environment files: none changed. Frontend code: none changed.

## 3. Business rules decided

Decided by the owner (Gate 1 approval, 2026-11-28): option B (tooling plus documentation); keep both the `.htaccess` and the nginx snippet and let the post-publish checks decide; do not change `angular.json` (neutralise source maps while packaging); no manual trigger for the workflow, rollback is a rebuild from a `main` commit; the workflow builds only (no dashboard tests); the kill switch must never navigate or reload; images/fonts one day, not immutable; dotfiles blocked in both rule files; `X-Frame-Options: DENY` kept; the public CDN assets are not pinned yet.

Open questions: which web server fronts the demo subdomain *(now verified: Apache, section 9)*; whether the panel accepts a force-updated orphan branch *(now verified by the owner with release PR #1186: it does, section 9)*.

## 4. How to test (local; the demo configuration only)

Real hotel data was never involved; the demo uses the synthetic mock.

Run: `bash tests/deploy/test_deploy_demo.sh` (add `DEMO_BUILD_DIR=<build>/browser` for the real build). Result in this session: "All demo artifact tests passed" (with the real build).

Done in this session (verified):
- Real demo build packaged; leak check: passed on the packaged artifact (16 text files, no findings) and failed on the raw build output (source maps present, one extra documentation host and vendor emails before the allowlists were added) and on each negative fixture (host, websocket host, webhook path, workflow-engine name, JWT shape, bearer, private-key header, cloud key shape, secret assignment, IPv4, emails, source map, env file).
- Real headless Chromium against a local static server that applies the headers parsed from the committed `.htaccess`:
  - A visitor of the old demo (real `sw.js` registered, one cache with 4 entries) loads the new artifact: 1 main-frame navigation and 1 document request in 8 s; afterwards 0 registrations and 0 caches. Second load: again 1 navigation, 1 document request. No loop.
  - With `sw.js` answering 404 (no service worker) the app signs in and works.
  - Sign-in with the mock, deep links `/dashboard/limpieza`, `/dashboard/mantenimiento`, `/dashboard/reservas` load after a fresh navigation; an unknown child route redirects to the login (existing app behaviour).
  - Zero Content-Security-Policy violations (page listener and console) and zero script exceptions in all runs; the only console warning is a deprecation of a `meta` tag already in the app.
  - Header checks: noindex header, CSP and `DENY` on every response; `/.htaccess` and `/.git/config` give 404 in the emulation (the real Apache answers 403, section 9); a directory gives 403; images get `max-age=86400`; html/js/css/`sw.js` get `no-cache`. These were checked on the emulation of the rules, **not** on Apache or nginx *(the Apache behaviour was later verified on the published site, section 9)*.
- The demo bundle did load the two public CDN stylesheets during the browser run (the machine had network access); behaviour with the CDN unreachable: not verified.

Cases from the standard list: quotes, empty, `null`/`undefined` text, commas, leading zeros, `data:[{}]`, `error:true` with HTTP 200, numerics as strings, midnight in America/Mexico_City, ADMIN vs non-ADMIN menu, cross-tenant attempts: **not applicable** to this change (no application logic changed; the demo mock's behaviour is covered by the existing specs of the previous phases). The sign-in as ADMIN (any user name) was seen working; the editor/viewer menus were **not verified** in this session.

## 5. Rollback

- Repository: revert PRs #1181 and #1183 (and the later docs PR) on `develop` and release the revert to `main`; the artifact branch is then rebuilt by the workflow.
- Published artifact (after a future release): `deploy/demo` has no history; the runbook describes rebuilding an earlier `main` commit with `package-demo.sh`, replacing the docroot by hand, or reverting on `main`. The workflow run keeps the packaged artifact for 7 days. Not exercised when written (nothing was published then); still **not verified** as a procedure.
- No rollback file exists for the panel configuration; to undo the publication, remove the repository entry in the panel and empty the document root of the demo subdomain (owner action, not exercised).

## 6. Known gaps and risks

- *(Superseded for Apache, see section 9.)* Still **not verified:** the nginx snippet (the origin is Apache, so it was never exercised). The panel's handling of a force-updated orphan branch was later verified (section 9).
- The demo depends on third-party stylesheets loaded from public CDNs with floating versions: its appearance can change without a commit. Pinning versions with integrity hashes is pending.
- Dashboard unit tests are not in CI (five known failing specs): fix them, then add the tests to CI.
- `tests/deploy/test_deploy_demo.sh` is not called from `ci.yml` (not changed here); only the new workflow runs it. *(Superseded: see `2026-11-28_hotel-demo-ci-hardening.md`.)*
- The `demo` build still generates source maps that the packaging discards; turning them off in `angular.json` is a later, separate change.
- *(Superseded: the workflow has run on GitHub; the first run failed, the second passed, see section 9.)*
- Shell scripts were syntax-checked with `bash -n`; `shellcheck` was not run (not installed; inferred from `which`). *(Superseded: it was run later and is now part of CI; see `2026-11-28_hotel-demo-ci-hardening.md`.)*
- A security-related observation made while inspecting the build output is tracked privately.
- Follow-ups: pin the CDN assets; add dashboard tests to CI after fixing the specs; wire the new test into `ci.yml`.

## 7. Objects in the live system but not in the repo

None identified. This change touches no database object or n8n workflow; checked by reading the diff (files only). The panel/server configuration of the demo subdomain exists outside the repository (created by the owner) and is described in the runbook.

## 8. Mismatches with ARCHITECTURE.md, CLAUDE.md and schema docs

- The root `CLAUDE.md` "Despliegue" section lists two frontend deployment models; the demo is a third one (artifact branch pulled into the docroot directly by the panel, with no root-owned copy script). Not documented there (list only).
- The dashboard `ARCHITECTURE.md` and `CLAUDE.md` were read in full at the end of the session (injected context). Mismatches (list only):
  - `ARCHITECTURE.md` section 5 says both environment configurations point to the production gateway host and has no mention of the `demo` configuration, the `next` UI or the demo artifact. The `demo` configuration uses reserved placeholder endpoints (read in `environment.demo.ts`), and a separate local configuration exists in `angular.json`.
  - `ARCHITECTURE.md` routes table does not list `/dashboard/limpieza` (demo-only) and says `/dashboard/mantenimiento` is the classic monitor; in the `demo` build it is the `next` board.
  - `CLAUDE.md` "Build & Development Commands" lists only the production build and the dev server; it has no entry for the `demo` build or its packaging.
  - No schema docs apply.

## Policy check (visual MVP)

- The new UI is off in production, the mock is not in the production bundle, `sw.js`/manifest unchanged, money/IVA/ISH/CFDI untouched: production build before vs after: `diff -r` of the two output folders printed nothing; the hash of all file hashes is identical (same value both times); `sw.js` and `manifest.webmanifest` byte-identical; `git diff --name-only` lists only the dashboard `CHANGELOG.md` and `README.md` (new files are untracked). The bundle-content check of the production output for demo strings was not repeated in this phase (not verified; identical output makes it follow from the earlier phases, inferred).
- No SQL anywhere in this change. No tenant or user identity is handled by the new files.
- The demo artifact is intended to be public: its contents are synthetic by construction and guarded by the leak check, but a human review of the first published release is still advised.

## 9. Results after publication (2026-11-28; reported and checked by the owner)

PRs: #1181 (tooling), #1182 (release to `main`; its workflow run failed), #1183 (fix), #1184 (release to `main`; its workflow run passed). The subdomain and panel details are intentionally not written here (public repository).

### Verified
- **First run failed at the build step; nothing was published.** The `@env/environment` alias points to `environment.ts`, which is git-ignored, so a clean GitHub checkout had no such file. PR #1183 seeds it from the committed placeholder `environment.demo.ts` in a workflow step. The second run passed in about 45 s and created the orphan branch `deploy/demo` (one commit authored by the Actions bot with its no-reply address, 25 files).
- **Lesson:** the local verification of the original session could not catch this because the developer machine has `environment.ts`; it was reproduced afterwards in a clean git worktree without it. Build steps that depend on git-ignored files must be checked in a clean worktree.
- **Artifact as pulled from GitHub:** checksums valid; `BUILD_INFO` `source_commit` equals `main`; 0 source maps; 0 `sourceMappingURL`; no dot-directories; no webhook-shaped path, no IPv4 address, no server host. The only keyword hit in `main.js` is the application's own generated placeholder guest email (inside a template literal): harmless application code.
- **Panel (Git, remote repository, public HTTPS URL, no credentials, manual mode, no additional deploy actions, branch `deploy/demo`):** the repository path must be outside the document root, and the panel's server (deployment) path must be the subdomain's own `httpdocs`. The first deploy used the repository folder instead: the document root stayed empty and the site answered 403 with a generic page while `/index.html`, `/main.js` and `/BUILD_INFO` answered 404. The browser had auto-filled the repository's HTTP credential fields with the owner's login; for a public repository both stay empty (and that password is to be changed if it was ever applied). The repository's webhook URL is a deploy trigger and must never be pasted or shown in screenshots.
- **After the correct deploy, from outside:** the origin is Apache and the committed `.htaccess` applies: `X-Robots-Tag: noindex, nofollow, noarchive`, `X-Frame-Options: DENY`, the CSP and `Cache-Control: no-cache`; dotfile paths (`.htaccess`, `.git/config`) answer 403; a deep route answers 200 (fallback); `BUILD_INFO` matches `main`; `sw.js` is the kill switch.
- **Release cycle (owner, release PR #1186):** the release run overwrote `deploy/demo` with a new orphan commit (the hash changed) and the panel accepted it: "Pull now" fetched the new orphan commit and "Deploy now" published it. The served `BUILD_INFO` then matched `main` (the `source_commit` of the #1186 merge) and the headers and status codes stayed as expected. In this panel's manual mode the two buttons are separate and must be used in order: "Pull now" (into the panel's clone), then "Deploy now" (to the document root); a pull alone leaves the site on the old version.
- **Owner's manual check:** the demo works, a reload inside the app works, and the admin and editor users work.

### Findings (follow-ups)
- The fallback answers 200 with `index.html` for any missing path, e.g. a request for a `.map` file returns the HTML page (`text/html`), not a map. No maps exist in the artifact (verified). Follow-up: return 404 for missing paths with a file extension.
- A CDN in front of the subdomain has a "managed robots.txt" setting for the whole zone and was observed serving its own `robots.txt` while the origin was still empty. Whether it merges or replaces the artifact's `robots.txt` after the deploy is **not verified**. Anti-indexing rests on the `X-Robots-Tag` header and the meta tag, not on `robots.txt`.
- The CSP keeps `'unsafe-inline'` in `script-src` and `style-src` (needed by the current build); consider nonces later.
- **Lesson (fixtures):** a secret scanner on the pull request flagged a literal fake bearer-token string used as a negative fixture in `tests/deploy/test_deploy_demo.sh`. Fixtures that look like secrets are now assembled at run time (`printf` of two halves), so the test file no longer contains a full token-shaped string. Any new fixture of that kind must follow the same pattern.
- Still pending from before: pin the public CDN stylesheets with integrity hashes; call `test_deploy_demo.sh` from `ci.yml`; dashboard tests in CI after fixing the five failing specs.

### Not verified
Whether a deploy leaves files of a previous artifact in the document root (hashed chunk file names can change between builds): likely harmless but unchecked; suggested check: compare the document root listing with `SHA256SUMS`. The kill switch against a browser holding an OLD service worker from this origin (none existed there; only the local simulation of section 4); Safari/iOS and a real phone; screen readers; the `.htaccess` behaviour under server upgrades; whether the optional git-repository leftover folder is needed (the owner renamed it and a redeploy still worked); the nginx snippet; the CDN's `robots.txt` behaviour after the deploy.

### Mismatch added
- Root `CLAUDE.md` says that panel-Git sites deploy automatically from `main` in automatic mode and describes only two frontend deployment models; the demo is a third (public repository, manual pull of an artifact branch directly into the document root). List only; not edited here.
