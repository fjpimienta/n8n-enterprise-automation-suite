# Change record: publishing the hotel ERP demo as a git artifact (phase 5)

Date: 2026-11-28. Branch: `feat/hotel-demo-publish` (local; not committed, not pushed, no PR). Base: `d7ce3060` (#1179). `git pull` could not reach the remote at the start of the session, so the base is the last local copy of `develop` (not verified against the remote).

## 1. Goal and context

Make the dashboard `demo` build configuration (the `next` UI with synthetic data and no backend) publishable on its own subdomain with the same pattern as the `hosting3m-site` artifact: a workflow builds the static site and force-pushes an orphan commit to an artifact branch (`deploy/demo`); the owner publishes it by hand from the hosting panel (Git, manual mode). This session prepared the artifact tooling and the documentation only. Nothing was published, deployed or configured; no live system was contacted (no database, n8n, gateway, API, panel or production URL).

## 2. What changed

Status of every item: **file only, not applied** (nothing was published or configured). Local runs are listed in section 4.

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

Open questions: which web server fronts the demo subdomain (not verified; decided by the post-publish checks); whether the panel accepts a force-updated orphan branch (not verified).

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
  - Header checks: noindex header, CSP and `DENY` on every response; `/.htaccess` and `/.git/config` give 404; a directory gives 403; images get `max-age=86400`; html/js/css/`sw.js` get `no-cache`. These were checked on the emulation of the rules, **not** on Apache or nginx (not verified).
- The demo bundle did load the two public CDN stylesheets during the browser run (the machine had network access); behaviour with the CDN unreachable: not verified.

Cases from the standard list: quotes, empty, `null`/`undefined` text, commas, leading zeros, `data:[{}]`, `error:true` with HTTP 200, numerics as strings, midnight in America/Mexico_City, ADMIN vs non-ADMIN menu, cross-tenant attempts: **not applicable** to this change (no application logic changed; the demo mock's behaviour is covered by the existing specs of the previous phases). The sign-in as ADMIN (any user name) was seen working; the editor/viewer menus were **not verified** in this session.

## 5. Rollback

- Repository: delete the new files and revert the two doc edits (nothing is committed; `git restore` and removing the new paths).
- Published artifact (after a future release): `deploy/demo` has no history; the runbook describes rebuilding an earlier `main` commit with `package-demo.sh`, replacing the docroot by hand, or reverting on `main`. The workflow run keeps the packaged artifact for 7 days. Not exercised (nothing was published).
- No rollback file exists for the panel configuration (it does not exist yet).

## 6. Known gaps and risks

- Apache `.htaccess` syntax and module availability, the nginx snippet and the panel behaviour (non-fast-forward update, `.git` folder inside the docroot) are **not verified**.
- The demo depends on third-party stylesheets loaded from public CDNs with floating versions: its appearance can change without a commit. Pinning versions with integrity hashes is pending.
- Dashboard unit tests are not in CI (five known failing specs): fix them, then add the tests to CI.
- `tests/deploy/test_deploy_demo.sh` is not called from `ci.yml` (not changed here); only the new workflow runs it.
- The `demo` build still generates source maps that the packaging discards; turning them off in `angular.json` is a later, separate change.
- The workflow has not run on GitHub (not verified; YAML parsed locally only, actions copied from the existing workflow).
- Shell scripts were syntax-checked with `bash -n`; `shellcheck` was not run (not installed; inferred from `which`).
- A security-related observation made while inspecting the build output is tracked privately.
- Follow-ups: pin the CDN assets; add dashboard tests to CI after fixing the specs; wire the new test into `ci.yml`.

## 7. Objects in the live system but not in the repo

None identified. This change touches no database object or n8n workflow; checked by reading the diff (files only). Panel/server configuration for the subdomain does not exist yet and is only described in the runbook.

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
