# Change record: news ingestion prepared as a dedicated workflow with a least-privilege database role

Date: 2026-11-29. Branch: `feat/news-ingest-workflow` (local; not committed, not pushed, no PR). Documentation, one workflow export and database proposal files only; nothing was applied anywhere.

## 1. Goal and context

The scheduled news ingestion has stopped inserting rows (see section 9 of `2026-11-29_legacy-crud-retirement-plan.md`) and its insert goes through a legacy CRUD route that is being retired. The owner decided to build a **dedicated workflow** with its own database credential, one parameterised multi-row insert and `ON CONFLICT (url) DO NOTHING`, and **not** to re-wire the legacy workflow. This session prepared the workflow export, the database role, their tests and the runbook.

## 2. What changed

Status of every item: **file only, not applied** (nothing was imported into n8n, no role was created, no live system was touched; the files were exercised only in throwaway containers on a laptop).

- `workflows/03-rag-news-intelligence/v6/news-ingest.json` (new): export of the workflow `v6/news-ingest`, inactive, credential `REPLACE_ME`, no `webhookId`, `instanceId` or `pinData`. Schedule 06:00 and 14:00 with the workflow timezone set to `America/Mexico_City`; fetches each of the eight feeds with its own request (continues when one fails); parses RSS and Atom; HTML tags removed from titles; the topic filter of the legacy workflow unchanged; cleaning (control characters, lone surrogates, truncation by characters to 255/100/2048/2048, only `http(s)` links, date never in the future, items without a valid date sorted after the dated ones); an empty image stored as `NULL`; dedupe by title and by URL; at most 10 items; **one** JSON string passed as a one-element array to a single parameterised statement; guard nodes (stop with an error when all feeds fail or when feeds answered with zero items before the filter); a run summary as the output of the last node, reached also when every URL already exists (`outcome`: `inserted`, `all_already_present` or `no_candidates`).
- `workflows/03-rag-news-intelligence/v6/NEWS_INGEST_RUNBOOK.md` (new): procedure (database role first, workflow second, first run on a copy of the database, fingerprint comparison, publish by the owner in the editor, watching, rollback by unpublishing).
- `hosting3m-workspace/projects/hotel-erp/database/proposals/H006_news_ingest_role.sql`, `H006_rollback.sql`, `H006_state_check.sql`, `H006_tests.sql` (new): the role (`CONNECT`, schema `USAGE`, `SELECT` and `INSERT` on `news_articles`, `USAGE` on its sequence; no password, no other privilege), with dry run by default, `rehearse` and `apply` modes, fail-closed preconditions, data and structure fingerprints, idempotency, a state check and the tests. They follow the method of the H00x files.
- `H006_state_check.sql` reports `unexpected` for **any** extra privilege of the role on another relation or column (including a plain `SELECT`) and can run embedded in the tests; `H006_rollback.sql` also refuses on column privileges of other relations.
- `hosting3m-workspace/projects/hotel-erp/database/proposals/README.md` (changed): four H006 rows.
- `hosting3m-workspace/projects/hotel-erp/docs/changes/2026-11-29_news-ingest-prep.md` (new): this record.

DB changes: **none applied**; H006, if later applied, creates one role and five grants. n8n workflows and MCP tools: **one new export, not imported**. Frontend, build configurations, environment files, PWA files: **none**.
Left untouched on purpose: `v4/news`, `v4/CRUD`, `v3/CRUD`, every OmniChannel workflow, the public `v6/news` read workflow, the edge rule, all H001 to H005 files.

## 3. Business rules decided (owner, 2026-11-29)

- `news_articles` is **global** (no tenant column): `id` serial, `url varchar(2048) NOT NULL UNIQUE` (`news_articles_url_key`), `title varchar(255) NOT NULL`, `source varchar(100)`, `image varchar(2048)`, `published_at timestamptz`, `created_at timestamptz DEFAULT now()`, `is_active boolean DEFAULT true` (owner-reported; **not verified against the live table**, the repository has no definition of it).
- One parameterised multi-row statement, no `SplitInBatches`; the code node aggregates everything into one JSON string.
- Code node rules: drop items without a title or without an `http(s)` link; truncate title 255, source 100, URL 2048, image 2048; `source = 'RSS Feed'`; `published_at` = a valid article date, else now, never in the future; topic filter unchanged (including `"ia "` and `"ai "`); newest first; dedupe by title and by URL; at most 10; the image URL generated once per run.
- Guard: continue when a feed fails; stop with an error when all feeds fail or when feeds answered with zero items before the filter; zero items after the filter is normal and only logged in the run summary; the insert fails loudly; `settings.errorWorkflow` set by the repository convention (placeholder id); nothing is written to the error table.
- Schedule 06:00 and 14:00, timezone `America/Mexico_City` explicit.
- Dedicated least-privilege role, no password in any file (the owner sets it by hand).
- Open questions: the first real feed run (feeds not exercised against the live internet); whether to keep the generated image; what to do with the two feeds that returned no items; when to unpublish the legacy `v4/news`.

## 4. How to test (throwaway containers only; never against real data)

Results of this session (PostgreSQL 15.4 official image and n8n 2.29.0 official image on a laptop; the production database image was not available, so these are **development evidence only**):

- **Second round (Gate 2b), same containers and images:** `H006_tests.sql` now has 60 `PASS` lines (an empty-string image is stored as `NULL`, a non-empty one unchanged; the state check is `applied`, `unexpected` for an extra `SELECT` on another table, for a column privilege and for a privilege on another sequence, back to `applied` after the revokes, `partial` when `INSERT` is missing); in a committed sandbox the role scripts refused the rollback with an extra `SELECT` and with a column privilege. With the real n8n nodes: a **first run inserted 8 rows** (`outcome` `inserted`), a **second run of the same feeds inserted nothing and still ended with a `Run Summary`** with `candidates` 8, `inserted` 0, `already_present` 8, `outcome` `all_already_present` (the always-output item of the empty insert is not counted); a run with no candidates ended with `outcome` `no_candidates` and `Insert Articles` not executed; HTML tags were removed from Atom titles (escaped markup and CDATA markup), `a < b` was kept and a title that was only markup was dropped; items with no date or an invalid date sorted after the dated ones and were stored with the time of the run (a date 30 days ahead was capped at the time of the run and sorted first); all-feeds-fail and zero-raw-items still ended as errors.
- **`H006_tests.sql`** (first round): part A (the statement) and part B (privileges), all `PASS`: a normal batch; quotes, commas, backslashes, unicode and SQL-looking text stored byte for byte; the same URL twice in one batch (the first wins, no error); an existing URL (0 rows, existing row unchanged); an empty list (0 rows); a title of 300 characters, a source of 101, an image of 2049 and a URL of 2049 are **refused by the database** (so the truncation in the code node is required) while the exact limits are accepted; an invalid date and an empty-string date refused; a **future date is accepted by the database** (the code node caps it); null URL or missing title refused; a NUL character and a lone surrogate refused by `jsonb` (the code node removes them); non-JSON text and a JSON object refused; a failing batch is all or nothing. **Measured privileges:** `INSERT` alone is enough for a plain insert, but `ON CONFLICT (url)` and `RETURNING url` need `SELECT` on `url`; `USAGE` on the sequence is required; the H006 role cannot update, delete, truncate, read or write another table, or create a table; it has no dangerous attribute and no password; a second apply and a second rollback are no-ops.
- **The role scripts in a committed sandbox database:** state check `before`, dry run, rehearsal, apply (committed), state check `applied`, second apply, rollback dry run, rehearsal, a refusal with an open session of the role, a refusal with an extra privilege of the role on another table, a refusal when the role can write another table, a refusal when the role has a dangerous attribute, a refusal when `news_articles` has a tenant column, a refusal when the unique constraint is missing, a refusal of an invalid role name, `apply` together with `rehearse` refused, rollback applied, state check `rolled_back`; the table fingerprint unchanged at the end.
- **The workflow with the real nodes** (n8n 2.29.0, executed from the command line in a throwaway container against local fixture feeds and a throwaway database, using the role of `H006_news_ingest_role.sql`): mixed feeds (RSS, Atom, a page that is not a feed, a failing feed, an empty feed) inserted only the filtered candidates, with commas, quotes and parentheses stored exactly; a second run inserted nothing new (`already_present` equals `candidates`); a failing feed among good ones was counted and skipped; **all feeds failing** and **feeds answering with zero items** ended as **errors** (`Stop and Error`); zero items after the filter ended as success with `candidates` 0; an empty list sent to the real Postgres node returned without error; an invalid date made the execution **fail**; one-element array and plain string forms of `queryReplacement` both worked on this version.
- **A finding while testing:** the `RSS Read` node (v1) used by the legacy workflow reads only the **first** input item, so that workflow could only ever read the first feed; the new workflow fetches each feed with its own request. The XML node was also rejected for this workflow because it silently drops what it cannot parse.
- Standard cases **not applicable** (no UI, no application input beyond feed text): leading zeros, `data:[{}]`, HTTP 200 with `error:true`, numerics as strings, dates around midnight in the browser, role-based menu visibility. Cross-tenant attempts: not applicable, the table is global.
- **Not verified:** the live feeds; the schedule trigger firing at the intended local hours after import; the import of the file through the n8n **editor** (the throwaway runs used the command line, which needs a workflow id the export deliberately lacks); the live `news_articles` definition; the exact production database image; the behaviour of the production Global Error Handler for a `Stop and Error` run.

## 5. Rollback

Unpublish `v6/news-ingest` (never delete it), then `H006_rollback.sql` (dry run, then `apply=true`), then `H006_state_check.sql -v expect=rolled_back`. Rows inserted by the workflow stay. Repository: revert the pull request.

## 6. Known gaps and risks, pending work

- The first scheduled run on the real feeds is unobserved; a feed that changes format gives zero items for that feed, visible in the per-feed counts of the run summary.
- The generated image is a URL of a third-party service requested by the visitor's browser (unchanged from the legacy workflow).
- The topic filter keeps the short topics that match unrelated text.
- Ids of `news_articles` will have gaps (conflicting inserts consume sequence values).
- Pending: the owner applies H006 and imports the workflow following the runbook; afterwards the legacy `v4/news` can be unpublished and `v4/CRUD` follows the retirement plan; a docs correction of the retirement plan will point to this record.
- Pending pull request: this one (workflow export, database proposal files and documents; no application code).

## 7. Objects in the live system but not in the repo

`news_articles` (definition owner-reported, no `CREATE TABLE` in the repository) and the Global Error Handler used by `settings.errorWorkflow` (the id is a placeholder in the export). The runbook's prerequisite P1 reads the live definition before anything is applied. Checked in this session: repository only (workflow exports, SQL, documents) plus the owner's description.

## 8. Mismatches with ARCHITECTURE.md, CLAUDE.md and schema docs (list only)

- No statement in the dashboard `ARCHITECTURE.md` or `CLAUDE.md` describes news ingestion; none is contradicted. The agro schema document mentions `news_articles` only as a model with `is_active`.
- A full read of every schema document was **not done**.

## Applied (by the owner, 2026-11-29)

Owner-reported; this session did not touch any live system.

- Pull request merged: the dedicated workflow `v6/news-ingest`, the H006 role scripts, the runbook and this record.
- **H006 applied in production:** dry run, rehearsal and apply; the state check reported `applied`; the role password was set by hand and lives only in the n8n credential. A backup of `news_articles` was taken before (kept outside the repository).
- **The workflow was imported and published by the owner** in the n8n editor.
- **Deliberate deviations from the runbook:** no restored-copy rehearsal on the exact production image (H006 changes no data; the production dry run and rehearsal were transactional), and the first manual run was executed directly on the production credential instead of a copy database.
- **First manual run:** inserted 10 rows with real article dates, source `RSS Feed`, a non-empty image and titles without HTML. The workflow was then unpublished, checked and published again.
- Scheduled runs: 06:00 and 14:00 America/Mexico_City; failures notify through the Global Error Handler.
- **Not yet verified:** the scheduled runs; the per-feed counts of the run summary (`feeds_ok`, `items_per_feed`, `outcome`); the comparison of the downloaded workflow with the repository JSON (comparison snippet of the root `CLAUDE.md`); rows per day in the table.
- Not recorded: the exact times of each step.
- Pending: one clean week, then the retirement steps of `2026-11-29_legacy-crud-retirement-plan.md` (section 10).

## Policy check (visual MVP and project rules)

- No UI, mock, service worker, manifest, money, IVA/ISH or CFDI file changed (`git status` shows only the files listed above).
- Parameterised SQL: the statement uses `$1::jsonb` with `queryReplacement` as an array; no string concatenation and no `{{ }}` inside the SQL. Tested with the real n8n node, including commas, quotes, an empty list and an invalid value.
- Tenant: the table is global by owner decision, so no tenant value is read from the session or from a model; the workflow takes no input from a caller (scheduled, no webhook).
- Production safety: nothing destructive against any live system; the SQL scripts have a dry run, a rehearsal, a backup step in the runbook and a rollback.
