# Publishing the hotel ERP demo (git artifact for the hosting panel)

> **Nothing in this change depends on the database or n8n.** No migration, no workflow, no gateway change, no environment variable. The demo is a static site with synthetic data and no backend. Placeholders used below: `<DEMO_HOST>` (the demo subdomain), `<DEMO_DOCROOT>` (its document root in the panel).

Status: **file only, not applied.** The workflow, packaging scripts and rule files are in the repository. Nothing has been published, no panel was configured and no web server was touched. Every claim below is marked *verified* (read or run locally) or *not verified*.

## 1. How it works

```
push to main (paths: dashboard, shared libs, tools/demo-artifact, workspace manifests)
  -> .github/workflows/hotel-demo-artifact.yml
       build job (contents: read):   tooling tests -> npm ci -> ng build dashboard --configuration demo -> package-demo.sh -> upload
       publish job (contents: write): verify SHA256SUMS -> orphan commit -> force-push to branch deploy/demo
  -> the owner pulls deploy/demo by hand in the hosting panel (Git, manual mode) into <DEMO_DOCROOT>
```

- Same trigger model as the `hosting3m-site` artifact workflow: only pushes to `main`, never pull requests, forks or a manual trigger; only the default token; actions pinned by SHA. The only branch it can write is `deploy/demo` (allowlist in the publish step).
- The `demo` build configuration swaps in the demo environment file and the `next` UI seam: every request is answered by a mock interceptor. *Verified* (read `angular.json`, `environment.demo.ts`, `ui-variant.next.ts`; ran the build and a browser session, section 5).
- `tools/demo-artifact/package-demo.sh` works on a **copy** of the build output: the production build and the dashboard sources are not modified.

What the packaging does and why:

| Step | Reason |
|---|---|
| Deletes every `*.map` and the `sourceMappingURL` comments | The `demo` configuration emits source maps (about 5 MB) that embed the sources. `angular.json` is not changed on purpose. |
| Replaces `sw.js` with a kill switch | The real `sw.js` caches `.js/.css/.png/.woff2` cache-first, and the demo files are not hashed (`outputHashing: none`): visitors would keep a stale demo forever. The kill switch only deletes caches and unregisters itself; it never navigates or reloads a page (the app registers `/sw.js` on every load, so a reload would loop). |
| Adds `robots.txt`, a robots meta tag, `.htaccess` | noindex, security headers, single-page-app fallback |
| Runs `leak-check.sh` | Fails the job if the artifact holds a host that is not on the allowlist, a webhook path, an n8n name, a JWT/bearer/key, an IPv4 address, a non-placeholder email or any source map / env file |
| Writes `BUILD_INFO` and `SHA256SUMS` | Same format as the site artifact (`config=demo`) |

Files: `hosting3m-workspace/tools/demo-artifact/` (`package-demo.sh`, `leak-check.sh`, `leak-allowed-hosts.txt`, `leak-allowed-emails.sha256`, `sw-kill-switch.js`, `htaccess`, `nginx.conf.snippet`, `robots.txt`), test `tests/deploy/test_deploy_demo.sh`.

## 2. One-time setup by the owner (panel, by hand)

1. Create the subdomain `<DEMO_HOST>` with its **own document root** (the app uses `<base href="/">` and absolute asset paths; it cannot live in a sub-folder).
2. In the panel: **Git > Add remote repository**. Repository URL: this repository, with a **read-only deploy key** if the repository is private (a public repository needs no key). Never store a write credential.
3. Branch: `deploy/demo`. **Deployment mode: Manual.** **Deployment path: `<DEMO_DOCROOT>`.** **Additional deployment actions: none.**
4. Confirm that no webhook or automatic-deploy option is enabled.
5. Do **not** reuse the production site's repository entry or docroot.

Because the panel writes straight into the docroot (no root-owned copy script as for the site), the panel checkout includes the `.git` folder inside `<DEMO_DOCROOT>`: the rule files return 404 for dotfiles and `.git`, and section 4 checks it. *Not verified:* how this panel version handles the force-updated orphan branch (a non-fast-forward update). If it refuses or leaves stale files, empty the folder, re-create the repository entry and pull again.

## 3. Release

1. Merge to `main`. Open the workflow run: both jobs green; the log prints `BUILD_INFO`. `git ls-remote origin deploy/demo` shows the new commit.
2. Panel: **Git > Pull updates** for the demo repository.
3. Run the checks of section 4.

If the leak check fails, the run stops before upload and `deploy/demo` keeps the previous release.

## 4. Checks after publishing (these also decide Apache or nginx)

The web server in front of `<DEMO_HOST>` is **not verified** (Apache behind nginx, or nginx only). Run these from a laptop (no credentials needed):

```sh
curl -sI https://<DEMO_HOST>/                         # 200; x-robots-tag, content-security-policy, x-frame-options: DENY, cache-control: no-cache
curl -sI https://<DEMO_HOST>/dashboard/reservas       # 200 (single-page-app fallback, not 404)
curl -sI https://<DEMO_HOST>/main.js.map              # 404 (or the index page; never a map)
curl -sI https://<DEMO_HOST>/.git/config              # 404
curl -sI https://<DEMO_HOST>/.htaccess                # 404
curl -sI https://<DEMO_HOST>/assets/                  # 403 or 404, never a listing
curl -sI https://<DEMO_HOST>/assets/images/icon-192x192.png | grep -i cache-control   # public, max-age=86400
curl -s  https://<DEMO_HOST>/BUILD_INFO               # source_commit and config=demo of the release you meant
curl -s  https://<DEMO_HOST>/robots.txt               # Disallow: /
```

- **Everything above is as expected:** Apache reads the `.htaccess`; done.
- **The deep link returns 404, or the headers are missing, or `/.htaccess` is served:** the `.htaccess` is not being applied (nginx only, or `AllowOverride` is off). Paste `nginx.conf.snippet` into the subdomain's *Additional nginx directives* in the panel and repeat the checks. Do not use both at once with conflicting headers.
- In a browser: the login page loads, sign in with any user and password (the mock accepts anything; user `editor`/`viewer` change the role), `/dashboard/limpieza` and `/dashboard/mantenimiento` load after a hard reload, the console shows no Content-Security-Policy violation, and DevTools > Application shows no service worker and no cache for the origin.
- To compare the docroot with the manifest (server shell): `cd <DEMO_DOCROOT> && sha256sum -c --quiet SHA256SUMS` (the panel's `.git` folder is not listed; it is expected to exist).

## 5. What was verified locally (2026-11-28)

*Verified* with a local static server that applies the headers parsed from the committed `.htaccess` and a headless Chromium:
- A visitor with the old demo (real `sw.js` registered, cache `hotel-pwa-v2` with 4 entries) loads the new artifact: **1 main-frame navigation and 1 document request** over 8 s, no loop; afterwards 0 registrations and 0 caches. A second load: again 1 navigation, 1 document request.
- With `sw.js` answering 404 (no service worker at all) the app signs in and works.
- No Content-Security-Policy violation and no exception in the console in any run.
- The leak check passes on the packaged real demo build and fails on the raw build output (which still has the source maps) and on each negative fixture of the test.

*Not verified:* Apache `.htaccess` syntax and module availability (no Apache was available), the nginx snippet (no nginx was available), Plesk behaviour, behaviour behind a CDN or proxy cache.

## 6. Rollback

`deploy/demo` is rewritten on every publish: it has **no history**. To go back to an earlier release:
1. Find the `main` commit of the release you want (`BUILD_INFO` of the live site shows `source_commit`).
2. Rebuild that commit locally: `git switch --detach <commit>`, `cd hosting3m-workspace && npm ci && npx ng build dashboard --configuration demo`, then `bash tools/demo-artifact/package-demo.sh dist/dashboard/browser <empty-folder> <commit> rollback`.
3. Replace the contents of `<DEMO_DOCROOT>` with that folder by hand (the panel is only a puller), then run the checks of section 4.
4. Or revert the change on `main` with a normal pull request; the workflow publishes the result.

The workflow run of each release also keeps the packaged artifact as a build artifact for 7 days (download it from the run page).

## 7. Embedding the demo (X-Frame-Options)

The demo sends `X-Frame-Options: DENY` and `frame-ancestors 'none'`: no page can embed it. To embed it from a page you control, change both in the rule file in use: `.htaccess` (`X-Frame-Options "SAMEORIGIN"` or remove it, and in the CSP replace `frame-ancestors 'none'` with `frame-ancestors <ALLOWED_ORIGIN>`) or the nginx snippet (same two edits, in every `location`). It is a reviewed commit, not a server-side edit.

## 8. Dependencies and follow-ups

- **The demo depends on three third-party stylesheets loaded from public CDNs with floating versions** (`@tabler/core@latest`, `font-awesome 6.0.0`, `@tabler/icons-webfont@latest`, from `index.html`). The demo is a sales asset that can change appearance, or break, without any commit here. Pinning exact versions with integrity hashes (or serving them from the artifact) is **pending** and not done in this change. The CSP allows exactly these two CDN hosts and nothing else.
- Dashboard unit tests in CI: not run by `ci.yml` nor by the new workflow, because five specs already fail. Fix them, then add the tests to CI.
- `tests/deploy/test_deploy_demo.sh` is not yet called from `ci.yml` (that file is not changed here); the new workflow runs it before the build.
- The demo build emits source maps that the packaging discards; setting `sourceMap` off for `demo` in `angular.json` would save build time (not changed here on purpose).
- The existing bundle contains the string `no-email-<timestamp>@<corporate domain>` (a generated placeholder). The leak check allows that shape without naming the domain.
