# Runbook: Jornada social campaign (`campaign/Jornada 2026`)

> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.
>
> **Documented exception for this change.** No screen depends on n8n here; it is the other way round: the workflow downloads the
> images from `https://hosting3m.com/images/social/jornada/`, so the **site release comes first** (part 1). This change touches no
> database, no table and no existing workflow. Merging to `main` only adds 8 static images to the site and files under `workflows/`
> that nothing runs.

Everything below is run by the owner. Nothing in this PR imports, publishes or runs anything in n8n, and nothing is posted.

## 1. What changes

| Piece | File | Status |
|---|---|---|
| 8 images (1080×1080 PNG), one per post | `hosting3m-workspace/projects/hosting3m-site/public/images/social/jornada/` | Shipped with the next site release |
| Image source (HTML + headless Chrome) | `images-src/render.py` | Re-run only to change an image |
| Campaign copy and dates | `posts.json` | Source of truth for the 8 posts |
| Workflow template (sanitized, inactive) | `jornada-campaign.json` | `REPLACE_ME` credentials, ids and `errorWorkflow`; no copy |
| Import-file builder | `build_import.py` | Writes `~/h3m-campaign/jornada-campaign.{dry-run,live}.json` (mode 600), outside the repo |
| Tests (no n8n, no network) | `tests/test_campaign.mjs` | Runs in CI (`Social campaign tests`) |

**Chain:** `Daily 08:30` (America/Mexico_City) or `Manual Trigger` → `Config` → `Pick Post` → `Dry Run?`
- **dry-run:** `Check Image` (downloads every image) → `Preview` (8 items: dates, channels, final texts, image check). Nothing is posted.
- **live:** `Fetch Image` → `Facebook?` → `Get Page Token` → `Post Facebook Photo`; `LinkedIn Company?` → `Post LinkedIn Company`;
  `LinkedIn Personal?` → `Post LinkedIn Personal` → `Merge` → `Check Results`.

**Rules built into the workflow**
- Live mode publishes **only the post whose date is today** (Mérida time). Days without a post end in `Pick Post` with no output.
- Live mode **refuses manual runs** (`$execution.mode` must be `production`): only the schedule publishes, so a click on
  *Execute workflow* can never post twice.
- Same accounts and credentials as `v4/OmniChannel` (copied by `build_import.py`): Facebook page, LinkedIn company page and
  LinkedIn personal profile. **No Instagram and no X**: the social plan leaves them for later.
- Every channel continues on error; `Check Results` then fails the execution if any channel failed, so the Global Error Handler
  alerts. Channels marked `ok` in that execution **were published**: publish only the failed one by hand (copy in `posts.json`).
- Links carry UTM tags (LinkedIn company and personal both use `utm_source=linkedin`): `https://hosting3m.com/jornada?utm_source=facebook|linkedin&utm_medium=social&utm_campaign=jornada&utm_content=post-NN`.
- Each post may set its own `path` (a page in the site sitemap) and `fragment` (an element id in the site templates); without them it
  links to `landing_path` (`/jornada`). The UTM query goes before the fragment: `/jornada?utm_...&utm_content=post-06#jornada-panel`.
  `build_import.py` rejects a path or fragment the site does not have.

| # | Link |
|---|---|
| 1, 3, 4, 7 | `/jornada` |
| 2 | `/registro-electronico-de-jornada-laboral-2027` (the article on the law) |
| 5 | `/jornada#jornada-calendar-title` (the "when does it apply to you" calculator) |
| 6 | `/jornada#jornada-panel` (the admin panel sample) |
| 8 | `/#diagnostico` (the 5-question diagnosis on the home page) |
- Facebook text goes without hashtags; LinkedIn text ends with them (as the plan says).

**Calendar** (08:30, Mérida time). The weekdays written in the plan document do not match these dates; the dates are what count.

| # | Date | Topic | Channels |
|---|---|---|---|
| 1 | Fri 18 Dec 2026 | Presentación de Jornada | Facebook, LinkedIn company, LinkedIn personal |
| 2 | Tue 22 Dec 2026 | Qué dice la ley | same |
| 3 | Sat 26 Dec 2026 | Cómo se marca en 3 pasos | same |
| 4 | Wed 30 Dec 2026 | Registros que no se pueden alterar | same |
| 5 | Sat 2 Jan 2027 | ¿Cuándo le toca a tu empresa? | same |
| 6 | Thu 7 Jan 2027 | El panel del administrador | same |
| 7 | Tue 12 Jan 2027 | El límite de 46 horas | same |
| 8 | Thu 14 Jan 2027 | Hecho en Mérida | LinkedIn personal only |

## 2. Before you start (owner checks)

- **P1. `v4/OmniChannel`.** Its export in the repo says `"active": true`; the news runbook of 2026-11-29 says the OmniChannel
  workflows were inactive. Open it in n8n and look at its published state. If it is published, it posts a news headline every day
  at 07:05 to Facebook, Instagram, LinkedIn (company and personal) and X, next to the campaign. Recommended: **unpublish it until
  15 Jan 2027** (never delete it). Risks seen in its export are listed in section 7.
- **P2. LinkedIn and Facebook credentials still work.** In n8n, open *Credentials* → `LinkedIn Credential` and `Facebook Graph Posts`
  and check they are connected. A LinkedIn token lasts about 60 days; if it expired, reconnect it before 18 Dec.
- **P3. Site release done** (part 1).

## 3. Part 1: publish the images with the site

1. Merge this PR to `develop`, then release `develop` to `main` the usual way (site release; `docs/deploy/README.md` of
   `hosting3m-site`). Pull `deploy/prod` in the panel, run the server script as a dry run, then with `--apply`.
2. Check that all 8 images answer `200` (expected: eight lines `200 image/png`):

```sh
for f in 01-presentacion 02-que-dice-la-ley 03-como-se-marca 04-registros-inalterables 05-cuando-te-toca 06-panel-administrador 07-limite-46-horas 08-hecho-en-merida; do curl -s -o /dev/null -w "%{http_code} %{content_type}\n" "https://hosting3m.com/images/social/jornada/$f.png"; done
```

## 4. Part 2: dry run in n8n (posts nothing)

1. Build the two import files on your computer (they go to `~/h3m-campaign/`, outside the repo, readable only by you). The ids and
   credentials are copied from the repo export of `v4/OmniChannel`, which matches the export you sent on 2026-12-16.

```sh
rm -rf ~/h3m-campaign/repo
gh repo clone fjpimienta/n8n-enterprise-automation-suite ~/h3m-campaign/repo -- --depth 1 --branch develop
cd ~/h3m-campaign/repo
node workflows/04-omnichannel-social/campaigns/jornada-2026/tests/test_campaign.mjs
python3 -I workflows/04-omnichannel-social/campaigns/jornada-2026/build_import.py --mode dry-run
python3 -I workflows/04-omnichannel-social/campaigns/jornada-2026/build_import.py --mode live
ls -l ~/h3m-campaign/
```

   Expected: `ALL TESTS PASSED`, two `Wrote ...` lines with the ids masked, and two files with `-rw-------`.
2. In n8n: **Create workflow** → **⋯ → Import from file…** → `~/h3m-campaign/jornada-campaign.dry-run.json` → **Save**. Do **not** publish.
3. Open `Get Page Token`, `Post LinkedIn Company` and `Post LinkedIn Personal`: each must show its credential
   (`Facebook Graph Posts`, `LinkedIn Credential`) without a warning. If one shows a warning, pick the credential in the list and **Save**.
4. **Execute workflow.** Expected: green run ending in `Preview` with **8 items**, every `image_ok` = `true`, and the texts as you want
   them. The nodes after `Fetch Image` stay grey (they did not run). If `Check Image` fails, part 1 is not live yet.

## 5. Part 3: go live (before Fri 18 Dec, 08:30)

1. In the **same** workflow: **⋯ → Download** (backup), then **empty the canvas** (select all, delete), then **⋯ → Import from file…** →
   `~/h3m-campaign/jornada-campaign.live.json` → **Save**. *Import from file* **adds** nodes to the canvas (checked in the n8n 2.29.0
   editor source): without emptying it, two schedule triggers would remain and each post could go out twice.
   Before **Publish**, check that there are **17 nodes**, a single `Daily 08:30`, and no credential warning (part 2 step 3).
2. Open **⋯ → Settings**: timezone `America/Mexico_City` and the error workflow set (copied from `v4/OmniChannel`).
3. Do not press *Execute workflow* on the live version: it stops with "Manual runs are blocked in live mode" by design.
4. **18 Dec after 08:30:** *Executions* shows one green run; `Check Results` shows `facebook_page`, `linkedin_org` and
   `linkedin_person` = `ok`. Look at the Facebook page, the LinkedIn company page and your profile. Days without a post show a
   green run that ends at `Pick Post`.

## 6. Change, pause or roll back

- **Change a text or a date:** edit `posts.json` in a branch and PR (CI runs the tests), then repeat part 2 step 1 and part 3 step 1.
  Do not do it around 08:30 on a day with a post. The workflow keeps no record of sent posts: it only publishes the post dated today.
  Images: edit `images-src/render.py`, run it (needs Chrome), and release the site again.
- **Pause:** **Unpublish** the workflow (never delete it). Republish to resume; past dates are not posted again.
- **A post went out wrong:** delete it on the network by hand; the workflow never edits or deletes posts.
- **A channel failed:** the alert arrives; publish that channel by hand with the copy of `posts.json` and the image URL. Do not re-run.

## 7. Notes on `v4/OmniChannel` (seen in its export, not changed by this PR)

- It posts a third-party news headline verbatim to five networks every day with an AI image; on Instagram and X that goes
  against the social plan, which leaves those networks for later.
- `Get Articles` asks the CRUD gateway for one row with `published_at` null. Empty collections come back as `data: [{}]` (root
  `CLAUDE.md`), so on a day with no row it would still continue with an undefined title (a post that reads `"undefined"`).
  `v6/news-ingest` stores the article date in `published_at`, so its rows never match that filter.
- `Check Publish` result is not used by any condition, and `HTTP Request` marks the row as published even if every network failed.
- When it does mark a row, it overwrites `published_at` (the article date used by `v6/news` to sort the home page news).
- The export in this public repository carries real ids (Facebook page, LinkedIn person, credential ids, the CRUD webhook path).
  They are not secrets, but the newer convention is `REPLACE_ME` (see `workflows/README-v6-public.md`).
