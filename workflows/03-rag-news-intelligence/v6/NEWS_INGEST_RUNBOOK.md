# Runbook: dedicated news ingestion workflow `v6/news-ingest` (replaces the news writes of `v4/news`)

> ✅ **Applied 2026-11-29 (owner-run).** The database role was applied in production, the workflow was imported and published, and its first manual run inserted rows; the scheduled runs (06:00 and 14:00 America/Mexico_City) are the first thing to verify. See section "Applied" of `hosting3m-workspace/projects/hotel-erp/docs/changes/2026-11-29_news-ingest-prep.md`. **Nothing in `main` depends on this change:** it adds no frontend code, so no screen waits for it, and merging the files to `main` changes no running system. The rule stays for any future change of this workflow: the database role and the n8n workflow come first, `main` last, and nothing is run without the owner's go-ahead for each step.
> This change **adds** one workflow and one database role. It does **not** touch `v4/news`, `v4/CRUD`, `v3/CRUD`, the OmniChannel workflows, the public `v6/news` read workflow or the edge rule. The legacy `v4/news` stays as it is (published and not producing rows); it is never re-wired and never re-published as part of this runbook.
> Placeholders only: `<DB_CONTAINER>`, `<DB_USER>`, `<DB_NAME>`, `<NEWS_ROLE>`, `<BACKUP_DIR>`, `<THROWAWAY_CONTAINER>`, `<DOWNLOADED_JSON>`, `<ERROR_HANDLER_WORKFLOW>`. Never write a real host, container, database, role password, workflow id or credential in a file of the repository.

## 1. What changes

| Piece | File | Status |
|---|---|---|
| Workflow `v6/news-ingest` (inactive in the export) | `workflows/03-rag-news-intelligence/v6/news-ingest.json` | File only. Exercised in a throwaway n8n 2.29.0 container against a throwaway PostgreSQL 15.4 (section 8) |
| Least-privilege role (`CONNECT`, schema `USAGE`, `SELECT`+`INSERT` on `news_articles`, `USAGE` on its sequence) | `hosting3m-workspace/projects/hotel-erp/database/proposals/H006_news_ingest_role.sql` (+ `H006_rollback.sql`, `H006_state_check.sql`, `H006_tests.sql`) | File only. Dry run, rehearsal, apply, rollback and tests passed in throwaway containers |

**Chain** (schedule 06:00 and 14:00, workflow timezone `America/Mexico_City`):
`News 6AM & 2PM` → `Image Generated` (one URL per run, as in `v4/news`) → `Url Generated` (the eight feeds of `v4/news`) → `Fetch Feed` (HTTP GET per feed, 15 s timeout, **continues on error**) → `Process Articles` (parses RSS 2.0, RSS 1.0 and Atom, **strips HTML tags from titles**, applies the topic filter of `v4/news` unchanged, cleans, sorts newest first with **undated items last**, dedupes by title and by URL, keeps at most 10, builds **one** JSON string) → `Fatal?` → (`Stop and Error` | `Has Candidates?` → `Insert Articles` → `Run Summary`).

The statement (one parameterised multi-row insert; no `SplitInBatches`, so there is no loop to wire wrongly):

```sql
INSERT INTO news_articles (url, title, source, image, published_at)
SELECT r.url, r.title, r.source, NULLIF(r.image, ''), r.published_at
FROM jsonb_to_recordset($1::jsonb) AS r(url text, title text, source text, image text, published_at timestamptz)
ON CONFLICT (url) DO NOTHING
RETURNING url;
```

`queryReplacement` is `={{ [ $json.payload ] }}`: an array with **one** element, the JSON string built by `Process Articles`.

**Guard against a silent "success"** (the legacy defect ended every run as `success` with nothing inserted):
- A feed that fails (timeout, 4xx/5xx) is counted and skipped; the other feeds continue.
- **All feeds fail** → `Stop and Error` (the execution is an error; the Global Error Handler of the repository convention reports it).
- Feeds answered but **zero items before the filter** → `Stop and Error`.
- Zero items **after** the filter is normal: it is not an error, it is recorded in the run summary (`feeds_total`, `feeds_ok`, `feeds_failed`, `items_per_feed`, `raw_items`, `candidates`, `inserted`, `already_present`).
- The insert has no `neverError`: a database error fails the execution loudly. Nothing is written to `n8n_error_logs` by this workflow.
- The run summary is the output of the last node, kept in the execution data (`saveDataSuccessExecution` is set to `all` in the export). **n8n keeps executions only for a limited time**, so the owner copies the numbers he wants to keep.
- **The summary is always reached when the run gets past the guard.** `Insert Articles` has `alwaysOutputData`: when every URL already exists the statement returns no row and n8n emits ONE EMPTY item, so `Run Summary` still runs. `Run Summary` counts as inserted only the items that carry a `url`, so that empty item is **not** counted: `inserted` is `N` for `N` new rows and `0` when everything existed. The field `outcome` tells the three cases apart: `inserted`, `all_already_present` (candidates existed, nothing new) and `no_candidates` (nothing passed the filter; `Insert Articles` did not run).

## 2. Prerequisites (the owner confirms each one)

- **P1. Live definition of `news_articles` (read-only).** The repository has no `CREATE TABLE` for it; the design rests on the owner's description. Run and compare with the expected result (do not paste real rows anywhere):
  ```sh
  docker exec -i <DB_CONTAINER> psql -X -U <DB_USER> -d <DB_NAME> -c "\d+ news_articles"
  ```
  Expected: `id` integer with a sequence default; `url varchar(2048) NOT NULL` with the unique constraint `news_articles_url_key`; `title varchar(255) NOT NULL`; `source varchar(100)`; `image varchar(2048)`; `published_at timestamptz`; `created_at timestamptz DEFAULT now()`; `is_active boolean DEFAULT true`; **no `id_company` or `tenant_id` column**. Anything else: stop; the SQL file refuses to run on a different shape anyway.
- **P2. No other writer is affected.** `v4/news` (broken), the OmniChannel workflows (inactive) and `v4/CRUD` keep their access; this change does not alter them.
- **P3. Backup of the table**, taken right before part 1: `docker exec <DB_CONTAINER> pg_dump -U <DB_USER> -Fc -t news_articles <DB_NAME> > <BACKUP_DIR>/news_articles_preH006_$(date +%F_%H%M).dump` (a path outside the repository; keep it where the owner decides and delete it only with his permission).
- **P4. The Global Error Handler workflow id** of the target instance (the export carries `REPLACE_ME` in `settings.errorWorkflow`).

## 3. Part 1: the database role (owner-run; SQL files are proposals)

Run from `hosting3m-workspace/projects/hotel-erp/database/proposals/`. Every command is a dry run unless stated.

1. **Tests in a throwaway PostgreSQL 15.4 container** (loopback, no volume, removed afterwards; never against real data):
   `PGOPTIONS='-c h006.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H006_tests.sql` → every line `PASS`, ends with `H006 TESTS FINISHED`.
2. **Restored-copy rehearsal on the production image** (as in `H004_RUNBOOK.md`, section 4): restore the P3 dump into a throwaway container started from the exact production image, then run `H006_news_ingest_role.sql` dry run, `-v rehearse=true`, `-v apply=true`, `H006_state_check.sql -v expect=applied`, `H006_rollback.sql -v apply=true`, `H006_state_check.sql -v expect=rolled_back`.
3. **Production, dry run then rehearsal**: `psql -X -v ON_ERROR_STOP=1 -v role=<NEWS_ROLE> -f H006_news_ingest_role.sql` and the same with `-v rehearse=true`. Both must end with their `*** ... rolled back ***` line and no `ABORT`.
4. **Apply** (owner's go-ahead): `... -v role=<NEWS_ROLE> -v apply=true`, then `H006_state_check.sql -v role=<NEWS_ROLE> -v expect=applied` → `STATE OK: applied`.
5. **Set the password by hand** with the psql `\password <NEWS_ROLE>` meta-command. The role is created **without** a password and the script never contains one. The password goes only into the n8n credential.

`H006_state_check.sql` reports `unexpected` when the role has **any** explicit privilege on any relation or column other than `news_articles` and its sequence (including a plain `SELECT`), write access through `PUBLIC`, a dangerous attribute or a membership; `H006_rollback.sql` refuses in the same cases (relation and column privileges), so the owner decides.

**Measured privileges** (`H006_tests.sql`, part B, PostgreSQL 15.4): `INSERT ... ON CONFLICT (url) DO NOTHING` **needs `SELECT` on `url`** (even without `RETURNING`), and `RETURNING url` needs it too; `USAGE` on the sequence is required; the role cannot update, delete, truncate, read or write any other table, or create objects.

## 4. Part 2: the workflow in n8n (owner-run; follow the n8n 2.x procedure of the root `CLAUDE.md`)

1. **Create the credential** in n8n: type PostgreSQL, user `<NEWS_ROLE>`, the password of step 5, the production database. Name it as in the export (`Postgres news_ingest (least privilege)`) so the node picks it.
2. **First run on a copy of the database, not on production.** Import `news-ingest.json` (**⋯ → Import from file…**) as a **new, inactive** workflow. Create a second credential that points to the **restored copy** of part 1 (a throwaway database), select it in `Insert Articles`, set `settings.errorWorkflow` to `<ERROR_HANDLER_WORKFLOW>`, **Save**, and press **Execute workflow**. Expected: status success; `Run Summary` shows `feeds_ok` close to 8, `items_per_feed` per host, `outcome` `inserted` and `inserted` greater than 0 on the first run; on a second run (same feeds) the run **still ends with a `Run Summary`** showing `inserted` 0, `already_present` equal to `candidates` and `outcome` `all_already_present`.
   Also run `Insert Articles` alone with pinned test data that contains commas, quotes, an empty list (`[]`) and a repeated URL (this is the "prove it with the real node" rule of the root `CLAUDE.md`).
3. **Point the node at the production credential** (`Postgres news_ingest (least privilege)`), keep the workflow **inactive**, **Save**.
4. **Download the workflow** (**⋯ → Download**) to `<DOWNLOADED_JSON>` and compare it with the JSON of `develop` using the comparison snippet of the root `CLAUDE.md` (node `parameters` and `connections`): expected `No differences.`. Credentials and `settings.errorWorkflow` are the only legitimate differences to check by eye. If the editor adds ids, they are not significant.
5. **Publish** (owner's go-ahead). Publishing registers the schedule; the first real run is the next 06:00 or 14:00 (America/Mexico_City). Confirm after importing that the workflow name and its published state did not change on import, and download it again after **Publish**: the editor can leave a saved but unpublished version.
6. **Verification of the first scheduled run** (read-only):
   - the execution ended in success and `Run Summary` shows plausible numbers;
   - `docker exec -i <DB_CONTAINER> psql -X -U <DB_USER> -d <DB_NAME> -c "SELECT count(*), max(created_at) FROM news_articles WHERE created_at > now() - interval '1 day'"` shows the new rows, and the public `v6/news` workflow serves them (an unauthenticated POST with `{}` returns the newest six);
   - there is no error execution of `v6/news-ingest` and no error execution of the Global Error Handler for it.

## 5. What to watch for one week

- n8n error executions of `v6/news-ingest` (any `Stop and Error` is a real signal: feeds down, or zero raw items) and of the Global Error Handler.
- Per run: `feeds_failed`, `items_per_feed` (a host that stays at 0 for a week is a candidate to review: see section 7), `candidates`, `inserted`.
- Rows per day in `news_articles` and that `v6/news` still answers.
- Database log: no permission error for `<NEWS_ROLE>` (a `42501` would mean a privilege is missing).

## 6. Rollback (never delete)

1. **Unpublish** `v6/news-ingest` in the editor (**never delete** it). The legacy `v4/news` is unaffected and stays as it was.
2. After the workflow is inactive and the role has no open session: `H006_rollback.sql` dry run, then `-v role=<NEWS_ROLE> -v apply=true`, then `H006_state_check.sql -v expect=rolled_back`. It drops only the role; rows inserted by the workflow stay (they are ordinary news rows).
3. Delete the n8n credential only after the role is gone, and only with the owner's permission.

## 7. Notes and known limits

- **Finding about the legacy workflow (verified on n8n 2.29.0 in a throwaway container):** the `RSS Read` node (v1) reads only the **first** input item, so the legacy workflow could only ever have read the first feed even when its loop was wired. The new workflow fetches each feed with its own HTTP request.
- The legacy `SplitInBatches` (node version 3) wiring defect is not present: this workflow has no `SplitInBatches`.
- The parser is a tolerant text parser for RSS 2.0, RSS 1.0 and Atom (it takes up to 100 entries per feed and the first 2 MB). A page that answers 200 but is not a feed gives zero items for that feed (not a failure). **Not verified against the live feeds.**
- **Feeds that gave nothing in the owner's check (2026-11-29):** one site answers 200 with a page that has no feed items, and one search feed is valid but empty. They are kept; the per-feed counts in `Run Summary` show whether they ever return items. Removing or replacing a feed is a content decision of the owner.
- **Image:** `Image Generated` is kept as in `v4/news` (one URL per run, the same for the whole batch). The browser of the visitor requests that image from a third-party service, so the site depends on that service; leaving `image` empty is a later option, not part of this change.
- **Topic filter:** the topics, including the short ones `"ia "` and `"ai "`, are unchanged; they can match unrelated text.
- **Dates:** an article without a valid date is stored with the time of the run and always sorts **after** the articles with a real date (so it only fills the remaining slots of the 10); a date in the future is capped at the time of the run (it counts as dated and sorts first); the same URL is never updated (`DO NOTHING`).
- **Titles:** real HTML tags are removed from titles (an Atom `type="html"` title does not store markup); a title that is only markup is dropped; text such as `a < b` is kept. **Images:** an empty image is stored as `NULL`.
- **Sequence gaps:** a conflicting insert consumes a value of the `id` sequence, so ids have gaps. This is normal.
- Only the first 10 candidates of each run (newest first) are kept.
- The Postgres node of n8n 2.29.0 accepted both an array with one element and the plain string for `queryReplacement` in the throwaway test; the array form is kept as decided.

## 8. Lessons from the first application (2026-11-29)

Two deliberate deviations from this runbook were taken by the owner:
- **No restored-copy rehearsal of the role scripts on the exact production image** (section 3, step 2). The scripts change no data, and the production dry run and rehearsal are transactional, so the risk was judged low.
- **The first manual run of the workflow was executed directly on the production credential**, not on a copy of the database (section 4, step 2). It inserted a small batch of real rows (real article dates, source `RSS Feed`, a non-empty image, titles without markup).

**Why the copy-database stage is still the recommended default:** the first run of a new workflow is the only moment when a mistake in the filter, the cleaning or the statement is cheap to undo. On a copy it costs nothing; on production it writes rows that stay (the table has no delete path for this role by design, and the same URL is never updated). A rehearsal on the exact image also proves the privileges against the real server build. Skip either stage only when the owner accepts that, as recorded here.
