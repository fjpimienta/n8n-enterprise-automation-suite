# Publishing the hotel ERP demo (git artifact for the hosting panel)

> **Nothing in this change depends on the database or n8n.** No migration, no workflow, no gateway change, no environment variable. The demo is a static site with synthetic data and no backend. Placeholders used below: `<DEMO_HOST>` (the demo subdomain), `<DEMO_DOCROOT>` (its document root in the panel).

Status: **published** (2026-11-28, reported and checked by the owner; the subdomain is not named here). The workflow, packaging scripts and rule files are in the repository (PRs #1181 and #1183), the first successful run came with release PR #1184, and the demo is served from the panel by a manual pull of `deploy/demo`. Every claim below is marked *verified* (read, run or observed) or *not verified*.

## 1. How it works

```
push to main (paths: dashboard, shared libs, tools/demo-artifact, workspace manifests; markdown files and the dashboard docs/ and database/ folders are excluded so that a docs-only release does not re-run it: intended behaviour, not verified until a push to main)
  -> .github/workflows/hotel-demo-artifact.yml
       build job (contents: read):   tooling tests -> npm ci -> ng build hotel-erp --configuration demo -> package-demo.sh -> upload
       publish job (contents: write): verify SHA256SUMS -> orphan commit -> force-push to branch deploy/demo
  -> the owner pulls deploy/demo by hand in the hosting panel (Git, manual mode) into <DEMO_DOCROOT>
```

- Same trigger model as the `hosting3m-site` artifact workflow: only pushes to `main`, never pull requests, forks or a manual trigger; only the default token; actions pinned by SHA. The only branch it can write is `deploy/demo` (allowlist in the publish step).
- The `demo` build configuration swaps in the demo environment file and the `next` UI seam: every request is answered by a mock interceptor. *Verified* (read `angular.json`, `environment.demo.ts`, `ui-variant.next.ts`; ran the build and a browser session, section 5).
- **Brand of the demo (product "Hotel ERP", fictional hotel "Hotel Aurora", city "Ciudad Demo").** One source, `projects/hotel-erp/src/app/brand/brand.demo.ts`, read through `BRAND` by the menus, login pages, titles, chat widget and PDF headers; the production build reads `brand.ts` instead. The payment instructions of the reservation PDF are read from the `paymentInstructions` key of the environment file (see `environment.md`); the demo environment file carries the neutral line. The same `fileReplacements` mechanism swaps the closing line of the PDF library (`pdf-closing-message.ts`). The demo also has its own `index.html` (`src/index.demo.html`) and its own assets folder, `projects/hotel-erp/public-demo/` (manifest, favicon, icons and the SVG logo and wordmark); the production `public/` folder is copied without its images and manifest. To change the name or the colors of the demo, edit those files only. *Verified* (demo and production builds compared; the production build keeps its identity).
- `tools/demo-artifact/package-demo.sh` works on a **copy** of the build output: the production build and the dashboard sources are not modified.

What the packaging does and why:

| Step | Reason |
|---|---|
| Deletes every `*.map` and the `sourceMappingURL` comments | The `demo` configuration emits source maps (about 5 MB) that embed the sources. `angular.json` is not changed on purpose. |
| Replaces `sw.js` with a kill switch | The real `sw.js` caches `.js/.css/.png/.woff2` cache-first, and the demo files are not hashed (`outputHashing: none`): visitors would keep a stale demo forever. The kill switch only deletes caches and unregisters itself; it never navigates or reloads a page (the app registers `/sw.js` on every load, so a reload would loop). |
| Adds `robots.txt`, a robots meta tag, `.htaccess` | noindex, security headers, single-page-app fallback |
| Runs `leak-check.sh` | Fails the job if the artifact holds a host that is not on the allowlist, a webhook path, an n8n name, a JWT/bearer/key, an IPv4 address, a non-placeholder email or any source map / env file; **an identity term of the real hotel** (`leak-denied-terms.txt`, matched case-insensitively in every text file, including SVG, and in every file and folder name); or an identifier by **shape only**: a tax-id-like word, an 18-digit number, a 10 to 16 digit number that stands alone in text (vendor constants are listed in `leak-allowed-numbers.txt`), or a bank label followed by a long number. A shape finding prints the file, the line and the length, never the value. |
| Writes `BUILD_INFO` and `SHA256SUMS` | Same format as the site artifact (`config=demo`) |

Files: `hosting3m-workspace/tools/demo-artifact/` (`package-demo.sh`, `leak-check.sh`, `leak-allowed-hosts.txt`, `leak-allowed-emails.sha256`, `leak-denied-terms.txt`, `leak-allowed-numbers.txt`, `sw-kill-switch.js`, `htaccess`, `nginx.conf.snippet`, `robots.txt`), test `tests/deploy/test_deploy_demo.sh`.

## 2. One-time setup by the owner (panel, by hand)

1. Create the subdomain `<DEMO_HOST>` with its **own document root** `<DEMO_DOCROOT>` (the app uses `<base href="/">` and absolute asset paths; it cannot live in a sub-folder).
2. In the panel: **Git > Add remote repository**. Repository URL: the **public HTTPS URL** of this repository. **No credentials are needed.**
   - **Leave the HTTP username and password fields of the repository settings EMPTY.** Browsers may auto-fill them with the panel login; do not apply that. If the panel login was ever saved there, change that password.
3. Branch: `deploy/demo`. **Deployment mode: Manual.** **Additional deployment actions: none.**
4. Two different paths (this is the step that went wrong the first time):
   - **Repository path** (where the panel keeps its clone): **outside** the document root.
   - **Server path / deployment path** (where the files are published): **`<DEMO_DOCROOT>`**, the subdomain's own `httpdocs`. Do **not** leave the repository folder here: the site would stay empty (see Troubleshooting).
5. Confirm that no automatic-deploy option is enabled. The repository's **webhook URL is a deploy trigger**: never paste it into a chat, a ticket or a file, and never share a screenshot that shows it.
6. Do **not** reuse the production site's repository entry or docroot.

Because the panel writes straight into the docroot (no root-owned copy script as for the site), the checkout may leave git metadata next to the site: the rule files deny dotfiles and `.git`, and section 4 checks it. *Verified* (owner, release PR #1186): the panel accepts a force-updated (non-fast-forward) orphan branch: "Pull now" fetched the new commit and "Deploy now" published it. If a future panel version refuses it or leaves stale files, empty the folder, re-create the repository entry and pull again. *Not verified:* whether the optional git-repository leftover folder is needed (the owner renamed it and a redeploy still worked).

## 3. Release

1. Merge to `main`. Open the workflow run: both jobs green; the log prints `BUILD_INFO`. `git ls-remote origin deploy/demo` shows the new commit.
2. Panel, Git, the demo repository: click **Pull now** (brings the new commit into the panel's clone), then **Deploy now** (copies the files to `<DEMO_DOCROOT>`). In manual mode these are two separate buttons and both are needed, in this order.
3. Compare `/BUILD_INFO` with `main`, then run the checks of section 4.

If the leak check fails, the run stops before upload and `deploy/demo` keeps the previous release.

## 4. Checks after publishing (these also decide Apache or nginx)

The web server in front of `<DEMO_HOST>` is **not verified** (Apache behind nginx, or nginx only). Run these from a laptop (no credentials needed):

```sh
curl -sI https://<DEMO_HOST>/                         # 200; x-robots-tag, content-security-policy, x-frame-options: DENY, cache-control: no-cache
curl -sI https://<DEMO_HOST>/dashboard/reservas       # 200 (single-page-app fallback, not 404)
curl -sI https://<DEMO_HOST>/main.js.map              # today: 200 with content-type text/html (the fallback page), never a map (known follow-up: should be 404)
curl -sI https://<DEMO_HOST>/.git/config              # 403 (404 is also fine; never 200)
curl -sI https://<DEMO_HOST>/.htaccess                # 403 (404 is also fine; never 200)
curl -sI https://<DEMO_HOST>/assets/                  # 403 or 404, never a listing
curl -sI https://<DEMO_HOST>/assets/images/icon-192x192.png | grep -i cache-control   # public, max-age=86400
curl -s  https://<DEMO_HOST>/BUILD_INFO               # source_commit and config=demo of the release you meant
curl -s  https://<DEMO_HOST>/robots.txt               # the artifact ships Disallow: /, but a CDN in front may serve its own robots.txt: do not rely on this file (see section 8)
```

- **Everything above is as expected:** Apache reads the `.htaccess`; done. *Verified* on the published demo (section 5): the origin is Apache and the committed `.htaccess` applies.
- **The deep link returns 404, or the headers are missing, or `/.htaccess` is served:** the `.htaccess` is not being applied (nginx only, or `AllowOverride` is off). Paste `nginx.conf.snippet` into the subdomain's *Additional nginx directives* in the panel and repeat the checks. Do not use both at once with conflicting headers.
- In a browser: the login page loads, sign in with any user and password (the mock accepts anything; user `editor`/`viewer` change the role), `/dashboard/limpieza` and `/dashboard/mantenimiento` load after a hard reload, the console shows no Content-Security-Policy violation, and DevTools > Application shows no service worker and no cache for the origin.
- To compare the docroot with the manifest (server shell): `cd <DEMO_DOCROOT> && sha256sum -c --quiet SHA256SUMS` (the panel's `.git` folder is not listed; it is expected to exist).

## 5. What was verified (locally and on the published demo, 2026-11-28)

*Verified* with a local static server that applies the headers parsed from the committed `.htaccess` and a headless Chromium:
- A visitor with the old demo (real `sw.js` registered, cache `hotel-pwa-v2` with 4 entries) loads the new artifact: **1 main-frame navigation and 1 document request** over 8 s, no loop; afterwards 0 registrations and 0 caches. A second load: again 1 navigation, 1 document request.
- With `sw.js` answering 404 (no service worker at all) the app signs in and works.
- No Content-Security-Policy violation and no exception in the console in any run.
- The leak check passes on the packaged real demo build and fails on the raw build output (which still has the source maps) and on each negative fixture of the test.

*Not verified locally* (superseded for Apache by the published checks below): Apache syntax and modules, the nginx snippet (never exercised: the origin turned out to be Apache), behaviour behind a CDN.

### Verified on the published demo (2026-11-28)

**CI.** The first workflow run on `main` (release PR #1182) **failed at the build step** and published nothing: the `@env/environment` alias points to `environment.ts`, which is git-ignored (the hosting deploy generates it), so a clean checkout had no such file. PR #1183 seeds it from the committed placeholder `environment.demo.ts` (the demo build replaces it with that same file anyway). The second run (release PR #1184) passed in about 45 s and created the orphan branch `deploy/demo` (one commit authored by the Actions bot with its no-reply address, 25 files). *Lesson:* the local verification could not catch this because the developer's machine has `environment.ts`; the failure was reproduced afterwards in a clean git worktree without it. Any future build step that depends on a git-ignored file must be checked in a clean worktree.

**Artifact as pulled from GitHub (verified):** checksums valid; `BUILD_INFO` `source_commit` equals `main`; 0 source maps; 0 `sourceMappingURL`; no dot-directories; no webhook-shaped path, no IPv4 address, no server host. The only keyword hit in `main.js` is the application's own generated placeholder guest email (`no-email-<timestamp>@<company domain>`, inside a template literal): harmless application code.

**Published site, from outside (verified):** the origin is Apache and the committed `.htaccess` applies: `X-Robots-Tag: noindex, nofollow, noarchive`, `X-Frame-Options: DENY`, the CSP and `Cache-Control: no-cache` are present; `/.htaccess` and `/.git/config` answer 403; a deep route answers 200 (single-page-app fallback); `/BUILD_INFO` matches `main`; `sw.js` is the kill switch. The owner reports (manual check) that the demo works, a reload inside the app works, and the admin and editor users work.

**Release cycle (verified, owner, release PR #1186):** the release run overwrote `deploy/demo` with a new orphan commit (the hash changed); the panel accepted it ("Pull now" fetched it, "Deploy now" published it); the served `BUILD_INFO` matched `main` and the headers and status codes stayed as expected.

**Findings:**
- The fallback answers 200 with `index.html` for **any** missing path: `/main.js.map` returns the HTML page (`text/html`), not a map. No maps exist in the artifact (verified). Follow-up: make missing paths that have a file extension answer 404.
- A CDN with a "managed robots.txt" setting for the whole zone sits in front of the subdomain. It was observed serving its own `robots.txt` while the origin was still empty. Whether it merges with or replaces the artifact's `robots.txt` after the deploy is **not verified**. Anti-indexing therefore rests on the `X-Robots-Tag` header and the meta tag, not on `robots.txt`.
- The CSP keeps `'unsafe-inline'` in `script-src` and `style-src` (needed by the current build); consider nonces later.

**Not verified:** whether a deploy leaves files of a previous artifact in the document root (hashed chunk file names can change between builds): likely harmless but unchecked; suggested check: compare the document root listing with `SHA256SUMS`; the kill switch against a browser holding an OLD service worker from this origin (none existed there; only the local simulation of section 5 above); Safari/iOS and a real phone; screen readers; the `.htaccess` behaviour under server upgrades; whether the optional git-repository leftover folder is needed.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| After the first deploy the site answers 403 with a generic page, and `/index.html`, `/main.js` and `/BUILD_INFO` answer 404; `<DEMO_DOCROOT>` is empty | The panel's **server path (deployment path)** was left at the repository folder, so the files went there instead of the document root | Set the server path to `<DEMO_DOCROOT>` and pull again (section 2, step 4). Keep the repository path outside the docroot. |
| The release workflow fails at the build step with a missing module for the environment alias | `environment.ts` is git-ignored and absent in a clean checkout | Already handled by the workflow step that seeds it from the committed placeholder. For any new build step that needs a git-ignored file, reproduce the run in a clean git worktree before merging. |
| A release run is green but the site still shows the old version | Pull and/or deploy not done (two separate buttons in manual mode) | Click **Pull now**, then **Deploy now**, then compare `/BUILD_INFO` with `main`. |
| A secret scanner flags a pull request that touches `tests/deploy/test_deploy_demo.sh` | A negative fixture contained a literal token-shaped string | Fixtures that look like secrets are assembled at run time (`printf` of two halves). Any new fixture of that kind must follow the same pattern. |
| Credentials fields of the repository settings are filled in | The browser auto-filled the panel login | Empty both fields (a public repository needs none); if they were ever applied, change that password. |

## 6. Rollback

`deploy/demo` is rewritten on every publish: it has **no history**. To go back to an earlier release:
1. Find the `main` commit of the release you want (`BUILD_INFO` of the live site shows `source_commit`).
2. Rebuild that commit locally: `git switch --detach <commit>`, `cd hosting3m-workspace && npm ci && npx ng build hotel-erp --configuration demo`, then `bash tools/demo-artifact/package-demo.sh dist/hotel-erp/browser <empty-folder> <commit> rollback`.
3. Replace the contents of `<DEMO_DOCROOT>` with that folder by hand (the panel is only a puller), then run the checks of section 4.
4. Or revert the change on `main` with a normal pull request; the workflow publishes the result.

The workflow run of each release also keeps the packaged artifact as a build artifact for 7 days (download it from the run page).

## 7. Embedding the demo (X-Frame-Options)

The demo sends `X-Frame-Options: DENY` and `frame-ancestors 'none'`: no page can embed it. To embed it from a page you control, change both in the rule file in use: `.htaccess` (`X-Frame-Options "SAMEORIGIN"` or remove it, and in the CSP replace `frame-ancestors 'none'` with `frame-ancestors <ALLOWED_ORIGIN>`) or the nginx snippet (same two edits, in every `location`). It is a reviewed commit, not a server-side edit.

## 8. Dependencies and follow-ups

- **The demo depends on three third-party stylesheets loaded from public CDNs with floating versions** (`@tabler/core@latest`, `font-awesome 6.0.0`, `@tabler/icons-webfont@latest`, from `index.html`). The demo is a sales asset that can change appearance, or break, without any commit here. Pinning exact versions with integrity hashes (or serving them from the artifact) is **pending** and not done in this change. The CSP allows exactly these two CDN hosts and nothing else.
- **Anti-indexing does not rest on `robots.txt`**: a CDN in front of the subdomain may serve its own; the header and the meta tag are the controls (verified present). Whether the artifact's `robots.txt` survives is not verified.
- **Single-page-app fallback too wide:** any missing path answers 200 with the HTML page, including missing `.js`/`.map` files. Follow-up: return 404 for missing paths that have a file extension.
- **CSP:** `'unsafe-inline'` remains in `script-src` and `style-src`; consider nonces later.
- Dashboard unit tests in CI: not run by `ci.yml` nor by the new workflow, because five specs already fail. Fix them, then add the tests to CI.
- `tests/deploy/test_deploy_demo.sh` is run by the "Shell checks" job of `ci.yml` (it needs no build: about 2 s), and shellcheck covers it plus `package-demo.sh` and `leak-check.sh` (verified locally, shellcheck 0.11.0, exit 0; the CI run itself is not verified until the PR runs). The demo workflow also runs the test before the build.
- **Trigger filter (not verified until a push to `main`):** the workflow's `paths` list uses negation patterns so that documentation does not trigger it (see `docs/changes/2026-11-28_hotel-demo-ci-hardening.md`). If a documentation-only release ever re-runs the workflow, or a source change does not, fix the filter.
- The demo build emits source maps that the packaging discards; setting `sourceMap` off for `demo` in `angular.json` would save build time (not changed here on purpose).
- The existing bundle contains the string `no-email-<timestamp>@<corporate domain>` (a generated placeholder). The leak check allows that shape without naming the domain.
