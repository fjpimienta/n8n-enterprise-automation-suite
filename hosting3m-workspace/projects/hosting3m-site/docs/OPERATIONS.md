# Operations guide

Day-to-day guide for https://hosting3m.com. **[laptop]** blocks need `gh` signed in and a clone of the repository; **[servidor]** blocks run on the server. The full runbook, with
installation and rollback, is [`deploy/README.md`](deploy/README.md); this guide does not repeat it.

| I need to... | Go to |
|---|---|
| Publish a change | [Section 1](#1-publish-a-change) |
| Check what is live | [Section 2](#2-check-what-is-live) |
| Change copy, contacts, images or add a page | [Section 3](#3-change-the-content) |
| Change a price | [Section 4](#4-plans-and-prices) |
| Check the form or the news | [Section 5](#5-contact-form-and-news) |
| Fix something that failed | [Section 6](#6-common-failures) |
| Go back to the previous version | [`deploy/README.md`, sections 5 and 10.6](deploy/README.md#5-rollback) |

## 1. Publish a change

**A merge to `main` publishes by itself.** CI builds the artifact, a server timer copies it within about 3 minutes with a backup, and the `verify-live` job purges the CDN and runs smoke checks.

1. PR to `develop`, with its checks green.
2. If `develop` is behind `main`, a sync PR `main` → `develop` first.
3. Look at what else the release carries: a merge to `main` also publishes `hotel-website`, `agro-erp` and `hotel-erp`.
4. Release PR `develop` → `main`. Commands: [`deploy/README.md`, section 3.0](deploy/README.md).
5. Follow the run "hosting3m-site artifact" until `verify-live` is green, then do section 2.

Any file under `projects/hosting3m-site/` starts the run, documentation included. The pages stay the same, but a new backup is stored on the server.

## 2. Check what is live

**[laptop]**, read-only:

```sh
curl -s "https://hosting3m.com/BUILD_INFO?v=$(date +%s)"                  # source_commit = the commit of the last site release
gh run list -R fjpimienta/n8n-enterprise-automation-suite --workflow hosting3m-site-artifact.yml --limit 3
for p in / /jornada /erp-hotelero /agro-erp /fjpimienta /aviso-de-privacidad /no-existe; do
  echo "$p $(curl -s -o /dev/null -w '%{http_code}' "https://hosting3m.com$p")"
done                                                                      # 200 on all, 404 on /no-existe
```

`source_commit` can be older than `main`: a merge that does not touch the site or the shared packages does not build it.
On 2026-12-29 the live commit was `143ec54` (release #1692) and every published route answered 200.

In a browser, after a visible change: the cookie banner loads nothing before "Aceptar", WhatsApp buttons open the right number, and prices show. The longer list is in the
[cutover runbook, section 7](phase-4/cutover-runbook.md).

## 3. Change the content

Paths start at `projects/hosting3m-site/`. Every change needs a PR and a release.

| What | Where |
|---|---|
| Phones, e-mail, address, hours, legal date | `src/app/core/business.ts`. The company number is also in the auto-reply of `v6/contact` |
| Legal texts | `src/app/data/legal/*.ts`; review `LEGAL_LAST_UPDATED` |
| Home copy | `src/app/data/home-copy.ts`, `content.ts`, `faq.ts` |
| Systems tabs and diagnosis | `src/app/data/systems-demo.ts`, `diagnosis.ts` |
| Product pages | `src/app/data/jornada.ts`, `hotel-erp.ts`, `agro-erp.ts` |
| Service pages | `src/app/data/service-pages.ts`; consulting in `profile-consulting.ts` |
| Profile and portfolio | `src/app/data/profile.ts`, `portfolio.ts` |
| Articles | `src/app/data/articles/` |
| Title and description for search engines | `src/app/app.routes.ts` (description up to 160 characters) |
| Header menu | `src/app/data/nav.ts` |
| Images | `public/images/`. Names do not change with the content: use a new file name, or purge it from the CDN |

**Every page change** also updates its `lastmod` in `public/sitemap.xml` (and `dateModified` in an article). **A new page** needs its route, its sitemap line and, if it applies, a link from the home page.

Before the PR, from `hosting3m-workspace/`:

```sh
npm test -- hosting3m-site --watch=false
PLANS_SKIP_FETCH=1 node projects/hosting3m-site/scripts/build.mjs --configuration production
```

Expected on 2026-12-29: 157 tests pass, both guards are clean and the initial bundle is 355.58 kB (warning at 360 kB).

## 4. Plans and prices

1. The price changes in the catalog (database behind `v6/plans`), never in this repository. That change has its own backup and review.
2. The browser shows the new price at once. The HTML that search engines read still has the previous snapshot.
3. Refresh the snapshot in a commit of its own and release it: [cutover runbook, section 6](phase-4/cutover-runbook.md).

To compare the catalog with the committed snapshot without changing any file, **[laptop]** from the repository root:

```sh
curl -s -X POST https://n8n.hosting3m.com/webhook/v6/plans -H 'Content-Type: application/json' -d '{}' -o /tmp/plans-live.json
python3 -I - /tmp/plans-live.json hosting3m-workspace/projects/hosting3m-site/src/app/data/plans-snapshot.json <<'PY'
import json, sys
live, snap = ({p["plan_key"]: p for p in json.load(open(f, encoding="utf-8"))} for f in sys.argv[1:3])
diff = [k for k in sorted(live.keys() | snap.keys()) if live.get(k) != snap.get(k)]
print(f"{len(live)} live, {len(snap)} in the snapshot.", "Different: " + ", ".join(diff) if diff else "No differences.")
PY
```

## 5. Contact form and news

- **Requests** are stored in `contact_requests` and announced by e-mail. The e-mail is a notice; the table is the record.
- **Testing the form in production stores a real row and sends real e-mails.** Follow the test convention of the [cutover runbook, section 7](phase-4/cutover-runbook.md).
- **Changing a workflow** follows the n8n procedure of the root [`CLAUDE.md`](../../../../CLAUDE.md). Never import `contact.json` as it is: it is a sanitized export.
- **News** need no maintenance. To remove an article from the site, deactivate it in `news_articles`.

## 6. Common failures

| Symptom | Likely cause | What to do |
|---|---|---|
| `build` is red on a guard | A `TODO_` token or a legal marker is in the output | Finish or remove that text. Never weaken the guard |
| `build` is red on "The committed plans snapshot is unchanged" | The build changed `plans-snapshot.json` | Refresh it in its own commit |
| `verify-live` is red and `BUILD_INFO` shows the old commit | The timer is paused, or the copy failed and was restored | Read the log: [`deploy/README.md`, section 10.5](deploy/README.md) |
| `verify-live` is red on the purge | The Cloudflare token expired or lacks permission | The version is live. Purge by hand and renew the token |
| The release PR says it is out of date | `develop` is behind `main` | Sync PR first |
| The form always fails | Turnstile, CORS or n8n | Look at the answer of `v6/contact`: 401 is Turnstile, 400 is validation, an empty 200 is a failed execution |
| Prices show "quote" cards | The snapshot is empty and the catalog did not answer | Check `v6/plans` (section 4) |
| News show three own cards | `v6/news` did not answer | Check the workflow in n8n |
| Error 526 on the site | The origin certificate expired or does not name the host | [`deploy/cloudflare.md`, section 6](deploy/cloudflare.md) |
